"""宣传片音效轨：根据渲染时记录的每帧干扰强度/事件，用代码合成音效，再和《二重身》片段混音。
用法：python sfx.py <parts目录> <音乐mp3> <输出wav>
"""
import json, sys, glob, numpy as np
from scipy.signal import butter, sosfilt

SR = 48000
TOTAL = 141.0
MUSIC_START = 144.0
rng = np.random.default_rng(2026)
N = int(TOTAL * SR)
L = np.zeros(N); Rr = np.zeros(N)

def add(sig, t0, gain=1.0, pan=0.0):
    i0 = int(t0 * SR)
    if i0 >= N: return
    sig = sig[: N - i0] * gain
    L[i0:i0 + len(sig)] += sig * (1 - max(0, pan)); Rr[i0:i0 + len(sig)] += sig * (1 + min(0, pan))

def envelope(n, a=0.004, d=None):
    t = np.arange(n) / SR; d = d or n / SR
    e = np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / (d / 4.6))
    return e

def sweep(f0, f1, dur, kind="sine"):
    n = int(dur * SR); t = np.arange(n) / SR
    f = f0 * (f1 / f0) ** (t / dur); ph = 2 * np.pi * np.cumsum(f) / SR
    if kind == "sine": w = np.sin(ph)
    elif kind == "square": w = np.sign(np.sin(ph))
    elif kind == "saw": w = 2 * ((ph / (2 * np.pi)) % 1) - 1
    else: w = 2 * np.abs(2 * ((ph / (2 * np.pi)) % 1) - 1) - 1
    return w * envelope(n, d=dur)

def noise(dur, lo=None, hi=None):
    n = int(dur * SR); x = rng.standard_normal(n)
    if lo and hi: x = sosfilt(butter(2, [lo, hi], "bandpass", fs=SR, output="sos"), x)
    elif hi: x = sosfilt(butter(2, hi, "lowpass", fs=SR, output="sos"), x)
    elif lo: x = sosfilt(butter(2, lo, "highpass", fs=SR, output="sos"), x)
    return x / (np.abs(x).max() + 1e-9) * envelope(n, d=dur)

# ---------- 每帧记录 ----------
rows = []
for f in sorted(glob.glob(sys.argv[1] + "/p*.json")):
    rows += json.load(open(f))
rows.sort(key=lambda r: r[0])

# 干扰底噪：每 1/30 秒一段，带通频率随机跳，强度 = g^1.4
chunk = SR // 30
g_at = np.zeros(int(TOTAL * 30) + 2)
for tau, g, *_ in rows: g_at[int(tau * 30)] = max(g_at[int(tau * 30)], g)
base_noise = rng.standard_normal(N)
bands = [(300, 900), (800, 2500), (2000, 6000), (4000, 12000)]
filt = [sosfilt(butter(2, b, "bandpass", fs=SR, output="sos"), base_noise) for b in bands]
filt = [x / np.abs(x).max() for x in filt]
bed = np.zeros(N)
for k in range(len(g_at)):
    g = g_at[k]
    if g < 0.02: continue
    i0, i1 = k * chunk, min(N, (k + 1) * chunk)
    if i0 >= N: break
    b = filt[rng.integers(0, 4)]
    amp = (g ** 1.4) * 0.55
    seg = b[i0:i1] * amp
    if g > 0.25 and rng.random() < g: # 数据损坏的方波嗡声
        f = 60 + rng.random() * (1800 if g > 0.6 else 600); t = np.arange(i1 - i0) / SR
        seg = seg + np.sign(np.sin(2 * np.pi * f * t)) * g * 0.08
    bed[i0:i1] += seg
bed = sosfilt(butter(1, 14000, "lowpass", fs=SR, output="sos"), bed)
L += bed; Rr += bed

