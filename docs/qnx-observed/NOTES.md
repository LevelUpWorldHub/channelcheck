# About these files

Captured on Dec 7, 2026 by `CHANNELCHECK_ACCEL=tcg bash scripts/qnx-prove.sh` on a Linux x86_64 host with QNX SDP 8.0 (`com.qnx.qnx800` 8.0.0.00141) and QEMU 10.0.13, under TCG (KVM was unusable on that host). They were copied from `build/qnx-prove/`.

Two byte-level normalizations, nothing else:

- Line endings: the guest console wrote CRLF. The committed `.serial` files use LF only, because they were uploaded through the GitHub contents API.
- `transcripts/starter.serial` had its NUL (0x00) bytes removed so it is a text file.

Every `CHANNELCHECK_MARKER` line is otherwise byte-for-byte what QEMU captured.
