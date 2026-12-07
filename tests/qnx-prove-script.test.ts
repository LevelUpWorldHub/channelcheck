import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const script = path.join(root, "scripts/qnx-prove.sh");

function run(args: string[], env: NodeJS.ProcessEnv) {
  return spawnSync("bash", [script, ...args], {
    cwd: root,
    encoding: "utf8",
    env,
  });
}

describe("qnx-prove.sh without SDP", () => {
  it("parses and explains itself without touching a toolchain", () => {
    const syntax = spawnSync("bash", ["-n", script], { encoding: "utf8" });
    expect(syntax.status).toBe(0);
    const help = run(["--help"], { PATH: "/usr/bin:/bin", HOME: "/tmp" });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("qnxsdp-env.sh");
    expect(help.stdout).toContain("does not invent");
    expect(readFileSync(script, "utf8")).toContain("set -euo pipefail");
  });

  it("fails loudly when QNX_HOST and QNX_TARGET are unset and does not write a report", () => {
    // A real SDP run may already have left a report in build/. This run must
    // neither create one nor touch an existing one.
    const report = path.join(root, "build/qnx-prove/PREDICTED_VS_OBSERVED.md");
    const before = existsSync(report) ? statSync(report).mtimeMs : null;
    const result = run([], {
      PATH: "/usr/bin:/bin",
      HOME: "/tmp",
      QNX_HOST: "",
      QNX_TARGET: "",
    });
    const text = `${result.stdout}\n${result.stderr}`;
    expect(result.status).not.toBe(0);
    expect(text).toContain("QNX SDP 8.0 is not available");
    expect(text).toContain("qnxsdp-env.sh");
    expect(text).toContain("does not invent");
    const after = existsSync(report) ? statSync(report).mtimeMs : null;
    expect(after).toBe(before);
  });
});
