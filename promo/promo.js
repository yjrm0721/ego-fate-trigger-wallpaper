/* 宣传片渲染脚本（Node + @napi-rs/canvas + ffmpeg）
 * 用法：node promo.js <起始秒> <结束秒> <输出.mp4>     （分段渲染，最后拼接）
 * 音乐：二重身 2:24 起（τ = 视频时间，音乐时间 = 144 + τ）。约 120 BPM，拍点落在 τ 的整数和 .5 上。
 */
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const EgoWallpaper = require(path.join(ROOT, "src/wallpaper.js"));

const OW = 1920, OH = 1080, FPS = 60, TOTAL = 141;
const T0 = 6;                     // 壁纸内部时间偏移（让标题对焦扫描落在 τ≈21）
const MUSIC_START = 144;          // 2:24

/* ---------------- 字体与工具 ---------------- */
const F_DISP = '"Bahnschrift","DIN Alternate","Oswald","DejaVu Sans Condensed",sans-serif';
const F_MONO = '"Consolas","JetBrains Mono","DejaVu Sans Mono",monospace';
const F_CJK = '"Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const ease = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const eo = (x) => 1 - Math.pow(1 - clamp(x), 3);
const lerp = (a, b, k) => a + (b - a) * k;

/* ---------------- 导演脚本：每个时刻的表里状态 ---------------- */
// 入侵尝试 [开始τ, 时长, 强度]；ruler = 当时的统治方
const ATT_A = [[31.0, 0.35, 0.35], [33.0, 0.5, 0.5], [35.0, 0.6, 0.62], [36.5, 0.7, 0.75], [38.0, 0.9, 0.85]];                 // 里攻表
const ATT_B = [[66.0, 0.4, 0.4], [69.5, 0.55, 0.55], [72.5, 0.6, 0.6], [78.0, 0.4, 0.45], [83.0, 0.5, 0.5],
  [96.5, 0.5, 0.6], [98.5, 0.55, 0.7], [100.0, 0.6, 0.75], [101.5, 0.6, 0.8], [102.5, 0.6, 0.85], [103.5, 0.6, 0.9], [104.2, 0.75, 0.95]]; // 表攻里
const FLIP1 = 40.5, FLIP2 = 121.5;   // 两次夺舍的"翻面"时刻 = 音乐重拍
const BLACK0 = 105.0, BLACK1 = 112.0, HIT = 113.5;

function base(ruler) { return { g: 0, altP: 0, altMix: 0, crt: -1, repairY: -1, residual: 0, ruler, attacker: ruler === "A" ? "B" : "A", seed: 3, phase: "calm", word: null }; }
function attemptState(st, list, tau) {
  for (const [s, d, S] of list) {
    if (tau >= s && tau < s + d) {
      const u = (tau - s) / d, env = u < 0.1 ? u / 0.1 : u > 0.8 ? (1 - u) / 0.2 : 1;
      const fl = hash(Math.floor(tau * 24) + s) > 0.32 ? 1 : 0.25;
      Object.assign(st, { g: S * env * fl, altP: 0.2 + 0.55 * S, altMix: Math.floor(tau * 11), seed: s * 7, phase: "attempt" });
      return st;
    }
    const rt = tau - (s + d);
    if (rt >= 0 && rt < 1.1) { st.repairY = (rt / 1.1) * 1440; st.residual = S * 0.35 * (1 - rt / 1.1); st.seed = s * 7; }
  }
  return st;
}
function takeoverState(tau, flipT, from) {
  const to = from === "A" ? "B" : "A", tt = tau - (flipT - 0.68);
  if (tt < 0 || tt >= 1.6) return null;
  const ruler = tt >= 0.68 ? to : from, st = base(ruler);
  st.phase = "takeover"; st.seed = flipT * 3;
  st.word = { text: to === "B" ? "ERROR" : "RESTORED", side: to, a: 0 };
  if (tt < 0.6) { const u = tt / 0.6; st.g = 0.7 + 0.3 * u; st.altP = 0.5 + 0.3 * u; st.altMix = Math.floor(tau * 16); st.word.a = tt < 0.1 ? 0 : (hash(Math.floor(tau * 30)) > 0.25 ? 1 : 0); }
  else if (tt < 0.76) { st.g = 1; st.altP = 0.6; st.altMix = Math.floor(tau * 30); st.swap = hash(Math.floor(tau * 30) + flipT) > 0.5; st.word.a = 1; }
  else { const k = 1 - (tt - 0.76) / 0.84; st.g = 0.85 * k * k; st.altP = 0.4 * k; st.altMix = Math.floor(tau * 12); st.word.a = tt < 1.15 ? (hash(Math.floor(tau * 24)) > 0.15 ? 1 : 0) : (hash(Math.floor(tau * 24)) > 0.6 + (tt - 1.15) ? 0.8 : 0); }
  return st;
}
function director(tau) {
  let st = takeoverState(tau, FLIP1, "A") || takeoverState(tau, FLIP2, "B");
  if (st) return st;
  if (tau < FLIP1) return attemptState(base("A"), ATT_A, tau);
  if (tau < HIT) return attemptState(base("B"), ATT_B, tau);
  if (tau < FLIP2 - 0.68) { // 重击之后：里极不稳定，表的碎片不断撕进来
    st = base("B"); const u = tau - HIT;
    if (u < 0.45) Object.assign(st, { g: 1, altP: 0.7, altMix: Math.floor(tau * 30), swap: hash(Math.floor(tau * 30)) > 0.5, seed: 91, phase: "attempt" });
    else { const fl = hash(Math.floor(tau * 14)) > 0.45 ? 1 : 0.2; Object.assign(st, { g: (0.28 + 0.3 * (u / 7)) * fl, altP: 0.5, altMix: Math.floor(tau * 9), seed: 92 + Math.floor(tau), phase: "attempt" }); }
    return st;
  }
  return base("A");
}

