import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanWorkspace } from "../src/engine/index.js";
import { compareObserved, observedMarkdown, parseHostStatus } from "../src/engine/observe.js";
import type { ObserveCase } from "../src/engine/observe.js";
import type { ScanResult, SourceFile } from "../src/engine/types.js";

function loadDir(dir: string): SourceFile[] {
  const out: SourceFile[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) continue;
    if (!/\.(build|secpol|c|h)$/.test(name)) continue;
    out.push({ path: name, content: readFileSync(full, "utf8") });
  }
  return out;
}

const root = path.resolve(import.meta.dirname, "..");
const denyScan = scanWorkspace(loadDir(path.join(root, "examples/prove-deny")));
const deadlockScan = scanWorkspace(loadDir(path.join(root, "examples/prove-deadlock")));

const kvmTimeout = "outcome=timeout\nkvm=yes\nwaited_sec=60\n";
const kvmExited = "outcome=exited\nkvm=yes\nwaited_sec=12\n";

function prediction(id: string, scan: ScanResult, rule: string, transcript: string | null, hostStatus: string | null): ObserveCase {
  return { id, kind: "prediction", expectedRule: rule, scenario: id, scan, transcript, hostStatus };
}

describe("prove workspaces", () => {
  it("predicts a missing channel allow and no deadlock for the denial image", () => {
    const rules = denyScan.findings.map((finding) => finding.ruleId);
    expect(rules).toContain("QNX-SEC-MISSING-ALLOW");
    expect(rules).not.toContain("QNX-IPC-DEADLOCK");
  });

  it("predicts a MsgSend deadlock and no missing allow for the cycle image", () => {
    const rules = deadlockScan.findings.map((finding) => finding.ruleId);
    expect(rules).toContain("QNX-IPC-DEADLOCK");
    expect(rules).not.toContain("QNX-SEC-MISSING-ALLOW");
  });
});