# ---------- 事件 ----------
prev_phase, prev_rep, prev_word, flipped = "calm", 0, "", False
for tau, g, phase, word, swap, rep in rows:
    if phase == "attempt" and prev_phase != "attempt" and g > 0.05:
        add(sweep(1400, 180, 0.14, "saw"), tau, 0.16, pan=rng.uniform(-0.4, 0.4)); add(noise(0.12, lo=3000), tau, 0.22)
    if rep and not prev_rep: add(sweep(300, 900, 1.0, "sine") * 0.6, tau, 0.08)
    if word and word != prev_word:
        add(noise(0.5, hi=1500), tau, 0.35)
        if word == "ERROR":
            add(sweep(220, 210, 0.6, "square"), tau, 0.06); add(sweep(233, 230, 0.6, "square"), tau, 0.06); add(sweep(110, 55, 0.8, "saw"), tau, 0.14)
        else:
            for i, f in enumerate([523, 659, 784, 1046]): add(sweep(f, f, 0.45, "tri"), tau + 0.08 * i, 0.09)
    if swap and not flipped:
        add(sweep(90, 32, 0.7, "sine"), tau, 0.75); add(noise(0.3, lo=5000), tau, 0.35); flipped = True
    if phase != "takeover": flipped = False
    prev_phase, prev_rep, prev_word = phase, rep, word

# 开场：打字声 + 雪花爆裂 + 撕开
lines = ["SIGNAL // CH-04", "PERSONA LINK ........ CONNECTING", "EGO.CORE  ONLINE"]
t = 0.5
for Ln in lines:
    for ch in Ln:
        if ch != " ": add(noise(0.012, lo=2500), t, 0.12, pan=rng.uniform(-0.2, 0.2))
        t += 0.035
    t += 0.35
for k in range(40):
    tt = 3.0 + rng.random() * 1.5
    if rng.random() < 0.3 + 0.6 * (tt - 3) / 1.5: add(noise(0.05, lo=500, hi=9000), tt, 0.15 + 0.2 * (tt - 3) / 1.5)
add(noise(0.6, hi=4000), 4.5, 0.4); add(sweep(120, 40, 0.5, "sine"), 4.5, 0.4)

# 死机：断电下坠 → 黑暗中两个核心交替的心跳 → 雪花回涌 → 重击
add(sweep(500, 30, 0.9, "saw"), 105.0, 0.18); add(noise(0.25, hi=2000), 105.0, 0.3)
for k in range(int((112 - 105) * 2)):
    tt = 105.0 + k * 0.5
    if k % 2: add(sweep(880, 860, 0.25, "sine"), tt, 0.07)      # 表（淡紫）：清亮
    else: add(sweep(160, 150, 0.3, "square"), tt, 0.035)        # 里（红）：低沉
st = sosfilt(butter(2, [800, 10000], "bandpass", fs=SR, output="sos"), rng.standard_normal(int(2.5 * SR)))
st = st / np.abs(st).max() * np.linspace(0, 1, len(st)) ** 2
add(st, 111.0, 0.3)
add(noise(0.9, hi=6000), 113.5, 0.6); add(sweep(80, 28, 0.9, "sine"), 113.5, 0.9)

sfx = np.stack([L, Rr], 1)
sfx = np.tanh(sfx * 1.2) / 1.2  # 软限幅

# ---------- 音乐 ----------
import subprocess
raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", str(MUSIC_START), "-t", str(TOTAL), "-i", sys.argv[2], "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True).stdout
mus = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)
mus = np.pad(mus, ((0, max(0, N - len(mus))), (0, 0)))[:N]
tt = np.arange(N) / SR
mfade = np.clip(tt / 0.4, 0, 1) * np.clip((TOTAL - tt) / 3.0, 0, 1)
out = mus * 0.85 * mfade[:, None] + sfx * 0.9 * np.clip((TOTAL - tt) / 3.0, 0, 1)[:, None]
peak = np.abs(out).max(); out = out / max(1.0, peak / 0.97)
pcm = (out * 32767).astype(np.int16)
import wave
with wave.open(sys.argv[3], "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print("written", sys.argv[3], "peak", round(peak, 3), "rows", len(rows))