/* ---------------- 摄像机：分镜（硬切 + 镜头内缓动） ---------------- */
// [开始τ, 起始{x,y,z}, 结束{x,y,z}]
const W = 2560, H = 1440, C0 = { x: W / 2, y: H / 2, z: 1 };
const SHOTS = [
  [0, C0, C0],
  [5, C0, { x: 1400, y: 700, z: 1.12 }],                        // 表·全景缓推
  [11, { x: 1500, y: 520, z: 2.3 }, { x: 1470, y: 560, z: 2.45 }],  // 核心与纹路
  [16, { x: 1760, y: 830, z: 1.9 }, { x: 1640, y: 820, z: 1.95 }],  // 发尾、碎片
  [20.5, { x: 640, y: 390, z: 2.0 }, { x: 660, y: 390, z: 2.05 }],  // 标题对焦
  [25, { x: 1450, y: 260, z: 1.7 }, { x: 2140, y: 520, z: 1.7 }],   // 电视墙横移
  [28, { x: 660, y: 960, z: 1.9 }, { x: 700, y: 900, z: 2.0 }],     // 日历时钟
  [31, C0, { x: W / 2, y: H / 2, z: 1.04 }],                     // 入侵（全景）
  [41.5, { x: W / 2, y: H / 2, z: 1.0 }, { x: 1350, y: 700, z: 1.08 }], // 里·全景
  [45, { x: 1110, y: 385, z: 2.2 }, { x: 1110, y: 390, z: 2.3 }],   // 问号
  [49, { x: 1500, y: 520, z: 2.3 }, { x: 1500, y: 480, z: 2.4 }],   // 红色核心
  [53, { x: 640, y: 1060, z: 2.1 }, { x: 680, y: 1040, z: 2.2 }],   // 被划掉的日期
  [57, { x: 2160, y: 520, z: 2.2 }, { x: 2140, y: 520, z: 2.35 }],  // 屏幕里的另一个自己
  [61, { x: 480, y: 980, z: 2.2 }, { x: 480, y: 470, z: 2.2 }],   // 左侧频谱：沿着显示器向上摇
  [65, C0, { x: 1300, y: 720, z: 1.05 }],                        // 反攻
  [75, { x: 1300, y: 720, z: 1.05 }, { x: 1400, y: 700, z: 1.12 }], // 信息卡背景
  [96, C0, { x: W / 2, y: H / 2, z: 1.05 }],                     // 逼近
  [113.5, C0, C0],
  [121.5, { x: 1350, y: 700, z: 1.15 }, C0],                     // RESTORED 拉回
  [133, C0, { x: W / 2, y: H / 2, z: 1.03 }],                    // 片尾
];
function camera(tau) {
  let i = 0; while (i + 1 < SHOTS.length && SHOTS[i + 1][0] <= tau) i++;
  const [s, a, b] = SHOTS[i], e = (SHOTS[i + 1] ? SHOTS[i + 1][0] : TOTAL), k = ease((tau - s) / (e - s));
  let x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k), z = lerp(a.z, b.z, k);
  // 摄像机限制在画面内
  const hw = W / 2 / z, hh = H / 2 / z; x = clamp(x, hw, W - hw); y = clamp(y, hh, H - hh);
  return { x, y, z };
}

