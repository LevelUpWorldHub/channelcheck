import type { ScanResult } from "./types.js";

/**
 * Compare a ChannelCheck scan with a serial transcript and a host status file.
 * This module does not invent guest output. A missing transcript is "not-run".
 * A match means the supplied text satisfies a rule written below, nothing more.
 */

export type ObserveVerdict = "not-run" | "unreadable" | "matched" | "mismatch" | "inconclusive";

export interface HostStatus {
  outcome: "timeout" | "exited" | "boot-failed";
  kvm: "yes" | "no" | "unknown";
  waitedSec?: number;
  extra: Record<string, string>;
}

export interface GuestMarker {
  line: string;
  scenario: string;
  event: string;
  fields: Record<string, string>;
}

export interface ObserveCase {
  id: string;
  kind: "prediction" | "boot";
  /** ChannelCheck rule the scan must contain. Ignored for kind "boot". */
  expectedRule?: string;
  /** Guest marker scenario field. Defaults to id. */
  scenario?: string;
  scan?: ScanResult;
  /** null when the transcript file does not exist. */
  transcript: string | null;
  /** null when the host status file does not exist. */
  hostStatus: string | null;
}

export interface ObserveRow {
  id: string;
  kind: "prediction" | "boot";
  expectedRule?: string;
  predicted: boolean;
  predictions: string[];
  verdict: ObserveVerdict;
  evidence: string[];
}

const OUTCOMES = new Set(["timeout", "exited", "boot-failed"]);
const KVM = new Set(["yes", "no", "unknown"]);

export function parseHostStatus(text: string | null): { ok: true; status: HostStatus } | { ok: false; reason: string } | null {
  if (text === null) return null;
  if (text.trim() === "") return { ok: false, reason: "host status file is empty" };
  const values: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([A-Za-z0-9_]+)=(\S+)$/.exec(line);
    if (!match) return { ok: false, reason: `host status line is not key=value: ${line}` };
    if (Object.prototype.hasOwnProperty.call(values, match[1])) {
      return { ok: false, reason: `host status repeats ${match[1]}` };
    }
    values[match[1]] = match[2];
  }
  const outcome = values.outcome;
  const kvm = values.kvm;
  if (!outcome || !OUTCOMES.has(outcome)) {
    return { ok: false, reason: "host status outcome must be timeout, exited, or boot-failed" };
  }
  if (!kvm || !KVM.has(kvm)) {
    return { ok: false, reason: "host status kvm must be yes, no, or unknown" };
  }
  let waitedSec: number | undefined;
  if (values.waited_sec !== undefined) {
    if (!/^[0-9]+$/.test(values.waited_sec)) return { ok: false, reason: "waited_sec is not an integer" };
    waitedSec = Number(values.waited_sec);
  }
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (key === "outcome" || key === "kvm" || key === "waited_sec") continue;
    extra[key] = value;
  }
  return {
    ok: true,
    status: { outcome: outcome as HostStatus["outcome"], kvm: kvm as HostStatus["kvm"], waitedSec, extra },
  };
}

export function guestMarkers(transcript: string | null): GuestMarker[] {
  if (!transcript) return [];
  const out: GuestMarker[] = [];
  for (const raw of transcript.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^CHANNELCHECK_MARKER\b(.*)$/.exec(line);
    if (!match) continue;
    const fields: Record<string, string> = {};
    for (const token of match[1].trim().split(/\s+/)) {
      if (!token) continue;
      const eq = token.indexOf("=");
      if (eq <= 0) continue;
      fields[token.slice(0, eq)] = token.slice(eq + 1);
    }
    if (!fields.scenario || !fields.event) continue;
    out.push({ line, scenario: fields.scenario, event: fields.event, fields });
  }
  return out;
}

function predictions(scan: ScanResult | undefined, rule: string): string[] {
  if (!scan) return [];
  return scan.findings
    .filter((finding) => finding.ruleId === rule)
    .map((finding) => `${finding.ruleId} ${finding.file}:${finding.line} ${finding.message}`);
}

function kvmNote(status: HostStatus): string | null {
  if (status.kvm === "yes") return null;
  if (status.kvm === "no") return "host status records kvm=no, so this boot is not a KVM observation";
  return "host status records kvm=unknown, so KVM was not confirmed";
}

