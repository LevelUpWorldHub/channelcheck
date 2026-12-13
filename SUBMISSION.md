# Devpost — paste-ready (QNX Global Hackathon 2026)

Every claim below can be checked in this repository. `DEMO_SCRIPT.md` is the narration of the demo video.

## Project name

ChannelCheck

## Tagline (≤200 characters)

Finds QNX 8.0 secpol gaps and MsgSend deadlocks from the buildfile, policy, and C, then boots the same image on QNX 8.0 in QEMU and compares the prediction with the guest's serial output.

## Category (pick one on the form)

Developer Tooling & Host Tools

## Inspiration

A QNX 8 image is defined by three files that drift apart. The `mkifs` buildfile starts the processes, the security policy says which type may connect to which channel, and the Neutrino C decides who actually `MsgSend`s to whom. Each file can look fine on its own. The bug is in how they relate: a client that sends to a server whose channel the policy never allows, or two resource managers that `MsgSend` into each other so neither receive thread ever returns. We wanted one host tool that reads all three, says what will go wrong before the image boots, and then checks itself against a real QNX boot.

## What it does

ChannelCheck is a host-based developer tool (Linux, macOS, Windows; Node 22) for software that targets QNX SDP 8.0.

- **Reads real QNX inputs:** `mkifs` buildfiles (`[virtual=…]`, `[+script]`, `[type=link]`, `on -T`, `secpolpush`), QNX 8.0 security policy (`type`, `allow … :channel connect`, `allow_attach`, abilities), and C that calls `ChannelCreate`, `MsgSend`, `MsgReceive`, `resmgr_attach`, `secpol_transition_type`.
- **Finds cross-file problems:** a `MsgSend` with no matching `allow <client> <server>:channel connect` (`QNX-SEC-MISSING-ALLOW`), synchronous `MsgSend` cycles between receive threads (`QNX-IPC-DEADLOCK`), wildcard or root-granting policy, types the image never launches, unguarded `io_open`/`io_devctl` handlers, and buildfile hygiene (late `secpolpush`, root daemons without `on -T`, setuid, unsafe `PATH`).
- **CLI:** `scan`, `graph`, `policy` (deterministic least-privilege policy synthesized from observed paths and edges; never grants root), `fix` (dry run by default, `--write` to apply), `sarif` (SARIF 2.1.0), `ci` (exits 1 on critical/error), and `compare`.
- **Workbench:** a Vite/React UI on the same engine: IPC graph, findings, source editing with live re-scan, **Apply safe fixes** with a diff, and a Codelab tab.
- **Proof on QNX:** `bash scripts/qnx-prove.sh` compiles the two probe workspaces with `qcc`, compiles their policies with `secpolcompile`, builds multiboot IFS images with `mkifs`, boots them with `qemu-system-x86_64 -kernel`, captures guest serial, and runs `channelcheck compare` to write `PREDICTED_VS_OBSERVED.md`.

## How we built it

TypeScript on Node 22. The analysis engine has no filesystem or DOM access, so the CLI and the React/Vite workbench call the same functions. Tests use Vitest (50 tests). Samples are QNX 8.0 workspaces with C, a `.build`, a `.secpol`, and a Makefile that calls `qcc -Vgcc_ntox86_64` / `qcc -Vgcc_ntoaarch64le`, `secpolcompile`, and `mkifs`; CMake toolchain files cover x86_64 and aarch64le.

On Dec 7, 2026 we ran the proof on QNX SDP 8.0 (`com.qnx.qnx800` 8.0.0.00141, `qcc` 12.2.0 `gcc_ntox86_64`) with QEMU 10.0.13. KVM was unusable on that host (every KVM vCPU create hit a host-kernel BUG), so the run used `CHANNELCHECK_ACCEL=tcg` (QEMU TCG emulation). The raw transcripts, host status files, logs, and the report are committed in `docs/qnx-observed/`.

What the QNX guests printed:

| Scenario | ChannelCheck predicted | QNX 8.0 guest printed (QEMU TCG) | Report verdict |
| --- | --- | --- | --- |
| prove-deny | `QNX-SEC-MISSING-ALLOW` at `gate_client.c:46` | `open("/dev/gate")` failed with errno 1 (EPERM, the QNX 8 denial code); `connect-ok` never printed | inconclusive: errno criterion met, but `kvm=no` |
| deny control (same image + only the missing allow rule) | the open should succeed | open succeeded; the probe's raw 1-byte `MsgSend` then got errno 22 (EINVAL) | control, not scored |
| prove-deadlock | `QNX-IPC-DEADLOCK` at `right_rm.c:56` (`left_rm → right_rm → left_rm`) | `event=entered`, `handler name=left_rm`, then nothing; `event=finished` never printed; host stopped QEMU at its 60 s wait limit | inconclusive: `kvm=no` |
| starter (mkqnximage QEMU image) | reaches its post-start snippet | marker printed; `QNX channelcheck 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64` | inconclusive: `kvm=no` |

The scorer only calls a row "matched" when the host recorded `kvm=yes`, so a TCG run is inconclusive by design. We did not loosen that.

## Challenges we ran into

- **The real toolchain disagreed with our samples.** QNX 8's `struct _msg_info64` has no `cred` member, so `qcc` rejected every resource manager that read `ctp->info.cred`. They now call `ConnectClientInfo(ctp->info.scoid, …)`, and ChannelCheck's own autofix emits the same form.
- **Booting a hand-built IFS on QNX 8.** `libc.so.6` plus a separate `ldqnx-64.so.2`, `LDQNX=` for `procnto`, `MKIFS_PATH` for host lookups, `on` and `libslog2.so.1` in the image, secpol rules that `slogger2` needs, and a type with zero rules is rejected by `on -T`. `devc-ser8250` on the same UART swallowed all guest output, so the probes log through the startup debug console.
- **Errno.** QNX 8 returned EPERM (1) for the policy denial, not the EACCES we predicted. We kept the evidence honest, proved causation with a control boot, and then accepted EPERM as a valid denial code with tests for EPERM, EACCES, EINVAL and ENOENT.
- **No KVM.** We added an explicit TCG mode that is recorded in every status file instead of hiding it.
- **Our own parser.** QNX 8 accepts `allow_attach type { /path … };`. ChannelCheck first read a path in braces as a type name; it now reads each path.
- **Static-analysis subtleties.** `MsgSend` in `main` before the receive loop is a normal startup RPC, not a deadlock, and a pulse does not wait for a reply, so neither may close a cycle. `mkifs` attributes are sticky and a bare filename lands in `/proc/boot`. The fixer edits the buildfile and the policy together: once a wildcard `allow` is narrowed, the real `MsgSend` needs an explicit `channel connect`, or the rescan grows a new finding.
- `secpolcompile` rejects three of our teaching samples (ADAS, factory PLC, infusion pump) because they use shorthand that is not QNX 8 policy syntax; they are scan-only and the script logs that instead of failing.

## Accomplishments that we're proud of

- The static prediction and the QNX guest agree on what happened: the missing allow rule blocks the client (and adding just that rule lets it through), and the `MsgSend` cycle hangs.
- Every QNX claim is backed by a committed transcript; the README refuses to quote a marker that is not in `docs/qnx-observed/` (a test enforces it).
- `channelcheck fix --write` takes the ADAS sample from 3 critical / 34 error findings to 0 / 0, and a second `fix` makes no further change. The hardened baseline scans clean and `channelcheck ci` exits 0 on it.

## What we learned

On QNX the security boundary is three things at once: the type in the policy, the `on -T` in the boot script, and the channel the C actually connects to. Real QNX 8 also differs from older Neutrino in details that matter to a tool (no `cred` in `_msg_info`, a separate dynamic linker, EPERM for a secpol connect denial). Without `_NTO_CHF_FIXED_PRIORITY`, a receive thread inherits the sender's priority, which is a priority-inversion path that is easy to miss.

## What's next