/* ---------------- 字幕 ---------------- */
// [开始τ, 结束τ, 中文, 英文]
const CAPS = [
  [5.5, 10.6, "表 · EGO", "A CONSTRUCTIVIST LIVE WALLPAPER  ·  2K 60FPS  ·  PURE CANVAS 2D"],
  [11.3, 15.8, "核心与纹路 · 错相呼吸发光", "CORE & ARC LINKS  ·  PHASE-SHIFTED GLOW"],
  [16.3, 20.3, "发尾轻摆 · 碎片漂浮", "HAIR SWAY  ·  DRIFTING SHARDS"],
  [20.8, 24.8, "标题 · 机械之眼对焦", "TITLE LENS  ·  FOCUS SCAN"],
  [25.3, 27.8, "轴测电视墙 · 远中近纵深", "AXONOMETRIC CRT STACK"],
  [28.3, 30.8, "真实日期与时钟", "LIVE CALENDAR & CLOCK"],
  [31.2, 34.8, "另一个人格正在尝试入侵", "INTRUSION ATTEMPT DETECTED"],
  [35.2, 39.5, "随机频率与强度 · 一次比一次猛", "RANDOM INTERVALS  ·  ESCALATING FORCE"],
  [42.0, 44.8, "里 · EGO?", "REVERSE PERSONA  ·  IDENTITY UNKNOWN"],
  [45.3, 48.8, "问号永远在花屏", "THE QUESTION MARK NEVER RESOLVES"],
  [49.3, 52.8, "核心转为红光", "CORE OVERRIDE"],
  [53.3, 56.8, "今天被划掉", "TODAY, ERASED"],
  [57.3, 60.8, "屏幕里的另一个自己", "THE OTHER SELF, ON SCREEN"],
  [61.3, 64.8, "跟随音乐律动 · 实时频谱", "AUDIO-REACTIVE  ·  LIVE SPECTRUM", "R"],
  [66.3, 69.8, "被赶下台的一方会反攻", "THE EXILED PERSONA FIGHTS BACK"],
  [70.3, 74.6, "统治方修复被破坏的数据", "THE RULER RESTORES INTEGRITY"],
  [97.0, 104.0, "表正在逼近", "FRONT PERSONA CLOSING IN"],
  [123.0, 126.8, "EGO // RESTORED", "PRIMARY PERSONA RESTORED"],
  [127.3, 132.6, "Wallpaper Engine 网页壁纸", "WEB WALLPAPER  ·  REAL-TIME  ·  NO VIDEO LOOP"],
];
function corrupt(text, k, seed) {
  if (k <= 0) return text; const G = "#%&@$?!/|<>=+*0123456789ABCDEF▓▒░"; let o = "", i = 0;
  for (const ch of text) { i++; o += ch !== " " && hash(seed + i * 7.7) < k ? G[Math.floor(hash(i + seed) * G.length)] : ch; } return o;
}
function tracked(c, text, x, y, track) { for (const ch of text) { c.fillText(ch, x, y); x += c.measureText(ch).width + track; } return x; }
function drawCaption(c, tau, side, pal) {
  const cap = CAPS.find(([s, e]) => tau >= s && tau < e); if (!cap) return;
  const [s, e, cn, en] = cap, u = tau - s, out = e - tau;
  const inK = eo(u / 0.35), outK = out < 0.25 ? out / 0.25 : 1;
  const glitchK = u < 0.3 ? 1 - u / 0.3 : out < 0.2 ? 1 - out / 0.2 : 0;
  const x = cap[4] === "R" ? 900 : 96, y = 930, f = Math.floor(tau * 30); // "R"：放到右侧，避免挡住画面主体
  c.save(); c.globalAlpha = outK;
  // 半透明底条 + 竖向亮条
  const wBar = 980 * inK;
  const grd = c.createLinearGradient(x - 40, 0, x + wBar, 0); grd.addColorStop(0, "rgba(0,0,0,0.6)"); grd.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = grd; c.fillRect(x - 40, y - 78, wBar + 40, 130);
  c.fillStyle = pal.acc; c.fillRect(x - 20, y - 66, 7, 104 * inK);
  const jx = glitchK > 0 ? (hash(f) - 0.5) * 40 * glitchK : 0;
  c.textBaseline = "alphabetic";
  c.font = `700 56px ${F_CJK}`;
  if (glitchK > 0) { c.fillStyle = "rgba(255,60,70,0.6)"; c.fillText(cn, x + jx - 5, y); c.fillStyle = "rgba(60,255,220,0.6)"; c.fillText(cn, x + jx + 5, y); }
  c.fillStyle = pal.text; c.fillText(cn, x + jx, y);
  c.font = `700 19px ${F_MONO}`; c.fillStyle = pal.acc;
  tracked(c, corrupt(en, glitchK * 0.6, f), x + 2, y + 36, 3);
  // 右上角小编号
  const idx = CAPS.indexOf(cap) + 1;
  c.font = `700 15px ${F_MONO}`; c.fillStyle = pal.textDim;
  tracked(c, `${String(idx).padStart(2, "0")} / ${CAPS.length}`, x + 2, y - 86, 3);
  c.restore();
}