function waitNote(status: HostStatus): string {
  if (status.waitedSec === undefined) return "host status has no waited_sec (that field is the host wait limit, not a measured guest time)";
  return `host waited_sec=${status.waitedSec} is the host wait limit, not a measured guest time`;
}

function evaluatePrediction(input: ObserveCase, rule: string): ObserveRow {
  const found = predictions(input.scan, rule);
  const base = {
    id: input.id,
    kind: "prediction" as const,
    expectedRule: rule,
    predicted: found.length > 0,
    predictions: found,
  };
  if (input.transcript === null && input.hostStatus === null) {
    return {
      ...base,
      verdict: "not-run",
      evidence: ["no transcript file and no host status file were provided"],
    };
  }
  const parsed = parseHostStatus(input.hostStatus);
  if (input.hostStatus !== null && parsed && !parsed.ok) {
    return { ...base, verdict: "unreadable", evidence: [parsed.reason] };
  }
  if (input.transcript === null) {
    return {
      ...base,
      verdict: "not-run",
      evidence: ["transcript file is missing, so there is no guest observation"],
    };
  }
  if (parsed === null) {
    return {
      ...base,
      verdict: "inconclusive",
      evidence: ["transcript exists but the host status file is missing, so KVM and the host outcome were not recorded"],
    };
  }
  if (!parsed.ok) {
    return { ...base, verdict: "unreadable", evidence: [parsed.reason] };
  }
  const status = parsed.status;
  const scenario = input.scenario ?? input.id;
  const markers = guestMarkers(input.transcript).filter((marker) => marker.scenario === scenario);
  const evidence = [waitNote(status), ...markers.map((marker) => marker.line)];
  const kvm = kvmNote(status);
  if (kvm) evidence.unshift(kvm);
  if (status.outcome === "boot-failed") {
    return { ...base, verdict: "inconclusive", evidence: ["host status outcome=boot-failed", ...evidence] };
  }
  if (!found.length) {
    return {
      ...base,
      verdict: markers.length ? "mismatch" : "inconclusive",
      evidence: [
        `scan has no ${rule}`,
        ...evidence,
      ],
    };
  }
  if (rule === "QNX-SEC-MISSING-ALLOW") return finishDeny(base, status, markers, evidence);
  if (rule === "QNX-IPC-DEADLOCK") return finishDeadlock(base, status, markers, evidence);
  return { ...base, verdict: "inconclusive", evidence: [`no match rule is defined for ${rule}`, ...evidence] };
}

function finishDeny(
  base: Omit<ObserveRow, "verdict" | "evidence">,
  status: HostStatus,
  markers: GuestMarker[],
  evidence: string[],
): ObserveRow {
  const denyErrnos = markers
    .filter((marker) => marker.event === "connect-failed" && marker.fields.call === "open")
    .map((marker) => ({ marker, errno: denyErrnoName(marker) }));
  const denied = denyErrnos.filter((item) => item.errno !== null);
  const otherFail = markers.filter(
    (marker) => marker.event === "connect-failed" && !denied.some((item) => item.marker === marker),
  );
  const ok = markers.filter((marker) => marker.event === "connect-ok");
  const observed = denied.map((item) => describeDenyErrno(item.marker, item.errno as string)).join("; ");
  if (ok.length && denied.length) {
    return { ...base, verdict: "mismatch", evidence: [`transcript contains both connect-ok and a denial open failure (${observed})`, ...evidence] };
  }
  if (ok.length) {
    return { ...base, verdict: "mismatch", evidence: ["guest printed connect-ok, so the channel connect was not denied", ...evidence] };
  }
  if (denied.length && status.kvm === "yes") {
    return { ...base, verdict: "matched", evidence: [`observed denial errno on open: ${observed}; host status records kvm=yes`, ...evidence] };
  }
  if (denied.length) {
    return { ...base, verdict: "inconclusive", evidence: [`errno criterion met: guest printed a denial open failure (${observed}), but KVM was not recorded as yes`, ...evidence] };
  }
  if (otherFail.length) {
    return {
      ...base,
      verdict: "inconclusive",
      evidence: ["guest printed a connect failure that is not an EACCES or EPERM failure on open, so it is not counted as the secpol denial", ...evidence],
    };
  }
  return {
    ...base,
    verdict: "inconclusive",
    evidence: ["transcript has no deny marker for an EACCES or EPERM failure on open", ...evidence],
  };
}

