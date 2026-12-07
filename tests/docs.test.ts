import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("submission documents", () => {
  it("ships an Apache-2.0 license GitHub can detect", () => {
    const license = read("LICENSE");
    expect(license.startsWith("Apache License")).toBe(true);
    expect(license).toContain("Version 2.0, January 2004");
    expect(license).toContain("Copyright 2026 ChannelCheck Contributors");
  });

  it("names Apache-2.0 at the top of the README", () => {
    const head = read("README.md").split("\n").slice(0, 8).join("\n");
    expect(head).toContain("Apache License 2.0");
    expect(head).toContain("LICENSE");
  });

  it("teaches six QNX 8.0 steps and reports the QEMU run only from committed transcripts", () => {
    const codelab = read("docs/CODELAB.md");
    for (const step of ["Step 1", "Step 2", "Step 3", "Step 4", "Step 5", "Step 6"]) {
      expect(codelab).toContain(step);
    }
    expect(codelab).toContain("qcc -Vgcc_ntox86_64");
    expect(codelab).toContain("qcc -Vgcc_ntoaarch64le");
    expect(codelab).toContain("scripts/qnx-prove.sh");
    expect(codelab).toContain("were not installed");
    expect(read("docs/codelab/index.html")).toContain("Step 06");
    expect(read("docs/codelab/index.html")).toContain("scripts/qnx-prove.sh");
    const readme = read("README.md");
    expect(readme).toContain("scripts/qnx-prove.sh");
    expect(readme).toContain("### Observed on QNX");
    expect(readme).toContain("docs/qnx-observed/");
    expect(readme).toContain("QEMU TCG, not KVM");
    // Every guest marker the README quotes must appear in a committed transcript.
    const transcripts = ["deny", "deadlock", "deny-control", "starter"]
      .map((name) => read(`docs/qnx-observed/transcripts/${name}.serial`))
      .join("\n");
    for (const line of readme.split("\n").filter((l) => l.startsWith("CHANNELCHECK_MARKER"))) {
      expect(transcripts).toContain(line);
    }
    const script = read("DEMO_SCRIPT.md");
    expect(script).toContain("0:00");
    expect(script).toContain("scripts/qnx-prove.sh");
    expect(script).not.toMatch(/\b3:\d\d/);
    expect(script).toContain("Do not read numbers that are not on the screen");
  });
});