#!/usr/bin/env python3
"""Build the ChannelCheck QNX demo video from REAL material only.

Terminal scenes run the real ChannelCheck CLI at build time and render its
stdout. QNX scenes read the committed guest transcripts in docs/qnx-observed/.
Narration: edge-tts (en-US-AndrewNeural), one clip per caption chunk.
Needs: Pillow, edge-tts, ffmpeg, DejaVu fonts, the QNX SDP at ~/qnx800 (for its build id).
Usage: CHANNELCHECK_VIDEO_OUT=/tmp/v python3 scripts/video/build_video.py
"""
import json, os, re, subprocess, textwrap
from PIL import Image, ImageDraw, ImageFont

REPO = os.environ.get("CHANNELCHECK_REPO", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
OUT = os.environ.get("CHANNELCHECK_VIDEO_OUT", os.path.join(REPO, "video-out"))
WORK = f"{OUT}/work"
TTS = os.environ.get("EDGE_TTS", "edge-tts")
VOICE = "en-US-AndrewNeural"
W, H = 1920, 1080
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANSB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
BG = (14, 17, 23); PANEL = (24, 28, 36); FG = (220, 224, 230); DIM = (140, 148, 160)
ACCENT = (64, 196, 255); HL = (92, 74, 10); HLFG = (255, 226, 120); RED = (255, 110, 110); GREEN = (120, 220, 140)
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
os.makedirs(WORK, exist_ok=True)

def font(path, size): return ImageFont.truetype(path, size)

def run(cmd):
    r = subprocess.run(cmd, cwd=REPO, shell=True, capture_output=True, text=True)
    return r.stdout + r.stderr, r.returncode

def read(rel):
    return open(f"{REPO}/{rel}", encoding="utf-8", errors="replace").read()

def clean(text):
    return [re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", ANSI.sub("", l)).rstrip() for l in text.split("\n")]

def caption(d, text):
    f = font(SANS, 40)
    lines = textwrap.wrap(text, 78)
    lh = 52; boxh = lh * len(lines) + 36
    y0 = H - boxh - 28
    d.rounded_rectangle([60, y0, W - 60, y0 + boxh], 14, fill=(0, 0, 0))
    for i, l in enumerate(lines):
        tw = d.textlength(l, font=f)
        d.text(((W - tw) / 2, y0 + 18 + i * lh), l, font=f, fill=(255, 255, 255))

def header(d, title, sub=None):
    d.rectangle([0, 0, W, 96], fill=PANEL)
    d.text((48, 22), title, font=font(SANSB, 44), fill=ACCENT)
    if sub:
        tw = d.textlength(sub, font=font(SANS, 28))
        d.text((W - 48 - tw, 34), sub, font=font(SANS, 28), fill=DIM)

def terminal(d, prompt, lines, highlight=(), top=120, size=27, label=None):
    f = font(MONO, size); fb = font(MONOB, size); lh = int(size * 1.32)
    d.rounded_rectangle([48, top, W - 48, top + 40 + lh * (len(lines) + (1 if prompt else 0)) + 20], 12, fill=(8, 10, 14))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse([70 + i * 30, top + 14, 88 + i * 30, top + 32], fill=c)
    if label:
        d.text((180, top + 10), label, font=font(SANS, 24), fill=DIM)
    y = top + 48
    maxc = int((W - 140) / d.textlength("M", font=f))
    if prompt:
        d.text((72, y), "$ " + prompt, font=fb, fill=GREEN); y += lh
    for l in lines:
        if len(l) > maxc: l = l[: maxc - 1] + "…"
        if any(re.search(p, l) for p in highlight):
            d.rectangle([60, y - 3, W - 60, y + lh - 5], fill=HL)
            d.text((72, y), l, font=fb, fill=HLFG)
        else:
            d.text((72, y), l, font=f, fill=FG)
        y += lh

def card(d, title, bullets, sub=None):
    d.text((120, 230), title, font=font(SANSB, 72), fill=ACCENT)
    if sub: d.text((124, 330), sub, font=font(SANS, 38), fill=DIM)
    y = 430 if title else 170
    for b in bullets:
        for j, l in enumerate(textwrap.wrap(b, 70)):
            d.text((150, y), ("•  " if j == 0 else "   ") + l, font=font(SANS, 40), fill=FG); y += 56
        y += 14

# ---------- real material ----------
scan_deny, rc1 = run("npx tsx src/cli/index.ts scan examples/prove-deny")
scan_dead, rc2 = run("npx tsx src/cli/index.ts scan examples/prove-deadlock")
deny = clean(read("docs/qnx-observed/transcripts/deny.serial"))
ctrl = clean(read("docs/qnx-observed/transcripts/deny-control.serial"))
dead = clean(read("docs/qnx-observed/transcripts/deadlock.serial"))
starter = clean(read("docs/qnx-observed/transcripts/starter.serial"))
status = {n: read(f"docs/qnx-observed/transcripts/{n}.status").strip().replace("\n", "  ") for n in ["deny", "deny-control", "deadlock", "starter"]}
report = read("docs/qnx-observed/PREDICTED_VS_OBSERVED.md")
diff, _ = run("git diff eda0508 5f108a2 -- examples/prove-deny/gate_rm.c")
sdp = os.listdir(os.path.expanduser("~/qnx800/.packages/metadata/com.qnx.qnx800"))[0]

def guest(lines):  # drop host qemu_command preamble (too long to show); keep everything else
    return [l for l in lines if "qemu_command=" not in l and "cpu_flag=" not in l and l.strip() != ""]

def rows():
    out = []
    for line in report.split("\n"):
        m = re.match(r"^\| (deny|deadlock|starter) \| (.*) \| (\w[\w-]*) \|$", line)
        if m: out.append(m.groups())
    ev = {}
    for name in ["deny", "deadlock", "starter"]:
        sec = report.split(f"## {name}\n", 1)[1]
        ev[name] = re.search(r"^Evidence:\n\n- (.*)$", sec, re.M).group(1)
    return out, ev

def draw_scene(kind, chunk):
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img)
    if kind == "title":
        d.text((120, 300), "ChannelCheck", font=font(SANSB, 120), fill=ACCENT)
        d.text((126, 450), "Static analysis for QNX SDP 8.0 images,", font=font(SANS, 52), fill=FG)
        d.text((126, 520), "checked against a real QNX 8.0 boot in QEMU", font=font(SANS, 52), fill=FG)
        d.text((126, 620), f"QNX SDP 8.0 ({sdp.split('T')[0]})  ·  qcc gcc_ntox86_64  ·  QEMU x86_64 (TCG)", font=font(MONO, 32), fill=DIM)
    elif kind == "scan-deny":
        header(d, "Real scan: examples/prove-deny", f"exit {rc1}")
        terminal(d, "npx channelcheck scan examples/prove-deny", clean(scan_deny), [r"QNX-SEC-MISSING-ALLOW", r"gate_client\.c:46", r"No allow gate_client_t"], label="ChannelCheck CLI (Node 22)")
    elif kind == "scan-dead":
        header(d, "Real scan: examples/prove-deadlock", f"exit {rc2}")
        terminal(d, "npx channelcheck scan examples/prove-deadlock", clean(scan_dead), [r"QNX-IPC-DEADLOCK", r"right_rm\.c:56", r"left_rm → right_rm"], label="ChannelCheck CLI (Node 22)")
    elif kind == "build":
        header(d, "Built and booted with the real QNX toolchain")
        card(d, "", [
            "qcc -Vgcc_ntox86_64 compiles the resource managers",
            "secpolcompile builds each policy; mkifs builds a multiboot IFS",
            "qemu-system-x86_64 -kernel boots each image; serial is captured",
            "KVM was unavailable on this host, so every boot ran under QEMU TCG",
        ])
        d.text((150, 470), "CHANNELCHECK_ACCEL=tcg bash scripts/qnx-prove.sh", font=font(MONOB, 40), fill=GREEN)
    elif kind == "starter":
        header(d, "QNX guest serial: QNX quickstart image boots", "docs/qnx-observed/transcripts/starter.serial")
        lines = [l for l in guest(starter) if not l.startswith("# channelcheck-host")][-20:]
        terminal(d, None, lines, [r"^QNX channelcheck 8\.0\.0", r"scenario=starter"], label="QEMU serial (TCG)  " + status["starter"], size=25)
    elif kind == "deny":
        header(d, "QNX guest serial: channel connect denied", "docs/qnx-observed/transcripts/deny.serial")
        terminal(d, None, guest(deny), [r"errno=other value=1 call=open", r"accel=tcg"], label="deny  " + status["deny"], size=26)
        terminal(d, None, [l for l in guest(ctrl) if "CHANNELCHECK_MARKER" in l], [r"value=22 call=msgsend"], top=640, size=26,
                 label="control: same image + allow gate_client_t gate_t:channel connect  " + status["deny-control"])
    elif kind == "dead":
        header(d, "QNX guest serial: MsgSend cycle hangs", "docs/qnx-observed/transcripts/deadlock.serial")
        terminal(d, None, guest(dead), [r"event=entered", r"handler name=left_rm", r"accel=tcg"], label="deadlock  " + status["deadlock"], size=27)
    elif kind == "report":
        header(d, "Predicted vs observed", "channelcheck compare  ->  docs/qnx-observed/PREDICTED_VS_OBSERVED.md")
        rs, ev = rows(); y = 130
        f = font(MONO, 25); fb = font(MONOB, 26)
        for name, pred, verdict in rs:
            d.rounded_rectangle([48, y, W - 48, y + 230], 12, fill=PANEL)
            d.text((72, y + 16), name, font=font(SANSB, 36), fill=ACCENT)
            vt = f"verdict: {verdict}"; d.text((W - 72 - d.textlength(vt, font=fb), y + 22), vt, font=fb, fill=HLFG)
            yy = y + 70
            for l in textwrap.wrap("predicted: " + pred, 118)[:2]:
                d.text((72, yy), l, font=f, fill=FG); yy += 34
            for l in textwrap.wrap("evidence: " + ev[name], 118)[:3]:
                d.text((72, yy), l, font=f, fill=GREEN if "criterion met" in l or "errno" in l else FG); yy += 34
            y += 250
    elif kind == "diff":
        header(d, "What the real qcc caught: QNX 8 has no ctp->info.cred", "git diff eda0508 5f108a2")
        terminal(d, "git diff -- examples/prove-deny/gate_rm.c", clean(diff)[:20], [r"^\+.*ConnectClientInfo", r"^-.*info\.cred"], size=26)
    elif kind == "honest":
        header(d, "What this run shows, and what it does not")
        card(d, "", [
            "Ran on real QNX SDP 8.0 guests, under QEMU TCG: KVM was unavailable on this host",
            "So every verdict is 'inconclusive' by design (host status kvm=no)",
            "Deny: errno criterion met. open failed with EPERM (1), the QNX 8 denial code; the control run opens fine",
            "Deadlock: hang observed. 'finished' never printed; the host stopped QEMU at its 60 s wait limit",
            "Next: rerun bash scripts/qnx-prove.sh on a KVM-capable host",
        ])
    elif kind == "end":
        d.text((120, 330), "ChannelCheck", font=font(SANSB, 110), fill=ACCENT)
        d.text((126, 480), "github.com/LevelUpWorldHub/channelcheck", font=font(MONO, 50), fill=FG)
        d.text((126, 560), "Apache-2.0  ·  transcripts in docs/qnx-observed/", font=font(SANS, 40), fill=DIM)
    caption(d, chunk)
    return img

SCENES = [
    ("title", ["This is ChannelCheck, a host tool for QNX SDP 8.0.",
               "It reads what defines a QNX image: the mkifs buildfile, the security policy, and the Neutrino C that sends messages."]),
    ("scan-deny", ["Here is a real scan of the prove-deny example.",
                   "ChannelCheck warns that gate_client has no allow rule to connect to the gate channel, at gate_client.c line 46.",
                   "It also flags rules we added to boot this image, such as a slog2 attach wildcard and an unused devc type."]),
    ("scan-dead", ["The prove-deadlock example has two resource managers that MsgSend to each other.",
                   "ChannelCheck reports a critical synchronous MsgSend deadlock: left_rm to right_rm, and back to left_rm."]),
    ("build", ["Then we built both images with the real QNX 8.0 toolchain, and booted them in QEMU.",
               "KVM was unavailable on our host, so every boot ran under QEMU TCG emulation."]),
    ("starter", ["The QNX quickstart image boots and prints its uname: QNX 8.0.0 on x86_64."]),
    ("deny", ["In the deny image, the client's open of slash dev slash gate fails with errno 1. That is EPERM, the QNX 8 denial code.",
              "As a control, we added only the missing allow rule. The open then succeeded, so the missing rule is the cause."]),
    ("dead", ["In the deadlock image, the trigger enters its send and left_rm's handler runs. Then nothing. The finished marker never prints.",
              "The host stopped QEMU at its 60 second wait limit. That is a timeout, not a measured block time."]),
    ("report", ["ChannelCheck compares its predictions with these transcripts.",
                "Every row is inconclusive by design, because the host recorded kvm equals no. The deny row's errno criterion is met, with EPERM."]),
    ("diff", ["The real toolchain caught us too. QNX 8 has no cred field in the message info, so qcc rejected our resource managers.",
              "They now call ConnectClientInfo, and ChannelCheck's autofix emits the same QNX 8 form."]),
    ("honest", ["To be clear about what this shows: real QNX guests, emulated without KVM, so the verdicts stay inconclusive.",
                "Next, we rerun the same script on a KVM-capable host."]),
    ("end", ["ChannelCheck is open source under Apache 2.0, on GitHub at LevelUpWorldHub slash channelcheck."]),
]

# Captions show what is said, except spoken spellings.
def shown(text):
    return text.replace("slash dev slash gate", "/dev/gate").replace("kvm equals no", "kvm=no").replace("LevelUpWorldHub slash channelcheck", "LevelUpWorldHub/channelcheck")

segments = []; n = 0
for kind, chunks in SCENES:
    for chunk in chunks:
        n += 1
        mp3 = f"{WORK}/seg{n:02d}.mp3"
        if not os.path.exists(mp3) or open(mp3 + ".txt").read() != chunk if os.path.exists(mp3 + ".txt") else True:
            subprocess.run([TTS, "--voice", VOICE, "--rate", "+4%", "--text", chunk, "--write-media", mp3], check=True)
            open(mp3 + ".txt", "w").write(chunk)
        dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]).strip())
        png = f"{WORK}/seg{n:02d}.png"
        draw_scene(kind, shown(chunk)).save(png)
        segments.append({"n": n, "scene": kind, "text": shown(chunk), "png": png, "mp3": mp3, "dur": dur + 0.6})

# Each segment: still image + its narration + 0.6 s pause, then concat.
parts = []
for s in segments:
    mp4 = f"{WORK}/seg{s['n']:02d}.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-framerate", "30", "-i", s["png"], "-i", s["mp3"],
                    "-filter_complex", f"[1:a]apad=pad_dur=0.6,aresample=48000[a]", "-map", "0:v", "-map", "[a]",
                    "-t", f"{s['dur']:.3f}", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "18",
                    "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", mp4], check=True)
    parts.append(mp4)
with open(f"{WORK}/concat.txt", "w") as fh:
    for p in parts: fh.write(f"file '{p}'\n")
final = f"{OUT}/channelcheck-qnx-demo.mp4"
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", f"{WORK}/concat.txt", "-c", "copy", "-movflags", "+faststart", final], check=True)
json.dump(segments, open(f"{WORK}/segments.json", "w"), indent=1)
t = 0
for s in segments:
    print(f"{t:7.2f}s  {s['scene']:10s} {s['text'][:70]}"); t += s["dur"]
print("total", round(t, 2))