/* ---------------- 开场 / 死机 / 信息卡 / 片尾 ---------------- */
function drawColdOpen(c, tau, pal) {
  // τ 0~4.5 全黑 + 打字 + 雪花闪
  c.fillStyle = "#000"; c.fillRect(0, 0, OW, OH);
  const lines = ["SIGNAL // CH-04", "PERSONA LINK ........ CONNECTING", "EGO.CORE  ONLINE"];
  c.font = `700 30px ${F_MONO}`; c.textBaseline = "alphabetic";
  let tt = tau - 0.5;
  lines.forEach((L, i) => {
    const n = Math.floor(clamp(tt / 0.035, 0, L.length)); tt -= L.length * 0.035 + 0.35;
    if (n <= 0) return;
    c.fillStyle = i === 2 ? pal.acc : pal.text;
    tracked(c, L.slice(0, n), 120, 470 + i * 52, 4);
    if (n < L.length && Math.floor(tau * 8) % 2) c.fillRect(120 + n * 22, 448 + i * 52, 16, 28);
  });
  if (tau > 3.0) { // 雪花越来越频繁
    const k = (tau - 3.0) / 1.5;
    if (hash(Math.floor(tau * 24)) < 0.25 + 0.6 * k) { c.globalAlpha = 0.25 + 0.5 * k; c.fillStyle = noisePattern(c); c.fillRect(0, 0, OW, OH); c.globalAlpha = 1; }
  }
}
let _np = null;
function noisePattern(c) {
  if (!_np) { _np = createCanvas(256, 256); const x = _np.getContext("2d"), d = x.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); }
  const p = c.createPattern(_np, "repeat"); return p;
}
function fourStar(c, x, y, R, r, color) {
  c.fillStyle = color; c.beginPath();
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, rr = i % 2 ? r : (i % 4 === 0 ? R : R * 0.72); const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; i ? c.lineTo(px, py) : c.moveTo(px, py); }
  c.closePath(); c.fill();
}
function drawBlackout(c, tau, PAL) {
  c.fillStyle = "#020202"; c.fillRect(0, 0, OW, OH);
  const u = tau - BLACK0;
  // 中心的四芒星：随拍点在红/淡紫之间交替，像两个核心在黑暗里争夺
  const beat = Math.floor(u * 2), side = beat % 2 ? "A" : "B", ph = (u * 2) % 1, pulse = Math.pow(1 - ph, 3);
  const col = side === "A" ? "#b9a8ff" : "#ff3a36";
  c.globalAlpha = 0.25 + 0.6 * pulse;
  fourStar(c, OW / 2, OH / 2 - 30, 70 + 30 * pulse, 14, col);
  c.globalAlpha = 0.12 * pulse; fourStar(c, OW / 2, OH / 2 - 30, 180, 30, col); c.globalAlpha = 1;
  c.font = `700 22px ${F_MONO}`; c.textBaseline = "alphabetic"; c.fillStyle = hash(Math.floor(tau * 6)) > 0.15 ? "#cfcfcf" : "#444";
  const t1 = u < 4 ? "NO SIGNAL" : "SYNC LOST  //  0x00EG0?";
  c.textAlign = "center"; c.fillText(t1, OW / 2, OH / 2 + 110); c.textAlign = "left";
  if (tau > BLACK1 - 1) { const k = (tau - (BLACK1 - 1)); c.globalAlpha = clamp(k * 0.5); c.fillStyle = noisePattern(c); c.fillRect(0, 0, OW, OH); c.globalAlpha = 1; }
  // 扫描线
  c.fillStyle = "rgba(0,0,0,0.35)"; for (let y = 0; y < OH; y += 4) c.fillRect(0, y, OW, 1);
}
function panel(c, x, y, w, h, pal, k) {
  c.fillStyle = `rgba(0,0,0,${0.78 * k})`; c.fillRect(x, y, w * eo(k), h);
  c.fillStyle = pal.acc; c.fillRect(x, y, w * eo(k), 6); c.fillRect(x, y, 6, h);
}
function drawDayNight(c, tau, PAL) {
  const s = 75.2, e = 85.8, k = clamp((tau - s) / 0.4) * clamp((e - tau) / 0.3); if (k <= 0) return;
  c.save(); c.globalAlpha = 1;
  c.fillStyle = `rgba(0,0,0,${0.45 * k})`; c.fillRect(0, 0, OW, OH);
  const x = 260, y = 230, w = 1400, h = 600; panel(c, x, y, w, h, PAL.A, k);
  c.globalAlpha = k;
  c.font = `700 22px ${F_MONO}`; c.fillStyle = PAL.A.textDim; c.textBaseline = "alphabetic";
  tracked(c, "DOMINANCE CYCLE  //  昼夜优势", x + 50, y + 70, 4);
  // 24 小时刻度条
  const bx = x + 50, bw = w - 100, by = y + 120;
  for (let hr = 0; hr < 24; hr++) {
    const day = hr >= 6 && hr < 18; c.fillStyle = day ? PAL.A.acc : PAL.B.acc;
    c.globalAlpha = k * (0.35 + 0.65 * clamp((tau - s - 0.4 - hr * 0.04) / 0.2));
    c.fillRect(bx + (bw / 24) * hr + 2, by, bw / 24 - 4, 26);
  }
  c.globalAlpha = k; c.font = `600 16px ${F_MONO}`; c.fillStyle = PAL.A.textDim;
  ["00", "06", "12", "18", "24"].forEach((l, i) => c.fillText(l, bx + bw * i / 4 - 8, by + 52));
  // 两栏
  const col = (cx, side, title, sub, rows) => {
    const P = PAL[side];
    c.fillStyle = P.acc; c.fillRect(cx, y + 210, 8, 300);
    c.font = `700 64px ${F_DISP}`; c.fillStyle = P.text; c.fillText(title, cx + 34, y + 280);
    c.font = `700 34px ${F_CJK}`; c.fillStyle = P.acc; c.fillText(sub, cx + 34, y + 335);
    c.font = `600 22px ${F_CJK}`; c.fillStyle = P.text;
    rows.forEach((r, i) => c.fillText(r, cx + 34, y + 395 + i * 40));
  };
  col(x + 60, "A", "DAY 06–18", "白天 · 表 EGO 占优", ["里需要 4~7 次入侵才能夺舍", "每次间隔 25~70 秒", "表夺回只需 2~4 次"]);
  col(x + 740, "B", "NIGHT 18–06", "夜晚 · 里 EGO? 占优", ["表需要 4~7 次反攻才能夺回", "里统治更久", "时间段可在设置里调整"]);
  c.restore();
}
function drawSettings(c, tau, PAL) {
  const s = 86.2, e = 95.8, k = clamp((tau - s) / 0.4) * clamp((e - tau) / 0.3); if (k <= 0) return;
  const P = PAL.B; // 此时里统治
  c.save();
  c.fillStyle = `rgba(0,0,0,${0.45 * k})`; c.fillRect(0, 0, OW, OH);
  const x = 560, y = 170, w = 800, h = 700; panel(c, x, y, w, h, P, k);
  c.globalAlpha = k; c.textBaseline = "alphabetic";
  c.font = `700 22px ${F_MONO}`; c.fillStyle = P.textDim; tracked(c, "WALLPAPER ENGINE  //  设置面板", x + 50, y + 70, 4);
  const rows = [["夺舍干扰音效", "bool", 1], ["音效音量", "slider", 0.5], ["跟随音乐律动", "bool", 1], ["强拍时可能触发入侵", "bool", 1],
    ["入侵频率", "slider", 0.35], ["白天开始", "slider", 0.26], ["夜晚开始", "slider", 0.75]];
  rows.forEach(([label, type, v], i) => {
    const ry = y + 140 + i * 76, show = clamp((tau - s - 0.5 - i * 0.25) / 0.25); if (show <= 0) return;
    c.globalAlpha = k * show;
    c.font = `600 30px ${F_CJK}`; c.fillStyle = P.text; c.fillText(label, x + 60, ry + 10);
    const cx = x + 520;
    if (type === "bool") {
      c.fillStyle = "rgba(255,255,255,0.12)"; c.fillRect(cx, ry - 18, 90, 36);
      c.fillStyle = P.acc; c.fillRect(cx + (v ? 54 : 4), ry - 14, 32, 28);
      c.font = `700 16px ${F_MONO}`; c.fillStyle = P.acc; c.fillText(v ? "ON" : "OFF", cx + 110, ry + 6);
    } else {
      const vv = v + 0.08 * Math.sin(tau * 1.3 + i); // 滑块轻微游动
      c.fillStyle = "rgba(255,255,255,0.15)"; c.fillRect(cx, ry - 3, 200, 6);
      c.fillStyle = P.acc; c.fillRect(cx, ry - 3, 200 * vv, 6); c.fillRect(cx + 200 * vv - 6, ry - 14, 12, 28);
    }
  });
  c.restore();
}
function drawEndCard(c, tau, PAL, logo) {
  const s = 133.2, k = clamp((tau - s) / 0.8); if (k <= 0) return;
  const P = PAL.A;
  c.save();
  c.fillStyle = `rgba(0,0,0,${0.62 * k})`; c.fillRect(0, 0, OW, OH);
  c.globalAlpha = k; c.textBaseline = "alphabetic";
  const lw = 300, lh = lw * logo.height / logo.width;
  c.drawImage(logo, OW / 2 - lw / 2, 250, lw, lh);
  c.font = `700 92px ${F_DISP}`; c.fillStyle = P.text; c.textAlign = "center";
  c.fillText("F A T E   T R I G G E R", OW / 2, 470);
  c.font = `700 40px ${F_CJK}`; c.fillStyle = P.acc; c.fillText("EGO — 表里切换动态壁纸", OW / 2, 545);
  c.fillStyle = P.acc; c.fillRect(OW / 2 - 300, 585, 600 * eo(k), 4);
  c.font = `500 24px ${F_CJK}`; c.fillStyle = P.text;
  const cr = ["角色与游戏：《命运扳机》（同人作品，非官方）", "音乐：Wesaturn《二重身》· Apex Legends 第 18 赛季活动音乐包",
    "灵感来源：高锰酸猫 PROJECT ARGON", "Wallpaper Engine 网页壁纸 · 纯 Canvas 2D 实时渲染"];
  cr.forEach((l, i) => { c.globalAlpha = k * clamp((tau - s - 0.6 - i * 0.3) / 0.4); c.fillText(l, OW / 2, 660 + i * 46); });
  c.textAlign = "left"; c.restore();
}

