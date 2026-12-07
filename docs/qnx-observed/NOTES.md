# About these files

Captured on Dec 7, 2026 by `CHANNELCHECK_ACCEL=tcg bash scripts/qnx-prove.sh` on a Linux x86_64 host with QNX SDP 8.0 (`com.qnx.qnx800` 8.0.0.00141) and QEMU 10.0.13, under TCG (KVM was unusable on that host). They were copied from `build/qnx-prove/`.

Two byte-level normalizations, nothing else:

- Line endings: the guest console wrote CRLF. The committed `.serial` files use LF only, because they were uploaded through the GitHub contents API.
- `transcripts/starter.serial` had its NUL (0x00) bytes removed so it is a text file.

Every `CHANNELCHECK_MARKER` line is otherwise byte-for-byte what QEMU captured.

## Report regeneration

`PREDICTED_VS_OBSERVED.md` was regenerated on Dec 7, 2026 with `channelcheck compare` from the transcript and status files in this folder (the real Dec 7 run, TCG). No new QNX run was made, and no transcript changed. The only difference is the scoring: by Mark's decision of Dec 7, 2026, the deny check accepts `EPERM` (1) as well as `EACCES` (13), so the deny row now reads "errno criterion met" with `EPERM (1, QNX 8 denial code)`. It is still **inconclusive** because the host status records `kvm=no`.
