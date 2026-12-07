# Demo script — shorter than three minutes (2:24 as rendered)

Recorded only after `bash scripts/qnx-prove.sh` ran on a Linux x86_64 machine with QNX SDP 8.0 (Dec 7, 2026, `CHANNELCHECK_ACCEL=tcg`). Do not read numbers that are not on the screen. Every terminal frame is real output: `scripts/video/build_video.py` runs the real ChannelCheck CLI (`src/cli/index.ts scan`) at render time and reads the guest transcripts from `docs/qnx-observed/`. Narration is synthesized speech (edge-tts, `en-US-AndrewNeural`); captions are the narration text.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:13 | Title card: ChannelCheck, QNX SDP 8.0 (8.0.0.00141), qcc `gcc_ntox86_64`, QEMU x86_64 (TCG). | "This is ChannelCheck, a host tool for QNX SDP 8.0. It reads what defines a QNX image: the mkifs buildfile, the security policy, and the Neutrino C that sends messages." |
| 0:13–0:32 | Real `channelcheck scan examples/prove-deny`. `QNX-SEC-MISSING-ALLOW gate_client.c:46` highlighted. | "ChannelCheck warns that gate_client has no allow rule to connect to the gate channel, at gate_client.c line 46. It also flags rules we added to boot this image, such as a slog2 attach wildcard and an unused devc type." |
| 0:32–0:46 | Real `channelcheck scan examples/prove-deadlock`. `QNX-IPC-DEADLOCK right_rm.c:56` highlighted. | "ChannelCheck reports a critical synchronous MsgSend deadlock: left_rm to right_rm, and back to left_rm." |
| 0:46–0:59 | Card: qcc, secpolcompile, mkifs, `qemu-system-x86_64 -kernel`; KVM unavailable, TCG. | "KVM was unavailable on our host, so every boot ran under QEMU TCG emulation." |
| 0:59–1:08 | `starter.serial`: post-start marker and `QNX channelcheck 8.0.0 … x86pc x86_64`. | "The QNX quickstart image boots and prints its uname." |
| 1:08–1:23 | `deny.serial`: `connect-failed errno=other value=1 call=open`; control run: `value=22 call=msgsend`. | "The open of /dev/gate fails with errno 1, EPERM, the QNX 8 denial code. With only the missing allow rule added, the open succeeds." |
| 1:23–1:38 | `deadlock.serial`: `event=entered`, `handler name=left_rm`, then nothing; status `outcome=timeout waited_sec=61`. | "The finished marker never prints. The host stopped QEMU at its 60 second wait limit: a timeout, not a measured block time." |
| 1:38–1:51 | `PREDICTED_VS_OBSERVED.md` rows: all `inconclusive`; deny evidence "errno criterion met … EPERM". | "Every row is inconclusive by design, because the host recorded kvm=no." |
| 1:51–2:05 | `git diff` of `gate_rm.c`: `ctp->info.cred` → `ConnectClientInfo`. | "QNX 8 has no cred field in the message info, so qcc rejected our resource managers. The autofix now emits the same QNX 8 form." |
| 2:05–2:17 | Card: what the run shows and does not. | "Real QNX guests, emulated without KVM, so the verdicts stay inconclusive. Next, rerun on a KVM-capable host." |
| 2:17–2:24 | Repo URL, Apache-2.0. | "ChannelCheck is open source under Apache 2.0." |

Total: 2:24.