// QNX 8 errno values from SDP 8.0 sys/errno.h: EPERM 1, ENOENT 2, EACCES 13, EINVAL 22.
const QNX_ERRNO_NUMBERS: Record<string, string> = { "1": "EPERM", "2": "ENOENT", "13": "EACCES", "22": "EINVAL" };

/**
 * The errno of a connect-failed marker, as a name. The guest classifies errno
 * with the EACCES constant and otherwise prints errno=other value=N, so a
 * numeric value is mapped back through the QNX 8 header values.
 */
function denyErrnoName(marker: GuestMarker): string | null {
  const errno = marker.fields.errno;
  let name = errno;
  if (errno === "other" || (errno !== undefined && /^\d+$/.test(errno))) {
    const numeric = errno === "other" ? marker.fields.value : errno;
    if (numeric === undefined) return null;
    name = QNX_ERRNO_NUMBERS[numeric] ?? `errno ${numeric}`;
  }
  if (name === "EACCES" || name === "EPERM") return name;
  return null;
}

function describeDenyErrno(marker: GuestMarker, name: string): string {
  const note = name === "EPERM" ? "QNX 8 denial code" : "POSIX permission-denied code";
  const numeric = name === "EPERM" ? "1" : "13";
  return `${name} (${numeric}, ${note}); marker: ${marker.line}`;
}

function finishDeadlock(
  base: Omit<ObserveRow, "verdict" | "evidence">,
  status: HostStatus,
  markers: GuestMarker[],
  evidence: string[],
): ObserveRow {
  const entered = markers.some((marker) => marker.event === "entered");
  const finished = markers.some((marker) => marker.event === "finished");
  const connectFailed = markers.some((marker) => marker.event === "connect-failed");
  if (finished) {
    return { ...base, verdict: "mismatch", evidence: ["guest printed event=finished, so the send returned", ...evidence] };
  }
  if (connectFailed) {
    return { ...base, verdict: "mismatch", evidence: ["guest printed event=connect-failed, so this run did not hang in the send", ...evidence] };
  }
  if (entered && status.outcome === "timeout" && status.kvm === "yes") {
    return {
      ...base,
      verdict: "matched",
      evidence: [
        "guest printed event=entered, event=finished is absent, and the host stopped the guest on its wait limit",
        ...evidence,
      ],
    };
  }
  if (entered && status.outcome === "timeout") {
    return { ...base, verdict: "inconclusive", evidence: ["the guest entered the send and the host timed out, but KVM was not recorded as yes", ...evidence] };
  }
  if (entered) {
    return { ...base, verdict: "inconclusive", evidence: [`guest printed event=entered but host outcome=${status.outcome}`, ...evidence] };
  }
  return { ...base, verdict: "inconclusive", evidence: ["transcript has no event=entered marker", ...evidence] };
}

function evaluateBoot(input: ObserveCase): ObserveRow {
  const scenario = input.scenario ?? input.id;
  const base = {
    id: input.id,
    kind: "boot" as const,
    predicted: false,
    predictions: [] as string[],
  };
  if (input.transcript === null && input.hostStatus === null) {
    return { ...base, verdict: "not-run", evidence: ["no starter transcript and no host status file were provided"] };
  }
  const parsed = parseHostStatus(input.hostStatus);
  if (input.hostStatus !== null && parsed && !parsed.ok) {
    return { ...base, verdict: "unreadable", evidence: [parsed.reason] };
  }
  if (input.transcript === null) {
    return { ...base, verdict: "not-run", evidence: ["starter transcript file is missing"] };
  }
  if (parsed === null || !parsed.ok) {
    const reason = parsed === null ? "host status file is missing" : parsed.reason;
    return { ...base, verdict: "inconclusive", evidence: [reason] };
  }
  const markers = guestMarkers(input.transcript).filter((marker) => marker.scenario === scenario && marker.event === "post-start");
  const evidence = [waitNote(parsed.status), ...markers.map((marker) => marker.line)];
  const kvm = kvmNote(parsed.status);
  if (kvm) evidence.unshift(kvm);
  if (parsed.status.outcome === "boot-failed") {
    return { ...base, verdict: "inconclusive", evidence: ["host status outcome=boot-failed", ...evidence] };
  }
  if (markers.length && parsed.status.kvm === "yes") {
    return { ...base, verdict: "matched", evidence: ["guest printed the post-start marker and host status records kvm=yes", ...evidence] };
  }
  if (markers.length) {
    return { ...base, verdict: "inconclusive", evidence: ["post-start marker is present, but KVM was not recorded as yes", ...evidence] };
  }
  return { ...base, verdict: "inconclusive", evidence: ["transcript has no starter post-start marker", ...evidence] };
}

