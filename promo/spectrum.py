"""从音乐生成宣传片用的模拟频谱（格式与 Wallpaper Engine 音频监听一致：每秒 30 帧，每帧 64 个频段）。
用法：python spectrum.py <音乐mp3> <起始秒> <时长秒> <输出json>
"""
import sys, json, numpy as np, librosa
src, off, dur, out = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
y, sr = librosa.load(src, sr=44100, offset=off, duration=dur, mono=True)
M = librosa.feature.melspectrogram(y=y, sr=sr, n_fft=4096, hop_length=sr // 30, n_mels=64, fmin=30, fmax=16000, power=1.0)
v = (np.clip((librosa.amplitude_to_db(M, ref=np.max) + 60) / 60, 0, 1) ** 1.6 * 0.9).T
json.dump([[round(float(x), 4) for x in f] for f in v], open(out, "w"))
print(len(v), "frames ->", out)