/* ---------------- 主程序 ---------------- */
(async () => {
  const [a0, a1, outFile] = process.argv.slice(2);
  const tStart = +a0, tEnd = +a1;
  const A = (p) => loadImage(path.join(ROOT, p));
  const assets = { charA: await A("素材/人物_表.png"), charB: await A("素材/人物_里.png"), glowA: await A("素材/发光层_表.png"), glowB: await A("素材/发光层_里.png"), logo: await A("原图/logo.png") };
  const cv = createCanvas(OW, OH), c = cv.getContext("2d");
  const baseDate = new Date(2026, 11, 6, 14, 24, 0).getTime();
  let tauNow = 0;
  const wp = EgoWallpaper(cv, assets, { createCanvas: (w, h) => createCanvas(w, h), now: () => new Date(baseDate + tauNow * 1000), initialSide: "A", config: { glitchScale: 1 } });
  const PAL = wp.PAL;
  // 音乐频谱（由 spectrum.py 生成），按帧喂给壁纸，让频谱显示器和律动效果跟着《二重身》动
  const SPECF = path.join(__dirname, "promo_spec30.json");
  const SPEC = fs.existsSync(SPECF) ? JSON.parse(fs.readFileSync(SPECF, "utf8")) : null;
  let lastFi = -1;
  const feed = (tau) => {
    if (!SPEC) return;
    const fi = Math.min(SPEC.length - 1, Math.floor(tau * 30));
    if (fi !== lastFi) { lastFi = fi; const f = SPEC[fi]; wp.feedAudio(f.concat(f), tau); }
    wp.audioTick(1 / FPS);
  };
  const logoT = (() => { const t = createCanvas(assets.logo.width, assets.logo.height), x = t.getContext("2d"); x.drawImage(assets.logo, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = PAL.A.text; x.fillRect(0, 0, t.width, t.height); return t; })();

  if (outFile.endsWith(".png")) { // 调试：渲染若干单帧（tStart 可用逗号分隔多个时刻）
    for (const tauS of String(a0).split(",")) {
      const tau = +tauS; tauNow = tau; const st = director(tau);
      if (tau < 4.5) drawColdOpen(c, tau, PAL.A); else if (tau >= BLACK0 && tau < BLACK1) drawBlackout(c, tau, PAL);
      else { wp.setCamera(camera(tau)); wp.frame(tau + T0, st); drawCaption(c, tau, st.ruler, PAL[st.ruler]); drawDayNight(c, tau, PAL); drawSettings(c, tau, PAL); drawEndCard(c, tau, PAL, logoT); }
      fs.writeFileSync(outFile.replace(".png", `_${tauS}.png`), cv.toBuffer("image/png"));
    }
    return;
  }
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${OW}x${OH}`, "-r", String(FPS), "-i", "-",
    "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", outFile], { stdio: ["pipe", "inherit", "inherit"] });
  const log = [];
  const n0 = Math.round(tStart * FPS), n1 = Math.round(tEnd * FPS);
  for (let n = Math.max(0, n0 - 6 * FPS); n < n0; n++) feed(n / FPS); // 预热 6 秒，让分段渲染的自动增益和峰值状态连续
  for (let n = n0; n < n1; n++) {
    const tau = n / FPS; tauNow = tau;
    feed(tau);
    const st = director(tau);
    if (tau < 4.5) { drawColdOpen(c, tau, PAL.A); }
    else if (tau >= BLACK0 && tau < BLACK1) { drawBlackout(c, tau, PAL); }
    else {
      let s2 = st;
      if (tau < 5.0) s2 = Object.assign(base("A"), { g: 0.9 * (1 - (tau - 4.5) / 0.5), altP: 0.3, altMix: n, seed: 5, phase: "attempt" }); // 开场撕开
      if (tau >= BLACK1 && tau < HIT) s2 = Object.assign(base("B"), { g: 0.5 + 0.4 * ((tau - BLACK1) / 1.5), altP: 0.6, altMix: n, seed: 77, phase: "attempt" });
      wp.setCamera(camera(tau));
      wp.frame(tau + T0, s2);
      const side = s2.ruler;
      drawCaption(c, tau, side, PAL[side]);
      drawDayNight(c, tau, PAL); drawSettings(c, tau, PAL); drawEndCard(c, tau, PAL, logoT);
      if (tau >= BLACK1 && tau < HIT) { c.globalAlpha = 0.5; c.fillStyle = noisePattern(c); c.fillRect(0, 0, OW, OH); c.globalAlpha = 1; }
      log.push([+tau.toFixed(4), +s2.g.toFixed(3), s2.phase, s2.word && s2.word.a > 0 ? s2.word.text : "", s2.swap ? 1 : 0, s2.repairY >= 0 ? 1 : 0]);
    }
    // 片尾淡出
    if (tau > TOTAL - 2.5) { c.fillStyle = `rgba(0,0,0,${clamp((tau - (TOTAL - 2.5)) / 2.5)})`; c.fillRect(0, 0, OW, OH); }
    const buf = cv.data();
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  fs.writeFileSync(outFile.replace(/\.mp4$/, ".json"), JSON.stringify(log));
  console.log("done", outFile, n1 - n0, "frames");
})().catch((e) => { console.error(e); process.exit(1); });