export function compareObserved(cases: ObserveCase[]): ObserveRow[] {
  return cases.map((input) => {
    if (input.kind === "boot") return evaluateBoot(input);
    const rule = input.expectedRule ?? "";
    if (!rule) {
      return {
        id: input.id,
        kind: "prediction",
        predicted: false,
        predictions: [],
        verdict: "unreadable",
        evidence: ["prediction case has no expected rule"],
      };
    }
    return evaluatePrediction(input, rule);
  });
}

function fence(text: string): string {
  const lines = text.split(/\r?\n/);
  const markers = lines.filter((line) => line.trim().startsWith("CHANNELCHECK_MARKER") || line.trim().startsWith("# channelcheck-host"));
  const shown = markers.length ? markers : lines.slice(0, 40);
  const body = shown.join("\n");
  return ["```", body || "(empty)", "```"].join("\n");
}

export function observedMarkdown(rows: ObserveRow[], cases: ObserveCase[]): string {
  const lines: string[] = [];
  lines.push("# Predicted vs observed on QNX");
  lines.push("");
  lines.push("This report compares a ChannelCheck scan with transcript and host-status files it was given. It does not create serial output. A verdict is a QNX observation only when those files were written by `scripts/qnx-prove.sh` on a machine with QNX SDP 8.0.");
  lines.push("");
  lines.push("| Scenario | Predicted | Verdict |");
  lines.push("| --- | --- | --- |");
  for (const row of rows) {
    const predicted = row.kind === "boot"
      ? "boot marker `event=post-start`"
      : row.predicted
        ? (row.predictions[0] ?? row.expectedRule ?? "")
        : `no ${row.expectedRule ?? "rule"}`;
    lines.push(`| ${row.id} | ${predicted.replace(/\|/g, "\\|")} | ${row.verdict} |`);
  }
  lines.push("");
  for (const row of rows) {
    const source = cases.find((item) => item.id === row.id);
    lines.push(`## ${row.id}`);
    lines.push("");
    lines.push(`Verdict: **${row.verdict}**.`);
    lines.push("");
    if (row.predictions.length) {
      lines.push("Predicted:");
      lines.push("");
      for (const item of row.predictions) lines.push(`- ${item}`);
      lines.push("");
    } else if (row.kind === "prediction") {
      lines.push(`Predicted rule \`${row.expectedRule}\` is not in this scan.`);
      lines.push("");
    }
    lines.push("Evidence:");
    lines.push("");
    for (const item of row.evidence) lines.push(`- ${item}`);
    lines.push("");
    const transcript = source?.transcript;
    if (transcript == null) {
      lines.push("Transcript: not provided. Do not type imagined QEMU output here.");
      lines.push("");
    } else {
      lines.push("Transcript lines used (host preamble and guest markers; other console text is omitted):");
      lines.push("");
      lines.push(fence(transcript));
      lines.push("");
    }
  }
  if (rows.some((row) => row.verdict === "not-run")) {
    lines.push("## Not run yet");
    lines.push("");
    lines.push("At least one scenario has no transcript. That is the state of this repository until `bash scripts/qnx-prove.sh` runs where QNX SDP 8.0 is installed. Leave this section empty of console paste until that command writes `build/qnx-prove/PREDICTED_VS_OBSERVED.md`.");
    lines.push("");
  }
  return lines.join("\n");
}

export function compareSummary(rows: ObserveRow[]): string {
  const parts = rows.map((row) => `${row.id}=${row.verdict}`);
  return `CHANNELCHECK_COMPARE ${parts.join(" ")}`;
}
