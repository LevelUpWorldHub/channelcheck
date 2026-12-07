#!/bin/sh
# ChannelCheck — one shot from QNX SDP 8.0 to a predicted-vs-observed report.
# Re-exec under bash when started with sh. Guest serial text is written only by QEMU.
if [ -z "${BASH_VERSION:-}" ]; then
  exec bash "$0" "$@"
fi

set -euo pipefail

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
OUT="$ROOT/build/qnx-prove"
TRANSCRIPTS="$OUT/transcripts"
LOGS="$OUT/logs"
STAGING="$OUT/staging"
STARTER="$OUT/starter"
REPORT="$OUT/PREDICTED_VS_OBSERVED.md"

DENY_WAIT="${CHANNELCHECK_DENY_WAIT:-60}"
DEADLOCK_WAIT="${CHANNELCHECK_DEADLOCK_WAIT:-60}"
STARTER_WAIT="${CHANNELCHECK_STARTER_WAIT:-180}"
# kvm (default) or tcg. tcg is for hosts where KVM is unusable; every status
# file records accel= and kvm= so a TCG run is never reported as KVM.
ACCEL="${CHANNELCHECK_ACCEL:-kvm}"

die() {
  echo "channelcheck: $*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
usage: bash scripts/qnx-prove.sh
       bash scripts/qnx-prove.sh --check
       bash scripts/qnx-prove.sh --help

Build the x86_64 prove images with qcc, secpolcompile, and mkifs, boot them
under QEMU with KVM, capture serial transcripts, then run ChannelCheck and
write build/qnx-prove/PREDICTED_VS_OBSERVED.md.

Requires a Linux x86_64 host, /dev/kvm, and QNX SDP 8.0 already sourced
(qnxsdp-env.sh). This script exits if that environment is missing.
It does not invent qcc, mkifs, secpolcompile, or QEMU output.

--check   run the SDP / KVM preflight and exit
--help    show this text

CHANNELCHECK_ACCEL=tcg boots under QEMU TCG instead of KVM. The report
then says kvm=no; ChannelCheck scores such runs as inconclusive, not matched.

Wait limits (host seconds, not measured guest times):
  CHANNELCHECK_DENY_WAIT        default 60
  CHANNELCHECK_DEADLOCK_WAIT    default 60
  CHANNELCHECK_STARTER_WAIT     default 180
EOF
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "$1 is not on PATH. Source QNX SDP 8.0 first, for example: . \"\$HOME/qnx800/qnxsdp-env.sh\""
}

preflight() {
  if [ "$(uname -s)" != "Linux" ] || [ "$(uname -m)" != "x86_64" ]; then
    die "QNX x86_64 KVM boot needs a Linux x86_64 host. This host is $(uname -s) $(uname -m)."
  fi
  if [ -z "${QNX_HOST:-}" ] || [ -z "${QNX_TARGET:-}" ]; then
    die "QNX SDP 8.0 is not available: QNX_HOST or QNX_TARGET is unset. Source qnxsdp-env.sh from the SDP root (often ~/qnx800 or /opt/qnx800), then rerun. This script does not invent toolchain output."
  fi
  [ -d "$QNX_HOST" ] || die "QNX_HOST is not a directory: $QNX_HOST"
  [ -d "$QNX_TARGET" ] || die "QNX_TARGET is not a directory: $QNX_TARGET"
  need_cmd qcc
  need_cmd mkifs
  need_cmd secpolcompile
  need_cmd mkqnximage
  need_cmd qemu-system-x86_64
  need_cmd make
  need_cmd pgrep
  if ! qcc -V 2>&1 | grep -q gcc_ntox86_64; then
    die "qcc -V did not list gcc_ntox86_64. The SDP on PATH is not the QNX 8 x86_64 toolchain this script calls."
  fi
  READELF=""
  for candidate in "$QNX_HOST"/usr/bin/*readelf; do
    [ -x "$candidate" ] || continue
    case "$candidate" in
      *ntox86_64*|*x86_64*) READELF=$candidate; break ;;
    esac
  done
  if [ -z "$READELF" ]; then
    for candidate in "$QNX_HOST"/usr/bin/*readelf; do
      if [ -x "$candidate" ]; then READELF=$candidate; break; fi
    done
  fi
  [ -n "$READELF" ] || die "No readelf under $QNX_HOST/usr/bin. Refusing to guess the libc SONAME."
  case "$ACCEL" in
    kvm|tcg) ;;
    *) die "CHANNELCHECK_ACCEL must be kvm or tcg, not $ACCEL" ;;
  esac
  if [ "$ACCEL" = kvm ] && { [ ! -r /dev/kvm ] || [ ! -w /dev/kvm ]; }; then
    die "/dev/kvm is not readable and writable. Install qemu-kvm (the QSTI guide's qemu-kvm package) and add this user to the kvm group. Refusing to boot without KVM."
  fi
  command -v node >/dev/null 2>&1 || die "node is not on PATH. ChannelCheck needs Node 22 to score the transcripts."
  [ -e "$ROOT/node_modules/tsx/dist/cli.mjs" ] || die "node_modules/tsx is missing. Run npm install in $ROOT first."
}

elf_needed() {
  "$READELF" -d "$1" | sed -n 's/.*Shared library: \[\([^]]*\)\].*/\1/p'
}

