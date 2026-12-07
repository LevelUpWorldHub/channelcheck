# Demo script — shorter than three minutes

Record this only after `bash scripts/qnx-prove.sh` has exited on a Linux x86_64 machine with QNX SDP 8.0. The terminal must be the real run. Do not read numbers that are not on the screen. If the script has not been run, do not record this video and do not substitute a static score for a serial log.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:15 | Title card: ChannelCheck, QNX SDP 8.0, QEMU x86_64. Cut to the terminal in the repo. | "ChannelCheck reads the mkifs buildfile, the secpol policy, and the Neutrino MsgSend calls. This terminal is about to boot the same sources on QNX." |
| 0:15–1:05 | `bash scripts/qnx-prove.sh` already running, or the replay of its serial file `build/qnx-prove/transcripts/deny.serial` scrolling. Point at a `CHANNELCHECK_MARKER` line that is actually visible. | "qcc built the guests. secpolcompile built the policy. mkifs built a multiboot image. QEMU is headless — say KVM or TCG, whichever the status file records (the Dec 7 run was TCG). This line is the guest, not a slide." |
| 1:05–1:35 | Open `deadlock.serial` or the live window. Point at `event=entered` if it is there, and at the absence of `event=finished` if that is what the file shows. Then the host status line `outcome=` from `deadlock.status`. | "The two resource managers MsgSend to each other. ChannelCheck called that a deadlock. The host stopped QEMU on its wait limit. Read the status file. Do not turn the wait limit into a duration." |
| 1:35–2:05 | `build/qnx-prove/PREDICTED_VS_OBSERVED.md` on screen. Finger on the deny row and the deadlock row, whatever verdicts the file actually contains. | "Same inputs, side by side. Predicted rule, then the marker QEMU wrote. If a row is not matched, say that. The report is only as good as this run." |
| 2:05–2:35 | Workbench, ADAS graph, red cycle, then Apply safe fixes if you have time. Codelab tab, step 6, showing `scripts/qnx-prove.sh`. | "The workbench is the same engine, on the ADAS sample you can fix in the browser. The codelab ends on the command that just booted QNX." |
| 2:35–2:50 | Repo root: `LICENSE`, then the ChannelCheck wordmark. | "Apache-2.0. Host tool for QNX 8. The serial log is from this machine's QEMU, and the analyzer is what flagged the image before it booted." |

Total: 2:50.