- Rerun `bash scripts/qnx-prove.sh` on a host with working KVM so rows can be scored as matched.
- A check that each `secpol_transition_type` string matches the `on -T` type of that binary.
- Fix the three teaching policies to valid QNX 8 syntax so they also build and boot.
- A watch mode for trees that are mid-edit.

## Built with

typescript, node.js, react, vite, tailwindcss, vitest, qnx, qnx-sdp-8.0, qnx-neutrino, mkifs, secpol, qemu, sarif

## Try it

```bash
npm install
npm run dev
```

Open the ADAS sensor bus sample and click **Apply safe fixes**.

## Links

- Repository (public, Apache-2.0, `LICENSE` at the repo root): https://github.com/LevelUpWorldHub/channelcheck
- Observed QNX results: https://github.com/LevelUpWorldHub/channelcheck/tree/main/docs/qnx-observed
- Codelab: https://github.com/LevelUpWorldHub/channelcheck/blob/main/docs/CODELAB.md
- Demo video (YouTube, public): https://youtu.be/vHRyILcZvIs — file rendered at `channelcheck-qnx-demo-v2.mp4`, 2:45

## Extra fields this hackathon asks for

**Build and run instructions (QNX version, target, toolchain).** QNX SDP 8.0 (tested build 8.0.0.00141); target QEMU x86_64 (`qemu-system-x86_64`, multiboot IFS via `-kernel`; KVM by default, `CHANNELCHECK_ACCEL=tcg` without it); toolchain `qcc -Vgcc_ntox86_64` (GCC 12.2.0), `secpolcompile`, `mkifs`, `mkqnximage`. Steps:

```bash
npm install
. ~/qnx800/qnxsdp-env.sh
bash scripts/qnx-prove.sh            # or: CHANNELCHECK_ACCEL=tcg bash scripts/qnx-prove.sh
# -> build/qnx-prove/PREDICTED_VS_OBSERVED.md and build/qnx-prove/transcripts/
npx channelcheck scan examples/prove-deny
npm test && npm run typecheck
```

Full steps: README sections "QNX SDP 8.0 and QEMU" and "Install, then the one command".

**Evidence of QNX use (files to check).**
- QNX C: `examples/prove-deny/gate_rm.c`, `gate_client.c`, `examples/prove-deadlock/left_rm.c`, `right_rm.c`, `trigger.c` (`resmgr_attach`, `dispatch_*`, `MsgSend`, `ConnectClientInfo`, `secpol_transition_type`).
- QNX buildfiles and policies: `examples/prove-deny/deny.build`, `deny.secpol`, `examples/prove-deadlock/deadlock.build`, `deadlock.secpol`.
- Toolchain path: `scripts/qnx-prove.sh`, the example `Makefile`s, `cmake/qnx800-x86_64.cmake`, `cmake/qnx800-aarch64le.cmake`.
- Real QNX 8.0 output: `docs/qnx-observed/transcripts/*.serial` and `*.status`, `docs/qnx-observed/logs/*.mkifs.txt`, `docs/qnx-observed/PREDICTED_VS_OBSERVED.md`.
- Analyzer for QNX inputs: `src/engine/buildfile.ts` (mkifs), `src/engine/secpol.ts` (QNX 8 policy language), `src/engine/ipc.ts` (Neutrino message passing).

**New or existing project.** New. The repository's first commit is Nov 20, 2026 (after the Nov 2, 2026 start of the submission period).

**Codelab URL (Best Codelab / Tutorial bonus).** https://github.com/LevelUpWorldHub/channelcheck/blob/main/docs/CODELAB.md (also `docs/codelab/index.html` and the workbench Codelab tab).

**Best Use of QNX-specific Technologies (bonus, no extra field).** Uses Neutrino message passing, resource managers, `mkifs` boot images, and QNX 8 security policies, both as analyzer inputs and as booted QNX 8.0 guests.

**Open-Source Contribution & Ports fields (upstream URL, PR URL).** Not applicable: this is a Developer Tooling entry.
