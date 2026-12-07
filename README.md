# ChannelCheck

Apache License 2.0. The full text is [LICENSE](LICENSE).

Static analyzer, IPC deadlock detector, and interactive security-policy workbench for QNX SDP 8.0.

ChannelCheck reads the three artifacts that actually define a QNX 8.0 image: the `mkifs` buildfile, the security policy, and the Neutrino C that calls `MsgSend` and `resmgr_attach`. One engine serves the CLI and the browser. It runs on Linux, macOS, and Windows with Node 22. It does not need the QNX toolchain to analyze a tree.

## What it checks

**IFS buildfiles (`.build`).** Real `mkifs` syntax: `[virtual=x86_64,bios]`, `[+script]`, `[uid= gid= perms=]`, `[type=link]`, `procnto-smp-instr`, `startup-*`, `secpolpush`, `io-sock`, `devc-*`, `slogger2`. It flags a missing or late `secpolpush`, root-owned daemons without `on -T`, setuid and world-writable modes, an unsafe `PATH=`, `ksh` or `qconn` left in the image, duplicate targets, and a foreground command that blocks the rest of the script.

**Security policy (`.secpol`).** Real QNX 8.0 statements: `allow`, `allow_attach`, `allow_channel`, `allow_link`, `ability`, `procmgr_ability`, `PROCMGR_AID_*`, `derive_type`, and `on -T` in the buildfile. It flags wildcard allows, `PROCMGR_AID_ROOT`, `PROCMGR_AID_MEM_PHYS`, `PROCMGR_AID_ABLE_PRIV`, types the image never launches, types the policy never declares, and a `MsgSend` with no `allow … :channel connect`.

**Message passing.** `ChannelCreate`, `ChannelCreate_r`, `ConnectAttach`, `MsgSend`, `MsgSendv`, `MsgReceive`, `MsgReceivePulse`, `MsgReply`, `resmgr_attach`, `dispatch_create_channel`, `secpol_transition_type`, `SIGEV_PULSE_INIT`. It builds the cross-process graph, finds synchronous `MsgSend` cycles between receive threads, flags channels that can inherit a client's priority, and flags unchecked sends and unguarded `io_devctl` / `io_open` handlers.

`channelcheck policy` prints a policy synthesized from the paths and the edges it saw. The synthesis is deterministic. It is not a language model, and it does not grant root.

## Host setup

Node.js 22 or newer.

```bash
npm install
npm test
npm run typecheck
npm run dev
```