elf_interp() {
  "$READELF" -l "$1" | sed -n 's/.*Requesting program interpreter: \([^]]*\).*/\1/p' | head -n 1
}

rewrite_buildfile() {
  local build=$1
  local libc=$2
  local interp=$3
  local tmp
  # QNX 8 ships the dynamic linker as its own file (usr/lib/ldqnx-64.so.2).
  # QNX 7 used libc as the interpreter. Link to whichever the SDP has.
  local base
  base=$(basename "$interp")
  if [ -f "$QNX_TARGET/x86_64/usr/lib/$base" ] || [ -f "$QNX_TARGET/x86_64/lib/$base" ]; then
    libc=$base
  fi
  tmp=$(mktemp)
  awk -v libc="$libc" -v interp="$interp" '
    /procmgr_symlink/ && /ldqnx/ {
      print "    procmgr_symlink ../../proc/boot/" libc " " interp
      next
    }
    /\[type=link\]/ && /ldqnx/ {
      print "[type=link] " interp "=/proc/boot/" libc
      next
    }
    { print }
  ' "$build" > "$tmp"
  mv "$tmp" "$build"
}

append_needed() {
  local build=$1
  shift
  local soname
  for soname in "$@"; do
    [ -n "$soname" ] || continue
    if ! grep -qx "$soname" "$build"; then
      printf '%s\n' "$soname" >> "$build"
    fi
  done
}