describe("predicted vs observed", () => {
  it("stays not-run when no transcript or status exists", () => {
    const rows = compareObserved([
      prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", null, null),
      prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", null, null),
    ]);
    expect(rows.map((row) => row.verdict)).toEqual(["not-run", "not-run"]);
    const markdown = observedMarkdown(rows, [
      prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", null, null),
      prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", null, null),
    ]);
    expect(markdown).toContain("not-run");
    expect(markdown).toContain("Do not type imagined QEMU output");
    expect(markdown).not.toMatch(/errno 13/);
    expect(markdown).not.toMatch(/deadlock duration/i);
    expect(markdown).not.toMatch(/lasted \d+/);
  });

  it("matches an EACCES open failure only with kvm=yes", () => {
    const transcript = [
      "# channelcheck-host scenario=deny",
      "CHANNELCHECK_MARKER scenario=deny event=start",
      "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open",
    ].join("\n");
    const matched = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)]);
    expect(matched[0].verdict).toBe("matched");
    const noKvm = compareObserved([
      prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, "outcome=exited\nkvm=no\nwaited_sec=12\n"),
    ]);
    expect(noKvm[0].verdict).toBe("inconclusive");
  });

  it("does not treat a successful connect as a denial", () => {
    const transcript = "CHANNELCHECK_MARKER scenario=deny event=connect-ok\n";
    const rows = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)]);
    expect(rows[0].verdict).toBe("mismatch");
    expect(rows[0].evidence.join(" ")).toContain("connect-ok");
  });

  it("does not treat a non-EACCES open failure as the predicted denial", () => {
    const transcript = "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=2 call=open\n";
    const rows = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)]);
    expect(rows[0].verdict).toBe("inconclusive");
  });

  it("does not treat an EACCES MsgSend failure after open as the denial", () => {
    const transcript = "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=msgsend\n";
    const rows = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)]);
    expect(rows[0].verdict).toBe("inconclusive");
  });

  it("rejects a denial marker that is only in the host preamble", () => {
    const transcript = "# channelcheck-host CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open\n";
    const rows = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)]);
    expect(rows[0].verdict).not.toBe("matched");
  });

  it("matches a deadlock only when the guest entered and the host timed out under KVM", () => {
    const transcript = [
      "CHANNELCHECK_MARKER scenario=deadlock event=server-up name=left_rm",
      "CHANNELCHECK_MARKER scenario=deadlock event=entered",
    ].join("\n");
    const matched = compareObserved([prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", transcript, kvmTimeout)]);
    expect(matched[0].verdict).toBe("matched");
    expect(observedMarkdown(matched, [prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", transcript, kvmTimeout)])).toContain("host wait limit");
  });

  it("rejects a deadlock claim when the send returned", () => {
    const transcript = [
      "CHANNELCHECK_MARKER scenario=deadlock event=entered",
      "CHANNELCHECK_MARKER scenario=deadlock event=finished",
    ].join("\n");
    const rows = compareObserved([prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", transcript, kvmTimeout)]);
    expect(rows[0].verdict).toBe("mismatch");
  });

  it("rejects a deadlock claim when the guest was denied instead", () => {
    const transcript = [
      "CHANNELCHECK_MARKER scenario=deadlock event=connect-failed errno=EACCES call=open",
    ].join("\n");
    const rows = compareObserved([prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", transcript, kvmExited)]);
    expect(rows[0].verdict).toBe("mismatch");
  });

  it("does not confirm a timeout that never entered the send", () => {
    const transcript = "CHANNELCHECK_MARKER scenario=deadlock event=script\n";
    const rows = compareObserved([prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", transcript, kvmTimeout)]);
    expect(rows[0].verdict).toBe("inconclusive");
  });

  it("does not match a guest marker when the scan lacks the predicted rule", () => {
    const transcript = "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open\n";
    const rows = compareObserved([prediction("deny", deadlockScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)]);
    expect(rows[0].predicted).toBe(false);
    expect(rows[0].verdict).toBe("mismatch");
  });

  it("treats an empty transcript plus a missing status as unreadable or inconclusive, not matched", () => {
    const rows = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", "", null)]);
    expect(rows[0].verdict).not.toBe("matched");
    expect(rows[0].verdict).not.toBe("not-run");
  });

  it("rejects duplicate, empty, and malformed host status", () => {
    expect(parseHostStatus(null)).toBeNull();
    expect(parseHostStatus("")?.ok).toBe(false);
    expect(parseHostStatus("outcome=timeout\noutcome=exited\nkvm=yes\n")?.ok).toBe(false);
    expect(parseHostStatus("outcome=timeout\nkvm=maybe\n")?.ok).toBe(false);
    expect(parseHostStatus("outcome=timeout\nkvm=yes\nwaited_sec=nope\n")?.ok).toBe(false);
    expect(parseHostStatus("this is not a status\n")?.ok).toBe(false);
    const rows = compareObserved([
      prediction("deadlock", deadlockScan, "QNX-IPC-DEADLOCK", "CHANNELCHECK_MARKER scenario=deadlock event=entered\n", "outcome=timeout\noutcome=exited\nkvm=yes\n"),
    ]);
    expect(rows[0].verdict).toBe("unreadable");
  });

  it("does not match a starter boot without KVM or without the post-start marker", () => {
    const marker = "CHANNELCHECK_MARKER scenario=starter event=post-start\n";
    const withKvm = compareObserved([{ id: "starter", kind: "boot", scenario: "starter", transcript: marker, hostStatus: kvmExited }]);
    expect(withKvm[0].verdict).toBe("matched");
    const noKvm = compareObserved([{
      id: "starter",
      kind: "boot",
      scenario: "starter",
      transcript: marker,
      hostStatus: "outcome=exited\nkvm=no\nwaited_sec=4\n",
    }]);
    expect(noKvm[0].verdict).toBe("inconclusive");
    const missing = compareObserved([{ id: "starter", kind: "boot", scenario: "starter", transcript: null, hostStatus: null }]);
    expect(missing[0].verdict).toBe("not-run");
    const quiet = compareObserved([{ id: "starter", kind: "boot", scenario: "starter", transcript: "QNX Neutrino\n", hostStatus: kvmTimeout }]);
    expect(quiet[0].verdict).toBe("inconclusive");
  });

  it("does not match a boot-failed status even when a marker is present", () => {
    const transcript = "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open\n";
    const rows = compareObserved([
      prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, "outcome=boot-failed\nkvm=yes\nwaited_sec=1\n"),
    ]);
    expect(rows[0].verdict).toBe("inconclusive");
  });
});

describe("deny errno acceptance (EACCES or EPERM, QNX 8)", () => {
  const kvmNo = "outcome=exited\nkvm=no\nwaited_sec=2\n";
  const denyRow = (marker: string, status: string) =>
    compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", `${marker}\n`, status)])[0];

  it("matches a named EACCES open failure with kvm=yes", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open", kvmExited);
    expect(row.verdict).toBe("matched");
    expect(row.evidence.join("\n")).toContain("EACCES (13");
  });

  it("matches a numeric EACCES (13) open failure with kvm=yes", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=13 call=open", kvmExited);
    expect(row.verdict).toBe("matched");
  });

  it("matches an EPERM (1) open failure with kvm=yes, as the guest printed it on QNX 8", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=open", kvmExited);
    expect(row.verdict).toBe("matched");
    expect(row.evidence.join("\n")).toContain("EPERM (1, QNX 8 denial code)");
  });

  it("matches a named EPERM open failure with kvm=yes", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EPERM call=open", kvmExited);
    expect(row.verdict).toBe("matched");
  });

  it("does not count EINVAL (22) on open as the denial", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=22 call=open", kvmExited);
    expect(row.verdict).toBe("inconclusive");
    expect(row.evidence.join("\n")).not.toContain("errno criterion met");
  });

  it("does not count ENOENT (2) on open as the denial", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=2 call=open", kvmExited);
    expect(row.verdict).toBe("inconclusive");
  });

  it("does not count an EPERM failure on MsgSend as the open denial", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=msgsend", kvmExited);
    expect(row.verdict).toBe("inconclusive");
  });

  it("keeps kvm=no inconclusive even when the EPERM errno criterion is met", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=open", kvmNo);
    expect(row.verdict).toBe("inconclusive");
    expect(row.evidence.join("\n")).toContain("errno criterion met");
    expect(row.evidence.join("\n")).toContain("kvm=no");
  });

  it("keeps kvm=no inconclusive for EACCES too", () => {
    const row = denyRow("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open", kvmNo);
    expect(row.verdict).toBe("inconclusive");
  });

  it("is a mismatch when connect-ok and an EPERM denial both appear", () => {
    const transcript = [
      "CHANNELCHECK_MARKER scenario=deny event=connect-ok",
      "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=open",
    ].join("\n");
    const row = compareObserved([prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", transcript, kvmExited)])[0];
    expect(row.verdict).toBe("mismatch");
  });
});

describe("committed real QNX transcripts", () => {
  const t = (name: string) => readFileSync(path.join(root, "docs/qnx-observed/transcripts", name), "utf8");

  it("scores the real deny transcript: EPERM errno criterion met, inconclusive because kvm=no", () => {
    const rows = compareObserved([
      prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", t("deny.serial"), t("deny.status")),
    ]);
    expect(rows[0].verdict).toBe("inconclusive");
    expect(rows[0].evidence[0]).toContain("errno criterion met");
    expect(rows[0].evidence[0]).toContain("EPERM (1, QNX 8 denial code)");
  });

  it("does not count the real deny-control MsgSend EINVAL (22) as a denial", () => {
    const rows = compareObserved([
      prediction("deny", denyScan, "QNX-SEC-MISSING-ALLOW", t("deny-control.serial"), t("deny-control.status")),
    ]);
    expect(rows[0].verdict).not.toBe("matched");
    expect(rows[0].evidence.join("\n")).not.toContain("errno criterion met");
  });
});