The workbench listens on [http://127.0.0.1:4179](http://127.0.0.1:4179). It opens on the ADAS sensor bus, which is broken on purpose.

```bash
npx channelcheck scan examples/adas-sensor-bus
npx channelcheck graph examples/adas-sensor-bus
npx channelcheck fix examples/adas-sensor-bus --dry-run
npx channelcheck fix examples/adas-sensor-bus --write
npx channelcheck sarif examples/adas-sensor-bus -o adas.sarif
npx channelcheck ci examples/adas-sensor-bus          # exits 1
npx channelcheck ci examples/hardened-baseline        # exits 0
npx channelcheck policy examples/hardened-baseline
npm run build && npx channelcheck ui --port 4179
```

`scan` always exits 0. `ci` exits 1 when any finding is critical or error. `fix` is a dry run unless you pass `--write`.

Drop your own `.build`, `.secpol`, and `.c` files onto the workbench. Edit them in the Source tab. The score updates as you type. **Apply safe fixes** patches the buildfile, the policy, and the C in the browser and shows the diff.

## Samples

| Workspace | CPU in the buildfile | What it is for |
| --- | --- | --- |
| `examples/adas-sensor-bus` | x86_64 BIOS | The demo. MsgSend cycle, root abilities, ksh, late secpolpush. |
| `examples/infusion-pump` | aarch64le raw | High-priority unconfined pump, physical-memory ability. |
| `examples/factory-plc` | x86_64 BIOS | Wildcard channel allow, qconn, duplicate target. |
| `examples/hardened-baseline` | x86_64 BIOS | Clean image. `channelcheck ci` exits 0. |
| `examples/prove-deny` | x86_64 multiboot | Client has no `channel connect` rule. Built by `scripts/qnx-prove.sh`. |
| `examples/prove-deadlock` | x86_64 multiboot | Synchronous `MsgSend` cycle. The host wait is a timeout, not a measured block time. |

## QNX SDP 8.0 and QEMU

Target for the proof run: **QNX SDP 8.0**, guest **QEMU x86_64**, toolchain **`qcc -Vgcc_ntox86_64`**. Host: Linux x86_64 with KVM (`/dev/kvm`).

One command, after the SDP environment is sourced:

```bash
bash scripts/qnx-prove.sh
```

That script compiles the sample C with `qcc`, compiles every `.secpol` with `secpolcompile -o`, builds the two prove images with `mkifs -v`, boots them with `qemu-system-x86_64 -accel kvm -kernel`, captures serial to `build/qnx-prove/transcripts/`, boots a `mkqnximage --type=qemu --arch=x86_64` image headless (`--run=-h`), and writes `build/qnx-prove/PREDICTED_VS_OBSERVED.md`. If `QNX_HOST` or `qcc` is missing it exits and says so. It does not invent toolchain or serial output.

`bash scripts/qnx-prove.sh --check` only runs that preflight.

### What was run in this repository

No serial transcript is in this tree. `qcc`, `mkifs`, `secpolcompile`, and QEMU were not executed here. The section below is the place to paste the report after the script runs on a machine that has SDP 8.0. Until then it stays empty on purpose.

### Observed on QNX — fill after `scripts/qnx-prove.sh`

<!-- Paste build/qnx-prove/PREDICTED_VS_OBSERVED.md and the transcript files here only after the script prints them. Do not type a console log from memory. -->

(none)

### Commands the script uses, and what was checked against the docs

Checked against the QNX pages fetched while preparing this tree (QNX Everywhere QSTI getting started, QNX SDP 8.0 `mkifs`, `secpolcompile`, `mkqnximage`, and the security-policy language; plus the QNX "From the Board Up" multiboot article):

- Source `qnxsdp-env.sh`. QSTI package id `com.qnx.qnx800.quickstart.qemu`, unpacked under the SDP `images/qemu` tree. Install `qemu-kvm` on Ubuntu as that guide says.
- `secpolcompile -o <compiled> <policy>` and ship the blob as `/proc/boot/secpol.bin`.
- `mkifs` buildfile attribute `[virtual=x86_64,multiboot]` (bootfile `multiboot.boot`). `mkifs -v buildfile image`.
- Bootstrap `startup-x86 -D 8250` then `procnto-smp-instr`, and `qemu-system-x86_64 -cpu max -smp 1 -display none -kernel image.ifs -serial stdio`, from the QNX multiboot article.
- `mkqnximage --type=qemu --arch=x86_64`, snippets `local/snippets/post_start.custom` (shell) and `ifs_files.custom` (mkifs syntax), headless `mkqnximage --run=-h`, console file `output/qemu.out`, stop with `mkqnximage --stop`.
- `allow <client> <server>:channel connect` is the rule a typed channel connect needs.

Not on those pages, so the script records them in the transcript preamble and a failed boot stays a failed boot:

- `-accel kvm` and `-m 512` on the probe QEMU command. KVM is required by this script (`/dev/kvm`). The QSTI guide installs a KVM-enabled QEMU; it does not show this exact `mkifs` command line.
- `devc-ser8250 -e -b115200 0x3f8,4` together with `startup-x86 -D 8250` on the same UART.
- The libc symlink. The script reads the ELF interpreter and `NEEDED` entries with the SDP `readelf` and rewrites the staged buildfile. It does not keep a guessed SONAME when they disagree.
- `-lsecpol` on resource managers that call `secpol_transition_type`. `qcc` will fail the script if that library name is wrong.
- Whether `mkqnximage --run=-h` puts `kvm` on the QEMU command line. The script reads `/proc/<pid>/cmdline` and will not call that boot "matched" unless it does.
- The numeric value of `EACCES`. The guest prints `errno=EACCES` only when the headers' `EACCES` compares equal. The report matches that token. It does not assume a number.
- `io_read_t` / `_IO_READ` field layout used by the deadlock probe. `qcc` accepts or rejects it. The report accepts a hang only if the guest prints `event=entered` and never `event=finished`.

The older `scripts/qemu-x86_64.sh` and `scripts/qemu-aarch64le.sh` launchers still refuse to run without `qcc`. They are not the proof command. `virtual=x86_64,bios` images are disk images (`-drive file=…,format=raw`). `virtual=aarch64le,raw` is `qemu-system-aarch64 -M virt -kernel`. Neither launcher has been executed in this repository.

### Install, then the one command

1. Request the free non-commercial license at [qnx.com/getqnx](https://www.qnx.com/getqnx) and install **QNX Software Center**, then **QNX SDP 8.0**.
2. In QNX Software Center, install the QEMU quickstart package `com.qnx.qnx800.quickstart.qemu` (QSTI) and the x86_64 OS target the SDP uses for `startup-x86` and `procnto-smp-instr`.
3. On Ubuntu, install QEMU with KVM as the [QSTI guide](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/about.html) describes (`qemu-system-x86` and `qemu-kvm`).
4. Source the SDP and run the proof script:

```bash
. ~/qnx800/qnxsdp-env.sh
bash scripts/qnx-prove.sh
```

`~/qnx800` is the path the QSTI guide calls typical. Use the directory where Software Center actually installed the SDP if it differs. The script also accepts `/opt/qnx800` only because that is a common layout; it does not search the disk for a license.

Makefiles select the compiler variant: `CPU=x86_64` → `qcc -Vgcc_ntox86_64`, `CPU=aarch64le` → `qcc -Vgcc_ntoaarch64le`. CMake toolchains are `cmake/qnx800-x86_64.cmake` and `cmake/qnx800-aarch64le.cmake`. They require `QNX_HOST` and `QNX_TARGET`. Resource managers link `-lsecpol`.

Host checks that did run here: `npm test`, `npm run typecheck`, and the CLI against the workspaces. Pages used for the command list:

- [QSTI getting started](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/getting_started.html)
- [mkifs](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html)
- [mkqnximage](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkqnximage.html)
- [secpolcompile](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/secpolcompile.html)
- [Security policy language](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/secpol_language.html)

## Codelab

[docs/CODELAB.md](docs/CODELAB.md) is a six-step lesson: write the resource manager, the buildfile, and the policy; break the ADAS image; repair it with ChannelCheck; build and boot on SDP 8.0. The same steps are in the workbench Codelab tab and in [docs/codelab/index.html](docs/codelab/index.html).

## Layout

```
src/engine     parsers, graph, fixer, SARIF  (no filesystem, no DOM)
src/cli        channelcheck
web/           Vite workbench
examples/      four QNX 8.0 workspaces
cmake/         qnx800-x86_64.cmake, qnx800-aarch64le.cmake
scripts/       qnx-prove.sh and the older QEMU launchers
```

The workbench imports `src/engine` directly. `npm run build` typechecks the CLI into `dist/` and writes the static site to `dist-web/`. `vercel.json` publishes `dist-web`.

## License

Apache-2.0. See [LICENSE](LICENSE).