stage_probe() {
  local name=$1
  local src=$2
  local buildfile=$3
  shift 3
  local stage="$STAGING/$name"
  local libc="" interp="" soname bin seen_interp=""
  rm -rf "$stage"
  mkdir -p "$stage"
  cp -a "$src"/. "$stage"/
  rm -f "$stage"/*.ifs "$stage"/*.sym
  local needed_file
  needed_file=$(mktemp)
  : > "$needed_file"
  for bin in "$@"; do
    [ -f "$stage/$bin" ] || die "missing staged binary $stage/$bin"
    local this_interp this_libc
    this_interp=$(elf_interp "$stage/$bin" || true)
    [ -n "$this_interp" ] || die "$bin has no ELF interpreter. Refusing to guess the dynamic linker path."
    if [ -n "$seen_interp" ] && [ "$seen_interp" != "$this_interp" ]; then
      die "$bin interpreter $this_interp differs from $seen_interp"
    fi
    seen_interp=$this_interp
    this_libc=$(elf_needed "$stage/$bin" | grep -E '^libc\.so' | head -n 1 || true)
    if [ -n "$this_libc" ]; then
      if [ -n "$libc" ] && [ "$libc" != "$this_libc" ]; then
        die "$bin needs $this_libc but another binary needs $libc"
      fi
      libc=$this_libc
    fi
    elf_needed "$stage/$bin" >> "$needed_file"
  done
  [ -n "$libc" ] || die "readelf found no libc.so NEEDED entry. Refusing to guess it."
  interp=$seen_interp
  {
    echo "libc=$libc"
    echo "interpreter=$interp"
    echo "needed:"
    sort -u "$needed_file"
  } | tee "$LOGS/$name.elf.txt"
  rewrite_buildfile "$stage/$buildfile" "$libc" "$interp"
  # shellcheck disable=SC2046
  append_needed "$stage/$buildfile" $(sort -u "$needed_file")
  rm -f "$needed_file"
  echo "channelcheck: mkifs -v $buildfile ${name}.ifs"
  # mkifs resolves bare host names through MKIFS_PATH, not the cwd. Put the
  # staging dir first, then the SDP x86_64 target dirs.
  local t="$QNX_TARGET/x86_64"
  local mpath="$stage:$t/boot/sys:$t/sbin:$t/usr/sbin:$t/bin:$t/usr/bin:$t/lib:$t/lib/dll:$t/usr/lib"
  if ! (cd "$stage" && MKIFS_PATH="$mpath" mkifs -v "$buildfile" "${name}.ifs") > "$LOGS/$name.mkifs.txt" 2>&1; then
    echo "channelcheck: mkifs failed. Log: $LOGS/$name.mkifs.txt" >&2
    tail -n 40 "$LOGS/$name.mkifs.txt" >&2 || true
    die "mkifs failed for $name"
  fi
}

write_preamble() {
  local file=$1
  shift
  : > "$file"
  local line
  for line in "$@"; do
    printf '# channelcheck-host %s\n' "$line" >> "$file"
  done
}

kvm_of_pid() {
  local pid=$1
  local args
  if [ ! -r "/proc/$pid/cmdline" ]; then
    echo unknown
    return
  fi
  args=$(tr '\0' ' ' < "/proc/$pid/cmdline")
  case "$args" in
    *"-accel kvm"*|*" -enable-kvm"*|*" --enable-kvm"*) echo yes ;;
    *) echo no ;;
  esac
}

write_status() {
  local file=$1 outcome=$2 kvm=$3 waited=$4
  cat > "$file" <<EOF
outcome=$outcome
kvm=$kvm
accel=$ACCEL
waited_sec=$waited
EOF
}

boot_probe() {
  local name=$1
  local wait_limit=$2
  local mode=$3
  local ifs="$STAGING/$name/${name}.ifs"
  local serial="$TRANSCRIPTS/${name}.serial"
  local status="$TRANSCRIPTS/${name}.status"
  [ -f "$ifs" ] || die "IFS missing: $ifs"
  local cmd=(
    qemu-system-x86_64
    -accel "$ACCEL"
    -cpu max
    -smp 1
    -m 512
    -display none
    -kernel "$ifs"
    -serial stdio
  )
  write_preamble "$serial" \
    "scenario=$name" \
    "qemu_command=${cmd[*]}" \
    "cpu_flag=-cpu max is the QNX blog flag; -accel and -m 512 are not on that page" \
    "accel=$ACCEL" \
    "note=lines that do not start with # channelcheck-host came from QEMU"
  echo "channelcheck: booting $name (host wait limit ${wait_limit}s)"
  "${cmd[@]}" >> "$serial" 2>&1 &
  local qpid=$!
  local start now elapsed kvm=unknown outcome=boot-failed
  start=$(date +%s)
  while true; do
    now=$(date +%s)
    elapsed=$((now - start))
    if kill -0 "$qpid" 2>/dev/null; then
      kvm=$(kvm_of_pid "$qpid")
    fi
    if [ "$mode" = "deny" ] || [ "$mode" = "deny-control" ]; then
      if grep -q 'CHANNELCHECK_MARKER scenario=deny event=connect-failed' "$serial" \
        || grep -q 'CHANNELCHECK_MARKER scenario=deny event=connect-ok' "$serial"; then
        outcome=exited
        break
      fi
    else
      if grep -q 'CHANNELCHECK_MARKER scenario=deadlock event=connect-failed' "$serial" \
        || grep -q 'CHANNELCHECK_MARKER scenario=deadlock event=finished' "$serial"; then
        outcome=exited
        break
      fi
    fi
    if ! kill -0 "$qpid" 2>/dev/null; then
      outcome=boot-failed
      break
    fi
    if [ "$elapsed" -ge "$wait_limit" ]; then
      outcome=timeout
      break
    fi
    sleep 1
  done
  if kill -0 "$qpid" 2>/dev/null; then
    kill "$qpid" 2>/dev/null || true
    sleep 1
    if kill -0 "$qpid" 2>/dev/null; then
      kill -9 "$qpid" 2>/dev/null || true
    fi
  fi
  wait "$qpid" 2>/dev/null || true
  now=$(date +%s)
  elapsed=$((now - start))
  if [ "$kvm" = "unknown" ]; then
    kvm=no
  fi
  write_status "$status" "$outcome" "$kvm" "$elapsed"
  echo "channelcheck: $name outcome=$outcome kvm=$kvm waited_sec=$elapsed"
}

boot_starter() {
  local serial="$TRANSCRIPTS/starter.serial"
  local status="$TRANSCRIPTS/starter.status"
  mkdir -p "$STARTER"
  echo "channelcheck: mkqnximage --type=qemu --arch=x86_64 (QEMU starter image)"
  (
    cd "$STARTER"
    if [ ! -d local/snippets ]; then
      mkqnximage --type=qemu --arch=x86_64 --hostname=channelcheck </dev/null
    fi
  ) > "$LOGS/starter.mkqnximage-create.txt" 2>&1 || {
    tail -n 40 "$LOGS/starter.mkqnximage-create.txt" >&2 || true
    write_status "$status" boot-failed no 0
    die "mkqnximage failed while creating the QEMU image. Log: $LOGS/starter.mkqnximage-create.txt"
  }
  mkdir -p "$STARTER/local/snippets"
  cat > "$STARTER/local/snippets/post_start.custom" <<'EOF'
echo CHANNELCHECK_MARKER scenario=starter event=post-start
uname -a || true
EOF
  # Binaries are already in the probe IFSs. The starter snippet only proves the
  # QSTI-style image reached a shell. Its policy is the mkqnximage policy.
  (
    cd "$STARTER"
    mkqnximage --type=qemu --arch=x86_64 --build </dev/null
  ) > "$LOGS/starter.mkqnximage-build.txt" 2>&1 || {
    tail -n 40 "$LOGS/starter.mkqnximage-build.txt" >&2 || true
    write_status "$status" boot-failed no 0
    die "mkqnximage --build failed. Log: $LOGS/starter.mkqnximage-build.txt"
  }
  if [ ! -f "$STARTER/output/qemu.out" ]; then
    : > "$STARTER/output/qemu.out" || true
  fi
  # mkqnximage --run needs a host bridge (brctl, qemu-bridge-helper, sudo
  # setup). The starter only has to prove the image reaches its shell, so
  # boot the same output/ifs.bin and disk with QEMU directly, no network.
  local starter_cmd=(
    qemu-system-x86_64
    -accel "$ACCEL"
    -cpu max
    -smp 2
    -m 1G
    -display none
    -drive "file=$STARTER/output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on"
    -kernel "$STARTER/output/ifs.bin"
    -serial "file:$STARTER/output/qemu.out"
  )
  rm -f "$STARTER/output/qemu.out"
  echo "channelcheck: booting starter (mkqnximage image, host wait limit ${STARTER_WAIT}s)"
  echo "${starter_cmd[*]}" > "$LOGS/starter.qemu-command.txt"
  local start now elapsed runpid
  start=$(date +%s)
  "${starter_cmd[@]}" > "$LOGS/starter.qemu-run.txt" 2>&1 &
  runpid=$!
  local outcome=timeout kvm=unknown
  while true; do
    now=$(date +%s)
    elapsed=$((now - start))
    if kill -0 "$runpid" 2>/dev/null; then
      kvm=$(kvm_of_pid "$runpid")
    else
      outcome=boot-failed
      break
    fi
    if [ -f "$STARTER/output/qemu.out" ] && grep -q 'CHANNELCHECK_MARKER scenario=starter event=post-start' "$STARTER/output/qemu.out"; then
      sleep 2
      outcome=exited
      break
    fi
    if [ "$elapsed" -ge "$STARTER_WAIT" ]; then
      outcome=timeout
      break
    fi
    sleep 2
  done
  if kill -0 "$runpid" 2>/dev/null; then
    kill "$runpid" 2>/dev/null || true
  fi
  wait "$runpid" 2>/dev/null || true
  now=$(date +%s)
  elapsed=$((now - start))
  if [ -f "$STARTER/output/qemu.out" ]; then
    {
      echo "# channelcheck-host scenario=starter"
      echo "# channelcheck-host source=output/qemu.out (QEMU -serial file) booting the mkqnximage output/ifs.bin"
      echo "# channelcheck-host qemu_command=${starter_cmd[*]}"
      echo "# channelcheck-host accel=$ACCEL"
      echo "# channelcheck-host note=bytes below were copied from QEMU's console file"
      cat "$STARTER/output/qemu.out"
    } > "$serial"
  else
    write_preamble "$serial" "scenario=starter" "note=output/qemu.out was not created"
    outcome=boot-failed
  fi
  if [ "$kvm" = "unknown" ]; then
    kvm=no
  fi
  write_status "$status" "$outcome" "$kvm" "$elapsed"
  echo "channelcheck: starter outcome=$outcome kvm=$kvm waited_sec=$elapsed"
}

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  --check) preflight; echo "channelcheck: SDP preflight passed (qcc, mkifs, secpolcompile, mkqnximage, qemu-system-x86_64, /dev/kvm)."; exit 0 ;;
  "") ;;
  *) die "unknown argument: $1 (try --help)" ;;
esac

preflight
mkdir -p "$TRANSCRIPTS" "$LOGS"

echo "channelcheck: compiling x86_64 samples with qcc -Vgcc_ntox86_64"
make -C "$ROOT/examples/prove-deny" CPU=x86_64 gate_rm gate_client deny.secpol.bin
make -C "$ROOT/examples/prove-deadlock" CPU=x86_64 left_rm right_rm trigger deadlock.secpol.bin
# The scan-only examples are not booted. Build them best-effort so a real
# qcc / secpolcompile rejection is logged instead of hiding the two probes.
build_extra() {
  local dir=$1
  shift
  if make -C "$ROOT/examples/$dir" CPU=x86_64 "$@" > "$LOGS/extra.$dir.txt" 2>&1; then
    echo "channelcheck: extra example $dir built" | tee -a "$LOGS/extra-examples.txt"
  else
    echo "channelcheck: extra example $dir FAILED to build (not booted). Log: $LOGS/extra.$dir.txt" | tee -a "$LOGS/extra-examples.txt"
  fi
}
: > "$LOGS/extra-examples.txt"
build_extra adas-sensor-bus sensor_rm fusion adas.secpol.bin
build_extra factory-plc plc_cell supervisor plc.secpol.bin
build_extra hardened-baseline telemetry_rm telemetry_client telemetry.secpol.bin
build_extra infusion-pump pump_rm clinician_ui pump.secpol.bin

stage_probe deny "$ROOT/examples/prove-deny" deny.build gate_rm gate_client
stage_probe deadlock "$ROOT/examples/prove-deadlock" deadlock.build left_rm right_rm trigger

# Control: the same deny image with the one missing allow rule added. If the
# open then succeeds, the denial above was caused by that rule's absence.
stage_probe deny-control "$ROOT/examples/prove-deny" deny.build gate_rm gate_client
printf '\n# deny-control only: the rule ChannelCheck says is missing.\nallow gate_client_t gate_t:channel connect;\n' >> "$STAGING/deny-control/deny.secpol"
(cd "$STAGING/deny-control" && secpolcompile -o deny.secpol.bin deny.secpol && rm -f deny.ifs \
  && MKIFS_PATH="$STAGING/deny-control:$QNX_TARGET/x86_64/boot/sys:$QNX_TARGET/x86_64/sbin:$QNX_TARGET/x86_64/usr/sbin:$QNX_TARGET/x86_64/bin:$QNX_TARGET/x86_64/usr/bin:$QNX_TARGET/x86_64/lib:$QNX_TARGET/x86_64/lib/dll:$QNX_TARGET/x86_64/usr/lib" mkifs deny.build deny-control.ifs) \
  > "$LOGS/deny-control.rebuild.txt" 2>&1 || die "deny-control rebuild failed. Log: $LOGS/deny-control.rebuild.txt"

boot_probe deny "$DENY_WAIT" deny
boot_probe deny-control "$DENY_WAIT" deny-control
boot_probe deadlock "$DEADLOCK_WAIT" deadlock
boot_starter
node "$ROOT/node_modules/tsx/dist/cli.mjs" "$ROOT/src/cli/index.ts" compare \
  --out "$REPORT" \
  --scan "deny|$STAGING/deny|$TRANSCRIPTS/deny.serial|$TRANSCRIPTS/deny.status|QNX-SEC-MISSING-ALLOW" \
  --scan "deadlock|$STAGING/deadlock|$TRANSCRIPTS/deadlock.serial|$TRANSCRIPTS/deadlock.status|QNX-IPC-DEADLOCK" \
  --boot "starter|starter|$TRANSCRIPTS/starter.serial|$TRANSCRIPTS/starter.status" | tee "$LOGS/compare.txt"
echo "channelcheck: wrote $REPORT"
if grep -q 'deny=matched' "$LOGS/compare.txt" && grep -q 'deadlock=matched' "$LOGS/compare.txt" && grep -q 'starter=matched' "$LOGS/compare.txt"; then
  exit 0
fi
die "predicted vs observed did not match on every scenario. See $REPORT"
