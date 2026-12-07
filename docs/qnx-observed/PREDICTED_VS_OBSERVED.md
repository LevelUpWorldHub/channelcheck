# Predicted vs observed on QNX

This report compares a ChannelCheck scan with transcript and host-status files it was given. It does not create serial output. A verdict is a QNX observation only when those files were written by `scripts/qnx-prove.sh` on a machine with QNX SDP 8.0.

| Scenario | Predicted | Verdict |
| --- | --- | --- |
| deny | QNX-SEC-MISSING-ALLOW gate_client.c:46 No allow gate_client_t gate_t:channel connect rule for the MsgSend to /dev/gate. | inconclusive |
| deadlock | QNX-IPC-DEADLOCK right_rm.c:56 Synchronous MsgSend deadlock: left_rm → right_rm → left_rm. | inconclusive |
| starter | boot marker `event=post-start` | inconclusive |

## deny

Verdict: **inconclusive**.

Predicted:

- QNX-SEC-MISSING-ALLOW gate_client.c:46 No allow gate_client_t gate_t:channel connect rule for the MsgSend to /dev/gate.

Evidence:

- errno criterion met: guest printed a denial open failure (EPERM (1, QNX 8 denial code); marker: CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=open), but KVM was not recorded as yes
- host status records kvm=no, so this boot is not a KVM observation
- host waited_sec=2 is the host wait limit, not a measured guest time
- CHANNELCHECK_MARKER scenario=deny event=script
- CHANNELCHECK_MARKER scenario=deny event=server-up
- CHANNELCHECK_MARKER scenario=deny event=start
- CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=open

Transcript lines used (host preamble and guest markers; other console text is omitted):

```
# channelcheck-host scenario=deny
# channelcheck-host qemu_command=qemu-system-x86_64 -accel tcg -cpu max -smp 1 -m 512 -display none -kernel /workspace/channelcheck-qnx/build/qnx-prove/staging/deny/deny.ifs -serial stdio
# channelcheck-host cpu_flag=-cpu max is the QNX blog flag; -accel and -m 512 are not on that page
# channelcheck-host accel=tcg
# channelcheck-host note=lines that do not start with # channelcheck-host came from QEMU
CHANNELCHECK_MARKER scenario=deny event=script
CHANNELCHECK_MARKER scenario=deny event=server-up
CHANNELCHECK_MARKER scenario=deny event=start
CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=1 call=open
```

## deadlock

Verdict: **inconclusive**.

Predicted:

- QNX-IPC-DEADLOCK right_rm.c:56 Synchronous MsgSend deadlock: left_rm → right_rm → left_rm.

Evidence:

- the guest entered the send and the host timed out, but KVM was not recorded as yes
- host status records kvm=no, so this boot is not a KVM observation
- host waited_sec=61 is the host wait limit, not a measured guest time
- CHANNELCHECK_MARKER scenario=deadlock event=script
- CHANNELCHECK_MARKER scenario=deadlock event=server-up name=left_rm
- CHANNELCHECK_MARKER scenario=deadlock event=server-up name=right_rm
- CHANNELCHECK_MARKER scenario=deadlock event=start
- CHANNELCHECK_MARKER scenario=deadlock event=entered
- CHANNELCHECK_MARKER scenario=deadlock event=handler name=left_rm

Transcript lines used (host preamble and guest markers; other console text is omitted):

```
# channelcheck-host scenario=deadlock
# channelcheck-host qemu_command=qemu-system-x86_64 -accel tcg -cpu max -smp 1 -m 512 -display none -kernel /workspace/channelcheck-qnx/build/qnx-prove/staging/deadlock/deadlock.ifs -serial stdio
# channelcheck-host cpu_flag=-cpu max is the QNX blog flag; -accel and -m 512 are not on that page
# channelcheck-host accel=tcg
# channelcheck-host note=lines that do not start with # channelcheck-host came from QEMU
CHANNELCHECK_MARKER scenario=deadlock event=script
CHANNELCHECK_MARKER scenario=deadlock event=server-up name=left_rm
CHANNELCHECK_MARKER scenario=deadlock event=server-up name=right_rm
CHANNELCHECK_MARKER scenario=deadlock event=start
CHANNELCHECK_MARKER scenario=deadlock event=entered
CHANNELCHECK_MARKER scenario=deadlock event=handler name=left_rm
```

## starter

Verdict: **inconclusive**.

Evidence:

- post-start marker is present, but KVM was not recorded as yes
- host status records kvm=no, so this boot is not a KVM observation
- host waited_sec=24 is the host wait limit, not a measured guest time
- CHANNELCHECK_MARKER scenario=starter event=post-start

Transcript lines used (host preamble and guest markers; other console text is omitted):

```
# channelcheck-host scenario=starter
# channelcheck-host source=output/qemu.out (QEMU -serial file) booting the mkqnximage output/ifs.bin
# channelcheck-host qemu_command=qemu-system-x86_64 -accel tcg -cpu max -smp 2 -m 1G -display none -drive file=/workspace/channelcheck-qnx/build/qnx-prove/starter/output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on -kernel /workspace/channelcheck-qnx/build/qnx-prove/starter/output/ifs.bin -serial file:/workspace/channelcheck-qnx/build/qnx-prove/starter/output/qemu.out
# channelcheck-host accel=tcg
# channelcheck-host note=bytes below were copied from QEMU's console file
CHANNELCHECK_MARKER scenario=starter event=post-start
```

