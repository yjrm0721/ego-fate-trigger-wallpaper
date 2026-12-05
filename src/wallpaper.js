/* EGO // FATE TRIGGER — 表里切换动态壁纸 · 第1阶段（静态画面 + 两套世界）
 * 纯 Canvas 2D，逻辑画布 2560x1440。
 * 用法：const wp = EgoWallpaper(canvas, assets, env); wp.render(timeSec, side)
 *   side: 'A' = 表(EGO，白发/暗绿)  'B' = 里(EGO?，黑发/暗红)
 * env.createCanvas(w,h) 用于离屏画布（浏览器里用 document.createElement）。
 */
function EgoWallpaper(canvas, assets, env) {
  "use strict";
  const W = 2560, H = 1440;
  const ctx = canvas.getContext("2d");
  const mk = (w, h) => env.createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));

  /* ---------------- 字体 ---------------- */
  const F_DISP = '"Bahnschrift","DIN Alternate","Oswald","Arial Narrow","DejaVu Sans Condensed",sans-serif';
  const F_MONO = '"Consolas","JetBrains Mono","DejaVu Sans Mono",monospace';
  const F_CJK = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';

  /* ---------------- 配色：每种颜色一亮一暗 ---------------- */
  const PAL = {
    A: { // 表：暗绿
      bg: "#0a1814", band: "#0f231d", grid: "rgba(120,240,190,0.055)",
      front: "#2a5547", side: "#1b3a31", top: "#3a6f5e",
      screen: "#04100c", glow: "#66e8b8", glowDim: "#2f8a6a",
      acc: "#8ff3cb", acc2: "#c3b2ff", gold: "#d8b45c",
      text: "#bdf6de", textDim: "#5e9c86", ink: "#04100c",
      fg: "#06120e", fgRim: "#3d7d68",
      state: "FRONT", stateCn: "表", title: "EGO",
    },
    B: { // 里：暗红
      bg: "#150506", band: "#21090b", grid: "rgba(255,90,80,0.06)",
      front: "#55181d", side: "#3a0f13", top: "#702229",
      screen: "#0e0304", glow: "#ff3a36", glowDim: "#9a1d1d",
      acc: "#ff5d4f", acc2: "#ffffff", gold: "#b9b9c2",
      text: "#ffc9c0", textDim: "#a35a55", ink: "#0e0304",
      fg: "#0b0203", fgRim: "#7a1e22",
      state: "REVERSE", stateCn: "里", title: "EGO?",
    },
  };

  /* ---------------- 工具 ---------------- */
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const _mixCache = {};
  function mix(a, b, k) {
    const key = a + b + k.toFixed(3);
    if (_mixCache[key]) return _mixCache[key];
    const A = hexRgb(a), B = hexRgb(b);
    const r = `rgb(${Math.round(A[0] + (B[0] - A[0]) * k)},${Math.round(A[1] + (B[1] - A[1]) * k)},${Math.round(A[2] + (B[2] - A[2]) * k)})`;
    return (_mixCache[key] = r);
  }
  function alpha(hex, a) { const c = hexRgb(hex); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
  let CORRUPT = 0, CFRAME = 0; // 文字乱码强度（干扰时 >0）
  // 音乐律动（Wallpaper Engine 音频监听写入；没有音乐时全为 0）
  const AUD = { level: 0, bass: 0, mid: 0, high: 0, beat: 0, lift: 0, spec: new Float32Array(64), peak: new Float32Array(64) };
  const GLYPHS = "#%&@$?!/\\|<>=+*0123456789ABCDEF▓▒░█";
  function corrupt(text) {
    if (CORRUPT <= 0) return text;
    let o = "", i = 0;
    for (const ch of text) { i++; o += (ch !== " " && hash(CFRAME * 3.1 + i * 7.7 + text.length) < CORRUPT) ? GLYPHS[Math.floor(hash(i + CFRAME) * GLYPHS.length)] : ch; }
    return o;
  }
  function tracked(c, text, x, y, track, align = "left") {
    text = corrupt(text);
    let w = 0; for (const ch of text) w += c.measureText(ch).width + track; w -= track;
    let cx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    const prev = c.textAlign; c.textAlign = "left";
    for (const ch of text) { c.fillText(ch, cx, y); cx += c.measureText(ch).width + track; }
    c.textAlign = prev; return w;
  }
  function tint(img, color, w, h) {
    const cv = mk(w || img.width, h || img.height), c = cv.getContext("2d");
    c.drawImage(img, 0, 0, cv.width, cv.height);
    c.globalCompositeOperation = "source-in"; c.fillStyle = color; c.fillRect(0, 0, cv.width, cv.height);
    return cv;
  }
  function softBlur(img, scale) { // 缩小再放大 = 便宜的模糊（不依赖 ctx.filter）
    const s = mk(img.width * scale, img.height * scale), sc = s.getContext("2d");
    sc.imageSmoothingEnabled = true; sc.drawImage(img, 0, 0, s.width, s.height);
    const s2 = mk(s.width * 0.5, s.height * 0.5); s2.getContext("2d").drawImage(s, 0, 0, s2.width, s2.height);
    return s2;
  }

  /* ---------------- 人物与布局常量 ---------------- */
  const CS = 0.8;                       // 人物缩放
  const CHAR = { x: 980, y: 60, w: 1296 * CS, h: 1728 * CS };
  const P = (ox, oy) => [CHAR.x + ox * CS, CHAR.y + oy * CS]; // 原图坐标 -> 画布
  const STAR = P(650, 485);
  const SEAT_FRONT = CHAR.y + 982 * CS; // 846
  const STAR_BOX = [585, 400, 135, 270];     // 原图坐标：胸口四芒星+竖线
  // 发尾区域（原图坐标）。内缘固定不动，越往外、越往下摆得越多；避开撑在电视上的双手（x 244~299 / 980~1028）
  const TIP_REGIONS = [
    { x0: 0, x1: 236, y0: 500, y1: 1000, anchor: 236, dir: -1 },
    { x0: 1036, x1: 1296, y0: 500, y1: 1000, anchor: 1036, dir: 1 },
  ];
  const OBL = 0.45;                     // 轴测斜率 dy/dx

  /* ---------------- 预处理素材 ---------------- */
  const pre = {};
  function prepare() {
    for (const s of ["A", "B"]) {
      const g = assets["glow" + s];
      // 发光层拆成"胸口核心"和"手臂纹路"两份，分别呼吸
      const parts = { Core: mk(g.width, g.height), Arm: mk(g.width, g.height) };
      const pc = parts.Core.getContext("2d"); pc.save(); pc.beginPath(); pc.rect(STAR_BOX[0], STAR_BOX[1], STAR_BOX[2], STAR_BOX[3]); pc.clip(); pc.drawImage(g, 0, 0); pc.restore();
      const pa = parts.Arm.getContext("2d"); pa.drawImage(g, 0, 0); pa.clearRect(STAR_BOX[0], STAR_BOX[1], STAR_BOX[2], STAR_BOX[3]);
      for (const k in parts) {
        // 光晕染色：表用淡紫（白线在浅色皮肤上才看得清），里用偏亮的红
        const gt = tint(parts[k], s === "A" ? "#a99bff" : "#ff3a2a");
        pre["glow" + k + s] = parts[k];
        // 暗相：把原图里自带亮度的纹路压暗（表压向肤色，里压成暗红），呼吸的明暗对比才拉得开
        pre["dim" + k + s] = tint(parts[k], s === "A" ? (k === "Core" ? "#d8d6de" : "#e6d2cc") : "#5a1012"); // 表：核心在白裙上压向裙色，纹路压向肤色
        pre["bloom" + k + s] = softBlur(gt, 0.1);
        pre["bloomW" + k + s] = softBlur(gt, 0.035);
      }
      pre["bloom" + s] = softBlur(tint(g, s === "A" ? "#a99bff" : "#ff3a2a"), 0.1);
      // 发尾摆动：把两侧外缘区域从人物图里挖出来，单独按横条拉伸
      const ci = assets["char" + s], cut = mk(ci.width, ci.height), cc0 = cut.getContext("2d");
      cc0.drawImage(ci, 0, 0);
      for (const r of TIP_REGIONS) cc0.clearRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      pre["charCut" + s] = cut;
      const pal = PAL[s];
      pre["logo" + s] = tint(assets.logo, pal.text);
      pre["logoAcc" + s] = tint(assets.logo, pal.acc);
      // 屏幕里用的头像特写（原图 380..920 x 0..520）
      const crop = mk(540, 520), cc = crop.getContext("2d");
      cc.drawImage(assets["char" + s], 380, 0, 540, 520, 0, 0, 540, 520);
      pre["head" + s] = crop;
      const sc = mk(360, 300), scc = sc.getContext("2d"); // 四芒星特写
      scc.drawImage(assets["char" + s], 650 - 180 * 0.5, 485 - 150 * 0.5, 180, 150, 0, 0, 360, 300);
      pre["starCrop" + s] = sc;
      pre["chromaR" + s] = tint(assets["char" + s], s === "A" ? "#ff3a46" : "#ff2a2a", 648, 864);
      pre["chromaC" + s] = tint(assets["char" + s], s === "A" ? "#44ffd0" : "#3ad8ff", 648, 864);
    }
    // 噪点贴图
    const n = mk(256, 256), nc = n.getContext("2d"), id = nc.createImageData(256, 256);
    let seed = 20261205;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < id.data.length; i += 4) { const v = rnd() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    nc.putImageData(id, 0, 0); pre.noise = n;
    // 扫描线
    const sl = mk(4, 4), slc = sl.getContext("2d");
    slc.fillStyle = "rgba(0,0,0,0.55)"; slc.fillRect(0, 0, 4, 1); pre.scan = sl;
    // 颗粒
    const gr = mk(200, 200), grc = gr.getContext("2d"), gd = grc.createImageData(200, 200);
    for (let i = 0; i < gd.data.length; i += 4) { const v = 110 + rnd() * 145; gd.data[i] = gd.data[i + 1] = gd.data[i + 2] = v; gd.data[i + 3] = 255; }
    grc.putImageData(gd, 0, 0); pre.grain = gr;
  }

  /* ---------------- 场景定义：电视 ---------------- */
  // depth: 0.3 远 / 0.62 中 / 1 近；d: 轴测深度；tilt: 弧度
  const TVS = [
    // 远景
    { x: 300, y: 120, w: 250, h: 190, d: 26, depth: 0.28, style: "crt", scr: "noise", seed: 1 },
    { x: 610, y: 60, w: 300, h: 220, d: 30, depth: 0.22, style: "crt", scr: "scope", seed: 2 },
    { x: 930, y: 150, w: 230, h: 180, d: 24, depth: 0.27, style: "box", scr: "text", seed: 3, tilt: -0.05 },
    { x: 1170, y: 70, w: 300, h: 230, d: 30, depth: 0.32, style: "crt", scr: "noise", seed: 4 },
    { x: 1500, y: 20, w: 270, h: 200, d: 28, depth: 0.3, style: "box", scr: "bars", seed: 5 },
    { x: 1730, y: 140, w: 250, h: 190, d: 26, depth: 0.28, style: "crt", scr: "nosignal", seed: 6, tilt: 0.06 },
    { x: 2230, y: 30, w: 290, h: 220, d: 30, depth: 0.3, style: "crt", scr: "text", seed: 7 },
    { x: 2260, y: 250, w: 250, h: 190, d: 26, depth: 0.29, style: "box", scr: "noise", seed: 8 },
    { x: 1180, y: 300, w: 220, h: 170, d: 22, depth: 0.3, style: "box", scr: "star", seed: 9 },
    { x: 1640, y: 330, w: 240, h: 180, d: 24, depth: 0.3, style: "crt", scr: "scope", seed: 10 },
    // 中景
    { x: 1960, y: 370, w: 420, h: 300, d: 46, depth: 0.62, style: "crt", scr: "head", other: true, seed: 11 },
    { x: 2010, y: 672, w: 370, h: 280, d: 42, depth: 0.6, style: "crt", scr: "text", seed: 12, tilt: 0.035 },
    { x: 1950, y: 960, w: 470, h: 360, d: 50, depth: 0.66, style: "crt", scr: "bars", seed: 13 },
    { x: 2390, y: 520, w: 260, h: 220, d: 36, depth: 0.55, style: "box", scr: "noise", seed: 15, tilt: -0.04 },
  ];
  const HERO = { x: 1076, y: SEAT_FRONT, w: 860, h: 640, d: 60, depth: 1, style: "crt", scr: "noise", seed: 21, hero: true };
  const SPEC = { x: 26, y: 78, w: 226, h: 1300, d: 24, depth: 0.92, style: "monitor", scr: "spectrum", seed: 41 };
  const CLOCK = { x: 560, y: 650, w: 420, h: 200, d: 40, depth: 0.95, style: "monitor", scr: "clock", seed: 22 };
  const CAL = { x: 300, y: 850, w: 720, h: 560, d: 52, depth: 1, style: "monitor", scr: "calendar", seed: 23 };
  const FG = { x: 2190, y: 1170, w: 560, h: 420, d: 70, depth: 1.25, style: "crt", scr: "fg", seed: 31, tilt: 0.05 };

  function tvColors(pal, depth) {
    const k = clamp(depth, 0, 1);
    return {
      front: mix(pal.bg, pal.front, k), side: mix(pal.bg, pal.side, k), top: mix(pal.bg, pal.top, k),
      screen: mix(pal.bg, pal.screen, Math.min(1, k + 0.3)), knob: mix(pal.bg, pal.side, k * 0.8),
    };
  }

  /* 轴测电视：正面 + 顶面 + 右侧面，全部平涂双色阶 */
  function drawTV(c, tv, side, t) {
    const pal = PAL[side];
    const dx = tv.d, dy = tv.d * OBL;
    const col = tv.scr === "fg" ? { front: pal.fg, side: pal.fg, top: mix(pal.fg, pal.fgRim, 0.5), screen: pal.fg, knob: pal.fg } : tvColors(pal, tv.depth);
    c.save();
    if (tv.tilt) { c.translate(tv.x + tv.w / 2, tv.y + tv.h / 2); c.rotate(tv.tilt); c.translate(-(tv.x + tv.w / 2), -(tv.y + tv.h / 2)); }
    const { x, y, w, h } = tv;
    // 右侧面
    c.fillStyle = col.side;
    c.beginPath(); c.moveTo(x + w, y); c.lineTo(x + w + dx, y - dy); c.lineTo(x + w + dx, y + h - dy); c.lineTo(x + w, y + h); c.closePath(); c.fill();
    // 顶面
    c.fillStyle = col.top;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx, y - dy); c.lineTo(x + w + dx, y - dy); c.lineTo(x + w, y); c.closePath(); c.fill();
    // 正面
    c.fillStyle = col.front; c.fillRect(x, y, w, h);
    if (tv.scr === "fg") { // 前景剪影：只留一道亮边
      c.fillStyle = pal.fgRim; c.fillRect(x, y, w, 4); c.fillRect(x + 40, y + 40, w * 0.62, 3);
      c.restore(); return;
    }
    // 屏幕区
    let sx, sy, sw, sh;
    const m = Math.min(w, h) * 0.08;
    if (tv.style === "crt") { // 屏幕偏左，右边是控制面板
      sx = x + m; sy = y + m; sw = w * 0.74 - m; sh = h - m * 2.2;
      const px = x + w * 0.78, pw = w * 0.17;
      c.fillStyle = col.knob;
      for (let i = 0; i < 2; i++) { c.beginPath(); c.arc(px + pw / 2, y + m + pw * 0.5 + i * pw * 1.2, pw * 0.36, 0, Math.PI * 2); c.fill(); }
      for (let i = 0; i < 5; i++) c.fillRect(px, y + h * 0.58 + i * h * 0.06, pw, h * 0.025);
      // 指示灯
      const on = hash(tv.seed * 7 + Math.floor(t * (0.8 + hash(tv.seed) * 1.5))) > 0.35;
      c.fillStyle = on ? mix(pal.bg, pal.acc, Math.min(1, tv.depth + 0.2)) : col.side;
      c.fillRect(px, y + h - m - 10, 12, 6);
    } else if (tv.style === "monitor") {
      sx = x + m * 0.7; sy = y + m * 0.7; sw = w - m * 1.4; sh = h - m * 1.6;
      c.fillStyle = col.side; c.fillRect(x, y + h - m * 0.7, w, m * 0.7);
    } else {
      sx = x + m; sy = y + m; sw = w - m * 2; sh = h - m * 2.4;
      c.fillStyle = col.side; c.fillRect(x + w * 0.1, y + h - m * 1.1, w * 0.25, m * 0.45);
    }
    // 屏幕凹槽（暗色边框一圈）
    c.fillStyle = col.side; c.fillRect(sx - 5, sy - 5, sw + 10, sh + 10);
    c.fillStyle = col.screen; c.fillRect(sx, sy, sw, sh);
    c.save(); c.beginPath(); c.rect(sx, sy, sw, sh); c.clip();
    drawScreen(c, { x: sx, y: sy, w: sw, h: sh }, tv, side, t);
    // 扫描线 + 构成主义平面反光
    c.globalAlpha = 0.5; c.fillStyle = c.createPattern(pre.scan, "repeat"); c.fillRect(sx, sy, sw, sh);
    c.globalAlpha = 0.05 + 0.04 * tv.depth; c.fillStyle = "#ffffff";
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + sw * 0.45, sy); c.lineTo(sx + sw * 0.18, sy + sh); c.lineTo(sx, sy + sh); c.closePath(); c.fill();
    c.restore();
    c.restore();
    tv._screen = { x: sx, y: sy, w: sw, h: sh };
  }

  /* ---------------- 屏幕内容 ---------------- */
  function drawScreen(c, r, tv, side, t) {
    const pal = PAL[side];
    const k = clamp(tv.depth + 0.15, 0.25, 1);
    const glow = mix(pal.screen, pal.glow, k), dim = mix(pal.screen, pal.glowDim, k);
    const sideOf = tv.other ? (side === "A" ? "B" : "A") : side;
    switch (tv.scr) {
      case "noise": {
        const f = Math.floor(t * 12);
        c.globalAlpha = Math.min(0.75, 0.18 + 0.22 * k + AUD.level * 0.35 + AUD.beat * 0.15);
        const ox = hash(f + tv.seed) * 200, oy = hash(f * 3 + tv.seed) * 200;
        c.save(); c.translate(-ox, -oy); c.fillStyle = c.createPattern(pre.noise, "repeat");
        c.fillRect(r.x + ox, r.y + oy, r.w, r.h); c.restore();
        c.globalAlpha = 0.35; c.fillStyle = glow; c.globalCompositeOperation = "multiply";
        c.fillRect(r.x, r.y, r.w, r.h);
        c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
        // 一条滚动亮带
        const by = r.y + ((t * 40 + tv.seed * 50) % (r.h + 60)) - 30;
        c.fillStyle = alpha(pal.glow, 0.10 * k); c.fillRect(r.x, by, r.w, 22);
        break;
      }
      case "bars": {
        const cols = [pal.glow, pal.glowDim, pal.acc, pal.text, pal.acc2, pal.side, pal.gold];
        const bw = r.w / cols.length;
        cols.forEach((cc, i) => { c.fillStyle = mix(pal.screen, cc, k * 0.85); c.fillRect(r.x + i * bw, r.y, bw + 1, r.h * 0.68); });
        c.fillStyle = dim; c.fillRect(r.x, r.y + r.h * 0.68, r.w, r.h * 0.08);
        c.fillStyle = mix(pal.screen, pal.text, k * 0.6); c.fillRect(r.x + r.w * 0.1, r.y + r.h * 0.82, r.w * 0.3, r.h * 0.1);
        break;
      }
      case "text": {
        c.fillStyle = glow; const fs = Math.max(11, r.h * 0.085);
        c.font = `600 ${fs}px ${F_MONO}`; c.textBaseline = "top";
        const lh = fs * 1.35, rows = Math.ceil(r.h / lh) + 1, scroll = (t * 14 + tv.seed * 9) % lh;
        const base = Math.floor((t * 14 + tv.seed * 9) / lh);
        for (let i = 0; i < rows; i++) {
          const n = base + i, hh = hash(n * 13 + tv.seed);
          const addr = (0x3f00 + ((n * 37 + tv.seed * 101) & 0xfff)).toString(16).toUpperCase();
          const words = ["EGO.CORE", "SYNC", "SIGIL-04", "ARC.LINK", "MEM.SEG", "HANDSHAKE", "OK", "CHECKSUM"];
          const line = `0x${addr}  ${words[Math.floor(hh * words.length)]}  ${(hh * 99.9).toFixed(1)}`;
          c.globalAlpha = 0.55 + 0.45 * hash(n + 3);
          c.fillText(line, r.x + 10, r.y + 6 + i * lh - scroll);
        }
        c.globalAlpha = 1; break;
      }
      case "spectrum": drawSpectrum(c, r, side, t); break;
      case "scope": {
        c.strokeStyle = dim; c.lineWidth = 1;
        for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(r.x, r.y + r.h * i / 4); c.lineTo(r.x + r.w, r.y + r.h * i / 4); c.stroke(); }
        c.strokeStyle = glow; c.lineWidth = 2.5; c.beginPath();
        const live = AUD.level > 0.03;
        for (let i = 0; i <= 60; i++) {
          if (live) { // 有音乐时：用真实频谱画波形
            const u = i / 60, v = AUD.spec[Math.min(63, Math.floor(u * 48))] * 0.42 * Math.sin(i * 1.9 + t * 9);
            const px = r.x + u * r.w, py = r.y + r.h * (0.5 + v);
            i ? c.lineTo(px, py) : c.moveTo(px, py); continue;
          }
          const amp = 1 + AUD.mid * 1.6 + AUD.beat * 0.6;
          const u = i / 60, v = clamp((Math.sin(u * 12 + t * 2 + tv.seed) * 0.28 + Math.sin(u * 31 - t * 3.1) * 0.08 * (1 + AUD.high * 4)) * amp, -0.46, 0.46);
          const px = r.x + u * r.w, py = r.y + r.h * (0.5 + v);
          i ? c.lineTo(px, py) : c.moveTo(px, py);
        }
        c.stroke(); break;
      }
      case "nosignal": {
        c.fillStyle = dim; c.fillRect(r.x, r.y + r.h * 0.42, r.w, r.h * 0.16);
        c.fillStyle = glow; c.font = `700 ${r.h * 0.12}px ${F_DISP}`; c.textBaseline = "middle";
        tracked(c, "NO SIGNAL", r.x + r.w / 2, r.y + r.h * 0.5, 4, "center"); break;
      }
      case "star": case "starCrop": {
        if (tv.scr === "starCrop") {
          c.globalAlpha = 0.85; c.drawImage(pre["starCrop" + sideOf], r.x, r.y, r.w, r.h); c.globalAlpha = 1;
          c.fillStyle = alpha(pal.screen, 0.35); c.fillRect(r.x, r.y, r.w, r.h);
        }
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2, R = Math.min(r.w, r.h) * 0.36;
        c.strokeStyle = dim; c.lineWidth = 1.5;
        c.beginPath(); c.arc(cx, cy, R * 1.15, 0, Math.PI * 2); c.stroke();
        c.save(); c.translate(cx, cy); c.rotate(t * 0.2);
        for (let i = 0; i < 24; i++) { c.rotate(Math.PI / 12); c.fillStyle = dim; c.fillRect(R * 1.22, -1, i % 6 ? 6 : 14, 2); }
        c.restore();
        if (tv.scr === "star") fourStar(c, cx, cy, R, R * 0.22, glow);
        break;
      }
      case "head": {
        c.drawImage(pre["head" + sideOf], r.x, r.y - r.h * 0.05, r.w, r.w * (520 / 540));
        c.fillStyle = alpha(PAL[sideOf].glow, 0.18); c.globalCompositeOperation = "multiply";
        c.fillRect(r.x, r.y, r.w, r.h); c.globalCompositeOperation = "source-over";
        c.fillStyle = alpha(pal.screen, 0.3); c.fillRect(r.x, r.y, r.w, r.h);
        c.fillStyle = glow; c.font = `600 14px ${F_MONO}`; c.textBaseline = "top";
        c.fillText(sideOf === "A" ? "CAM-02 // EGO" : "CAM-02 // EGO?", r.x + 10, r.y + 8);
        break;
      }
      case "clock": drawClock(c, r, side, t); break;
      case "calendar": drawCalendar(c, r, side, t); break;
    }
  }

  /* 左侧竖长条频谱：低音在下、高音在上，每条从左往右伸长，末端带回落的峰值块 */
  function drawSpectrum(c, r, side, t) {
    const pal = PAL[side], rows = 46, rh = r.h / rows, bh = Math.max(3, rh * 0.62);
    const seg = 9, gap = 3, maxW = r.w - 20, live = AUD.level > 0.03;
    const hi = side === "A" ? pal.acc2 : "#ffffff";
    for (let i = 0; i < rows; i++) {
      const bin = Math.min(63, Math.floor((i / rows) * 56));
      let v;
      if (CORRUPT > 0.3) v = hash(Math.floor(t * 20) + i) > 0.4 ? 1 : hash(i + t) * 0.3;     // 被干扰：频谱乱爆
      else if (live) v = AUD.spec[bin];
      else v = 0.07 + 0.05 * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 0.33)) + 0.03 * hash(Math.floor(t * 6) + i); // 待机
      const y = r.y + r.h - (i + 1) * rh + (rh - bh) / 2;
      const n = Math.max(1, Math.round((v * maxW) / (seg + gap)));
      for (let k = 0; k < n; k++) {
        const f = (k * (seg + gap)) / maxW;
        c.fillStyle = f < 0.6 ? pal.glow : f < 0.85 ? pal.acc : hi;
        c.globalAlpha = 0.55 + 0.45 * (k / n);
        c.fillRect(r.x + 10 + k * (seg + gap), y, seg, bh);
      }
      c.globalAlpha = 1;
      if (live) { // 峰值块
        const pk = AUD.peak[bin];
        c.fillStyle = hi; c.fillRect(r.x + 10 + pk * maxW, y, 4, bh);
      }
    }
    c.fillStyle = pal.textDim; c.font = `700 14px ${F_MONO}`; c.textBaseline = "alphabetic";
    tracked(c, "20K", r.x + 10, r.y + 18, 2); tracked(c, "20HZ", r.x + 10, r.y + r.h - 6, 2);
    tracked(c, live ? "LIVE" : "IDLE", r.x + r.w - 10, r.y + 18, 2, "right");
    c.fillStyle = live ? pal.acc : pal.textDim; c.fillRect(r.x + r.w - 62, r.y + 8, 8, 8);
  }

  function fourStar(c, x, y, R, r, color) {
    c.fillStyle = color; c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 - Math.PI / 2, rr = i % 2 ? r : (i % 4 === 0 ? R : R * 0.72);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath(); c.fill();
  }

  /* 七段数码 */
  const SEG = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg" };
  function digit(c, d, x, y, w, h, th, on, off) {
    const segs = SEG[d] || "";
    const R = {
      a: [x + th, y, w - th * 2, th], d: [x + th, y + h - th, w - th * 2, th], g: [x + th, y + h / 2 - th / 2, w - th * 2, th],
      f: [x, y + th, th, h / 2 - th * 1.5], b: [x + w - th, y + th, th, h / 2 - th * 1.5],
      e: [x, y + h / 2 + th / 2, th, h / 2 - th * 1.5], c: [x + w - th, y + h / 2 + th / 2, th, h / 2 - th * 1.5],
    };
    for (const k in R) { c.fillStyle = segs.includes(k) ? on : off; c.fillRect(...R[k]); }
  }
  function drawClock(c, r, side, t) {
    const pal = PAL[side], now = env.now();
    const hh = String(now.getHours()).padStart(2, "0"), mm = String(now.getMinutes()).padStart(2, "0"), ss = String(now.getSeconds()).padStart(2, "0");
    const on = pal.glow, off = alpha(pal.glow, 0.07);
    const dh = r.h * 0.56, dw = dh * 0.48, th = dh * 0.11, y0 = r.y + r.h * 0.1, gap = th * 1.3;
    let x = r.x + r.w * 0.05;
    for (const ch of hh) { digit(c, +ch, x, y0, dw, dh, th, on, off); x += dw + gap; }
    c.fillStyle = (now.getSeconds() % 2) ? on : off; c.fillRect(x, y0 + dh * 0.28, th, th); c.fillRect(x, y0 + dh * 0.64, th, th); x += th + gap;
    for (const ch of mm) { digit(c, +ch, x, y0, dw, dh, th, on, off); x += dw + gap; }
    const sdh = dh * 0.45, sdw = sdh * 0.48, sth = th * 0.6; x += gap * 0.4;
    for (const ch of ss) { digit(c, +ch, x, y0 + dh - sdh, sdw, sdh, sth, pal.acc, alpha(pal.acc, 0.07)); x += sdw + sth * 1.4; }
    const wd = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][now.getDay()];
    c.fillStyle = pal.textDim; c.font = `600 ${r.h * 0.095}px ${F_MONO}`; c.textBaseline = "alphabetic";
    tracked(c, `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, "0")}.${String(now.getDate()).padStart(2, "0")} ${wd}`, r.x + r.w * 0.05, r.y + r.h * 0.94, 2);
    c.fillStyle = pal.acc; tracked(c, pal.state, r.x + r.w * 0.95, r.y + r.h * 0.94, 2, "right");
  }

  function drawCalendar(c, r, side, t) {
    const pal = PAL[side], now = env.now();
    const Y = now.getFullYear(), M = now.getMonth(), D = now.getDate();
    const months = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
    // 抬头条
    c.fillStyle = pal.glow; c.fillRect(r.x, r.y, r.w, r.h * 0.17);
    c.fillStyle = pal.screen; c.font = `700 ${r.h * 0.12}px ${F_DISP}`; c.textBaseline = "middle";
    tracked(c, months[M], r.x + 24, r.y + r.h * 0.088, 10);
    c.font = `700 ${r.h * 0.06}px ${F_MONO}`;
    tracked(c, String(Y), r.x + r.w - 24, r.y + r.h * 0.088, 4, "right");
    // 星期
    const wk = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const gx = r.x + 18, gy = r.y + r.h * 0.22, cw = (r.w - 36) / 7, ch = (r.h * 0.74) / 6.6;
    c.font = `700 ${ch * 0.3}px ${F_MONO}`; c.fillStyle = pal.textDim; c.textBaseline = "middle";
    wk.forEach((w, i) => tracked(c, w, gx + cw * i + cw / 2, gy + ch * 0.3, 2, "center"));
    const first = new Date(Y, M, 1).getDay(), days = new Date(Y, M + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const idx = first + d - 1, col = idx % 7, row = Math.floor(idx / 7);
      const cx = gx + cw * col, cy = gy + ch * 0.7 + row * ch;
      c.fillStyle = alpha(pal.glow, d < D ? 0.05 : 0.1); c.fillRect(cx + 3, cy + 3, cw - 6, ch - 6);
      if (d === D && side === "B") { // 里：今天被一道细叉划掉（先画叉，数字压在上面，保证看得清）
        const ix = cw * 0.22, iy = ch * 0.2;
        c.strokeStyle = alpha(pal.acc, 0.85); c.lineWidth = 2.5; c.beginPath();
        c.moveTo(cx + ix, cy + iy); c.lineTo(cx + cw - ix, cy + ch - iy); c.moveTo(cx + cw - ix, cy + iy); c.lineTo(cx + ix, cy + ch - iy); c.stroke();
      }
      c.fillStyle = d < D ? pal.textDim : pal.text;
      c.font = `700 ${ch * 0.46}px ${F_DISP}`;
      c.textAlign = "center"; c.fillText(String(d), cx + cw / 2, cy + ch / 2 + 2); c.textAlign = "left";
      if (d === D && side === "A") {
        c.strokeStyle = pal.acc; c.lineWidth = 4;
        c.beginPath(); c.arc(cx + cw / 2, cy + ch / 2, ch * 0.42, 0, Math.PI * 2); c.stroke();
      }
    }
  }

  /* ---------------- 背景 ---------------- */
  function drawBackground(c, side, t) {
    const pal = PAL[side];
    c.fillStyle = pal.bg; c.fillRect(0, 0, W, H);
    // 斜切色带（构成主义斜线）
    c.fillStyle = pal.band;
    c.beginPath(); c.moveTo(0, 1180); c.lineTo(0, 1440); c.lineTo(420, 1440); c.lineTo(2560, 330); c.lineTo(2560, 90); c.closePath(); c.fill();
    // 网格 + 十字
    c.strokeStyle = pal.grid; c.lineWidth = 1; c.beginPath();
    for (let x = 0; x <= W; x += 80) { c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, H); }
    for (let y = 0; y <= H; y += 80) { c.moveTo(0, y + 0.5); c.lineTo(W, y + 0.5); }
    c.stroke();
    c.strokeStyle = alpha(pal.acc, 0.16); c.beginPath();
    for (let x = 320; x < W; x += 320) for (let y = 160; y < H; y += 320) { c.moveTo(x - 7, y); c.lineTo(x + 7, y); c.moveTo(x, y - 7); c.lineTo(x, y + 7); }
    c.stroke();
    // 巨型空心字，缓慢漂移
    c.save(); c.font = `700 360px ${F_DISP}`; c.textBaseline = "alphabetic";
    c.strokeStyle = alpha(pal.acc, 0.07); c.lineWidth = 2;
    const txt = "FATE TRIGGER  ·  ", tw = c.measureText(txt).width, off = (t * 8) % tw;
    for (let x = -off; x < W; x += tw) c.strokeText(txt, x, 1000);
    c.restore();
  }

  /* 人物身后的刻度环（以四芒星为中心） */
  function drawRing(c, side, t) {
    const pal = PAL[side], [cx, cy] = STAR;
    const pulse = 1 + AUD.bass * 0.07 + AUD.beat * 0.05;      // 随低音跳动
    c.save(); c.translate(cx, cy); c.scale(pulse, pulse);
    if (AUD.level > 0.03) { c.strokeStyle = alpha(pal.glow, 0.15 + 0.5 * AUD.beat + 0.25 * AUD.bass); c.lineWidth = 3 + 8 * AUD.beat; c.beginPath(); c.arc(0, 0, 485, 0, Math.PI * 2); c.stroke(); }
    c.strokeStyle = alpha(pal.acc, 0.18); c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, 470, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 10; c.strokeStyle = alpha(pal.glow, 0.22);
    c.beginPath(); c.arc(0, 0, 500, -Math.PI * 0.95 + t * 0.03, -Math.PI * 0.55 + t * 0.03); c.stroke();
    c.strokeStyle = alpha(pal.gold, 0.3);
    c.beginPath(); c.arc(0, 0, 500, Math.PI * 0.1 + t * 0.03, Math.PI * 0.32 + t * 0.03); c.stroke();
    c.rotate(-t * 0.05);
    for (let i = 0; i < 120; i++) {
      c.rotate(Math.PI * 2 / 120);
      c.fillStyle = alpha(pal.acc, i % 10 ? 0.14 : 0.35);
      c.fillRect(530, -1, i % 10 ? 10 : 24, 2);
    }
    c.setLineDash([4, 14]); c.lineWidth = 1.5; c.strokeStyle = alpha(pal.acc, 0.25);
    c.beginPath(); c.arc(0, 0, 590, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    c.restore();
  }

  /* ---------------- 人物与发光 ---------------- */
  // 发光强度 [最低, 呼吸幅度]：wide 大光晕 / near 贴身光晕 / core 线条本身（叠加）
  const GLOW = {
    A: { wide: [0.0, 0.3], near: [0.0, 0.95], core: [0.2, 0.8], dim: 0.92, normal: true },
    B: { wide: [0.08, 0.95], near: [0.12, 0.85], core: [0.0, 0.9], dim: 0.7 },
  };
  const smooth = (e0, e1, x) => { const u = clamp((x - e0) / (e1 - e0)); return u * u * (3 - 2 * u); };
  // 发尾：每 4px 一条横带，以内缘为锚点水平拉伸；摆幅随高度增大，波从上往下传
  function drawHairTips(c, side, t) {
    const img = assets["char" + side], hs = 4;
    for (const r of TIP_REGIONS) {
      const L = r.x1 - r.x0;
      for (let y = r.y0; y < r.y1; y += hs) {
        const w = smooth(r.y0 + 20, r.y1 - 40, y);
        const d = 17 * w * (Math.sin(t * 1.15 - y * 0.008 + (r.dir > 0 ? 1.7 : 0)) * 0.8 + Math.sin(t * 0.53 - y * 0.004) * 0.2);
        const sc = 1 + (d / CS) / L;                    // d 是画布像素，换算回原图
        const wDst = L * sc;
        const xDst = r.dir < 0 ? r.anchor - wDst : r.anchor;
        c.drawImage(img, r.x0, y, L, hs, CHAR.x + xDst * CS, CHAR.y + y * CS, wDst * CS, hs * CS + 0.6);
      }
    }
  }
  function drawCharacter(c, side, t, fx) {
    fx = fx || {};
    if (fx.chroma) { // 色差重影
      const d = fx.chroma;
      c.save(); c.globalAlpha = 0.55;
      c.drawImage(pre["chromaC" + side], CHAR.x - d, CHAR.y - d * 0.3, CHAR.w, CHAR.h);
      c.drawImage(pre["chromaR" + side], CHAR.x + d, CHAR.y + d * 0.3, CHAR.w, CHAR.h);
      c.restore();
    }
    c.drawImage(pre["charCut" + side], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
    drawHairTips(c, side, t);
    const gm = fx.glowMul == null ? 1 : fx.glowMul;
    // 核心：慢呼吸（约 4.5 秒一次）；纹路：同频但晚 0.7 秒，像能量从胸口流向手臂
    const bc = Math.min(1, Math.pow(0.5 + 0.5 * Math.sin(t * 1.4), 1.6) + AUD.bass * 0.55 + AUD.beat * 0.25) * gm;
    const ba = Math.min(1, Math.pow(0.5 + 0.5 * Math.sin(t * 1.4 - 1.0), 1.6) + AUD.bass * 0.35) * gm;
    c.save(); c.globalCompositeOperation = "lighter";
    if (fx.starOther > 0) { // 对方的光闯进来
      const o = side === "A" ? "B" : "A";
      c.globalAlpha = Math.min(1, fx.starOther);
      c.drawImage(pre["bloom" + o], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
      c.drawImage(assets["glow" + o], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
    }
    const G = GLOW[side];
    for (const [k, b] of [["Arm", ba], ["Core", bc]]) {
      const boost = k === "Core" ? 1.15 : 1;
      c.globalCompositeOperation = "source-over";
      c.globalAlpha = G.dim * Math.pow(1 - b, 1.5); c.drawImage(pre["dim" + k + side], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = Math.min(1, (G.wide[0] + G.wide[1] * b) * boost); c.drawImage(pre["bloomW" + k + side], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
      // 表的白线在浅色皮肤上：用正常混合铺一圈淡紫光晕，再把白线压在上面，靠颜色而不是亮度区分
      if (G.normal) c.globalCompositeOperation = "source-over";
      c.globalAlpha = Math.min(1, (G.near[0] + G.near[1] * b) * boost); c.drawImage(pre["bloom" + k + side], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
      c.globalAlpha = Math.min(1, G.core[0] + G.core[1] * b); c.drawImage(pre["glow" + k + side], CHAR.x, CHAR.y, CHAR.w, CHAR.h);
    }
    c.restore();
  }

  /* 碎片粒子：小四芒星、像素碎块、数据短条，缓慢上升、闪烁，偶尔"裂开" */
  const PARTS = [];
  for (let i = 0; i < 70; i++) PARTS.push({
    x: 980 + hash(i * 3.1) * 1060, y0: hash(i * 7.7) * 1000, sp: 8 + hash(i * 1.3) * 22,
    kind: hash(i * 5.5) < 0.3 ? "star" : hash(i * 5.5) < 0.75 ? "chip" : "bar",
    size: 4 + hash(i * 2.2) * 11, ph: hash(i * 9.1) * 6.28, front: hash(i * 4.4) > 0.55, col: hash(i * 6.6),
  });
  function drawParticles(c, side, t, front, g) {
    const pal = PAL[side];
    const cols = side === "A" ? [pal.acc2, pal.acc, "#ffffff"] : [pal.acc, pal.glow, "#ffd2cc"];
    for (let i = 0; i < PARTS.length; i++) {
      const p = PARTS[i]; if (p.front !== front) continue;
      const y = 1000 - ((p.y0 + (t + AUD.lift) * p.sp) % 1050) + 40;           // 从下往上飘
      const x = p.x + Math.sin(t * 0.4 + p.ph) * 18;
      const life = smooth(1040, 900, y) * smooth(60, 220, y);      // 底部淡入、顶部淡出
      const tw = 0.45 + 0.55 * Math.max(0, Math.sin(t * (1.3 + p.col) + p.ph));
      let a = Math.min(1, life * tw * (front ? 1 : 0.7) * (1 + AUD.beat * 0.9 + AUD.level * 0.4));
      if (a < 0.02) continue;
      const jitter = g > 0.05 ? (hash(Math.floor(t * 20) + i) - 0.5) * 40 * g : 0;
      const col = cols[Math.floor(p.col * cols.length)];
      c.globalAlpha = a; c.fillStyle = col;
      const brk = hash(Math.floor(t * 3) + i * 1.7) > 0.88;          // 偶尔裂成两半错开
      if (p.kind === "star") fourStar(c, x + jitter, y, p.size * 1.6, p.size * 0.35, col);
      else if (p.kind === "chip") {
        if (brk) { c.fillRect(x + jitter - 3, y, p.size * 0.5, p.size); c.fillRect(x + jitter + p.size * 0.5 + 3, y + 2, p.size * 0.5, p.size); }
        else c.fillRect(x + jitter, y, p.size, p.size);
      } else {
        c.fillRect(x + jitter, y, p.size * 3.2, 2);
        if (brk) c.fillRect(x + jitter + p.size * 3.6, y, p.size, 2);
      }
    }
    c.globalAlpha = 1;
  }

  /* 技术图纸式标注线 */
  function callout(c, pal, x1, y1, x2, y2, label, sub, align) {
    c.strokeStyle = alpha(pal.text, 0.7); c.lineWidth = 1.5;
    const tail = align === "right" ? -40 : 40;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x2 + tail, y2); c.stroke();
    c.fillStyle = pal.acc; c.beginPath(); c.arc(x1, y1, 5, 0, Math.PI * 2); c.fill();
    c.strokeStyle = pal.acc; c.beginPath(); c.arc(x1, y1, 12, 0, Math.PI * 2); c.stroke();
    const tx = x2 + tail + (align === "right" ? -10 : 10);
    c.textBaseline = "alphabetic"; c.fillStyle = pal.text; c.font = `700 22px ${F_MONO}`;
    tracked(c, label, tx, y2 - 6, 2, align);
    c.fillStyle = pal.acc; c.font = `600 17px ${F_MONO}`;
    tracked(c, sub, tx, y2 + 20, 2, align);
  }
  function drawCallouts(c, side, t) {
    const pal = PAL[side], st = side === "A" ? "STABLE" : "OVERRIDE";
    callout(c, pal, STAR[0], STAR[1], 1890, 205, "CORE // SIGIL-04", `${st} · ${side === "A" ? "98.2" : "13.7"}%`, "left");
    const sh = P(770, 432); callout(c, pal, sh[0], sh[1], 1880, 305, "ARC LINK · L", side === "A" ? "SYNC NOMINAL" : "SIGNAL INVERTED", "left");
    const el = P(445, 735); callout(c, pal, el[0], el[1], 1170, 588, "ARC LINK · R", side === "A" ? "PHASE 0.00" : "PHASE ±?.??", "right");
  }

  /* ---------------- 几何标题 EGO / EGO? ---------------- */
  function drawTitle(c, side, t, fx) {
    fx = fx || {};
    const pal = PAL[side];
    const x0 = 300, y0 = 270, hgt = 230, th = 44;
    c.save();
    // 色差笔画：亮色块偶尔带一点红青错位
    const shift = hash(Math.floor(t * 2.5)) > 0.72 ? (hash(Math.floor(t * 2.5) + 0.3) - 0.5) * 8 : 0;
    function accRect(x, y, w, h) {
      if (shift) { c.fillStyle = alpha(side === "A" ? "#ff4a5a" : "#44ffd8", 0.55); c.fillRect(x - shift, y, w, h); c.fillStyle = alpha("#ffffff", 0.25); c.fillRect(x + shift, y, w, h); }
      c.fillStyle = pal.acc; c.fillRect(x, y, w, h);
    }
    // E：中间那根亮色笔画缓慢伸缩
    c.fillStyle = pal.text;
    c.fillRect(x0, y0, th, hgt); c.fillRect(x0, y0, 150, th); c.fillRect(x0, y0 + hgt - th, 150, th);
    accRect(x0, y0 + hgt / 2 - th / 2, 106 + 18 * (0.5 + 0.5 * Math.sin(t * 0.9)), th);
    // G：横笔和竖钩轻微滑动
    const gx = x0 + 300, gy = y0 + hgt / 2, R = hgt / 2;
    c.fillStyle = pal.text; c.beginPath();
    c.arc(gx, gy, R, Math.PI * 0.2, Math.PI * 1.85); c.arc(gx, gy, R - th, Math.PI * 1.85, Math.PI * 0.2, true); c.closePath(); c.fill();
    const gs = Math.sin(t * 0.7 + 1.2) * 8;
    accRect(gx + 4 + gs, gy - th / 2 + 6, R - 4 - gs, th - 6); accRect(gx + R - th, gy, th, R * (0.62 + 0.12 * (0.5 + 0.5 * Math.sin(t * 0.7 + 1.2))));
    // O：机器人之眼的"对焦扫描"。每 9 秒一轮：
    //   0~0.5s 快速放大并高速旋转 → 0.5~1.9s 保持放大、转速逐渐慢下来 → 1.9~3.2s 慢慢缩回原大小（锁定）→ 其余时间极慢地转
    const ox = gx + 290;
    const FC = 9, fu = t % FC, cyc = Math.floor(t / FC);
    const eo = (x) => 1 - Math.pow(1 - clamp(x), 3);
    let zoom;
    if (fu < 0.5) zoom = 0.16 * eo(fu / 0.5);
    else if (fu < 1.9) zoom = 0.16;
    else if (fu < 3.2) { const k = (fu - 1.9) / 1.3; zoom = 0.16 * (1 - eo(k)) - 0.025 * Math.sin(k * Math.PI) * (k > 0.6 ? 1 : 0); }
    else zoom = 0;
    // 角度 = 慢速底转 + 每轮额外转 1.6 圈（起步快、逐渐慢下来）；把前几轮累计的圈数加上，避免每轮回跳
    const spin = Math.PI * 2 * 1.6, ang = t * 0.08 + (cyc + eo(Math.min(1, fu / 3.0) ** 0.7)) * spin;
    const Rs = R * (1 + zoom), focus = zoom / 0.16;
    c.save(); c.translate(ox, gy); c.rotate(ang);
    c.fillStyle = pal.text; c.beginPath();
    c.arc(0, 0, Rs, 0, Math.PI * 2); c.arc(0, 0, Rs - th, 0, Math.PI * 2, true); c.fill("evenodd");
    c.rotate(-Math.PI / 4); c.fillStyle = pal.bg; c.fillRect(-Rs - 4, -7, Rs * 2 + 8, 14);
    c.restore();
    c.save(); c.translate(ox, gy); c.rotate(-ang * 0.6); // 外圈虚线轨道反向转
    c.setLineDash([6, 12]); c.lineWidth = 2; c.strokeStyle = alpha(pal.acc, 0.35 + 0.35 * focus);
    c.beginPath(); c.arc(0, 0, Rs + 14, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    c.fillStyle = pal.acc; c.fillRect(Rs + 8, -3, 12, 6); c.restore();
    // 锁定框：放大时张开，缩回时四角向内收拢"咬住"目标
    if (focus > 0.02) {
      const bx = Rs + 22 + 22 * focus, L = 22;
      c.strokeStyle = alpha(pal.acc, 0.85 * focus); c.lineWidth = 3;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        c.beginPath(); c.moveTo(ox + sx * bx, gy + sy * (bx - L)); c.lineTo(ox + sx * bx, gy + sy * bx); c.lineTo(ox + sx * (bx - L), gy + sy * bx); c.stroke();
      }
      c.font = `700 14px ${F_MONO}`; c.fillStyle = alpha(pal.acc, focus); c.textBaseline = "alphabetic";
      tracked(c, fu < 1.9 ? "SCANNING" : "LOCK", ox + bx - 4, gy - bx - 8, 3, "right");
    }
    // 中间的星：跟胸口核心同步呼吸
    const sb = Math.min(1.4, Math.pow(0.5 + 0.5 * Math.sin(t * 1.4), 1.6) + AUD.beat * 0.8 + AUD.bass * 0.3);
    fourStar(c, ox, gy, R * (0.36 + 0.1 * sb), R * 0.09, pal.acc);
    if (sb > 0.3) { c.save(); c.globalAlpha = (sb - 0.3) * 0.5; fourStar(c, ox, gy, R * (0.5 + 0.12 * sb), R * 0.11, pal.acc); c.restore(); }
    // ?（只有里）
    // 问号：里统治时常驻（表反攻时会被短暂抹掉）；表统治时只在里入侵的瞬间闪现
    const qShow = side === "B" ? !(fx.qHide > 0 && hash(Math.floor(t * 20)) < fx.qHide) : (fx.qShow > 0 && hash(Math.floor(t * 20) + 0.5) < fx.qShow);
    if (qShow) drawQuestion(c, ox + R + 40, y0, hgt, th, side === "B" ? pal : PAL.B, t);
    // 下方说明
    c.fillStyle = pal.acc; c.fillRect(x0, y0 + hgt + 30, 640, 6);
    c.fillStyle = pal.text; c.fillRect(x0, y0 + hgt + 30, 160 + 120 * (side === "A" ? 1 : 0.4), 6);
    c.font = `700 22px ${F_MONO}`; c.fillStyle = pal.text; c.textBaseline = "alphabetic";
    tracked(c, `UNIT // EGO-04      STATE // ${pal.state}`, x0, y0 + hgt + 72, 3);
    c.fillStyle = pal.textDim; c.font = `600 18px ${F_MONO}`;
    tracked(c, side === "A" ? "PERSONA: PRIMARY · INTEGRITY 98.2% · INTRUSION 0.0%" : "PERSONA: UNKNOWN · INTEGRITY ??.?% · HOST OVERRIDDEN", x0, y0 + hgt + 102, 2);
    c.restore();
  }
  const qCache = {};
  function questionSprites(pal, h) {
    const key = pal.state + h; if (qCache[key]) return qCache[key];
    const w = Math.round(h * 0.62), qc = mk(w, h), q = qc.getContext("2d");
    q.fillStyle = "#fff"; q.font = `700 ${h * 1.28}px ${F_DISP}`; q.textBaseline = "alphabetic"; q.textAlign = "center";
    q.fillText("?", w / 2, h * 0.985);
    return (qCache[key] = { w, h, base: tint(qc, pal.text), a: tint(qc, pal.acc), b: tint(qc, pal === PAL.B ? "#59ffd2" : "#ff4040") });
  }
  function drawQuestion(c, x, y, h, th, pal, t) {
    // 持续花屏的问号：切成横带，各自随机错位 + 色分离，偶尔整条缺失
    const S = questionSprites(pal, h), f = Math.floor(t * 16), bands = 9, bh = h / bands;
    for (let i = 0; i < bands; i++) {
      const off = hash(f * 7 + i) > 0.55 ? (hash(f + i * 3) - 0.5) * 60 : 0;
      if (hash(f * 11 + i) > 0.92) continue;
      const sy = i * bh;
      c.globalAlpha = 0.85;
      c.drawImage(S.b, 0, sy, S.w, bh, x + off - 7, y + sy, S.w, bh);
      c.drawImage(S.a, 0, sy, S.w, bh, x + off + 7, y + sy, S.w, bh);
      c.globalAlpha = 1;
      c.drawImage(S.base, 0, sy, S.w, bh, x + off, y + sy, S.w, bh);
    }
    if (hash(f * 5) > 0.6) { c.fillStyle = alpha(pal.acc, 0.7); c.fillRect(x - 24, y + hash(f) * h, S.w + 48, 3 + hash(f + 1) * 9); }
    if (hash(f * 9) > 0.8) { c.fillStyle = pal.bg; c.fillRect(x + hash(f + 2) * S.w * 0.6, y + hash(f + 4) * h, 30 + hash(f) * 50, 10 + hash(f + 6) * 30); }
  }
  const side2 = (pal) => pal === PAL.B;

  /* ---------------- 左上标题区 + HUD ---------------- */
  function drawMasthead(c, side, t) {
    const pal = PAL[side];
    const lg = pre["logo" + side], lh = 64, lw = lg.width * lh / lg.height;
    c.drawImage(lg, 300, 70, lw, lh);
    c.fillStyle = pal.acc; c.fillRect(300 + lw + 24, 74, 4, 56);
    c.fillStyle = pal.text; c.font = `700 46px ${F_DISP}`; c.textBaseline = "alphabetic";
    tracked(c, "FATE TRIGGER", 300 + lw + 48, 120, 14);
    c.fillStyle = pal.textDim; c.font = `600 17px ${F_MONO}`;
    tracked(c, "FAN-MADE DYNAMIC WALLPAPER // OBSERVATION LOG · 命运扳机", 300, 172, 2);
    // 色卡 + 条形码
    // 色卡：一个"光标"依次扫过，被扫到的色块抬起并变高；条形码缓慢滚动、偶尔刷新
    const sw = [pal.text, pal.acc, pal.glowDim, pal.gold, pal.acc2];
    const cur = (t * 1.2) % (sw.length + 2);
    sw.forEach((s, i) => {
      const k = Math.max(0, 1 - Math.abs(cur - i - 0.5) / 0.9);
      c.fillStyle = s; c.fillRect(300 + i * 30, 192 - 6 * k, 22, 22 + 6 * k);
      if (k > 0.6) { c.fillStyle = s; c.fillRect(300 + i * 30, 220, 22, 3); }
    });
    c.save(); c.beginPath(); c.rect(468, 188, 172, 30); c.clip();
    const seedB = Math.floor(t / 6), scroll = (t * 6) % 40;
    let bx = 470 - scroll;
    for (let i = 0; bx < 650; i++) { const bw = 1 + Math.floor(hash(i * 3.3 + seedB) * 4); c.fillStyle = pal.text; c.fillRect(bx, 192, bw, 22); bx += bw + 2 + Math.floor(hash(i + seedB) * 3); }
    c.restore();
  }
  function drawHUD(c, side, t) {
    const pal = PAL[side], now = env.now();
    // 上下刻度尺
    c.fillStyle = alpha(pal.text, 0.5);
    for (let x = 300; x <= 2520; x += 20) { const L = x % 100 === 0 ? 14 : 6; c.fillRect(x, 24, 1, L); c.fillRect(x, H - 24 - L, 1, L); }
    const sec = now.getSeconds() + now.getMilliseconds() / 1000, cx = 300 + (2220 * sec) / 60;
    c.fillStyle = pal.acc; c.beginPath(); c.moveTo(cx, 44); c.lineTo(cx - 8, 56); c.lineTo(cx + 8, 56); c.closePath(); c.fill();
    c.fillRect(300, H - 20, 2220 * (now.getMinutes() / 60), 3);
    c.font = `600 15px ${F_MONO}`; c.fillStyle = pal.textDim; c.textBaseline = "alphabetic";
    tracked(c, `T+${String(Math.floor(sec)).padStart(2, "0")}s`, cx + 14, 58, 1);
    // 右侧竖排文字
    c.save(); c.translate(2536, 300); c.rotate(Math.PI / 2);
    c.fillStyle = alpha(pal.text, 0.7); c.font = `700 18px ${F_MONO}`;
    tracked(c, `FATE TRIGGER // EGO // ${pal.state} DOMINANT // CH-04`, 0, 0, 6);
    c.restore();
    // 右下角编号
    c.fillStyle = pal.text; c.font = `700 30px ${F_DISP}`;
    tracked(c, "04", 2500, 1360, 4, "right");
    c.font = `700 18px ${F_MONO}`; c.fillStyle = pal.acc;
    tracked(c, side === "A" ? "EGO · FRONT" : "EGO? · REVERSE", 2500, 1392, 5, "right");
  }

  function drawPost(c, side) {
    c.save();
    c.globalAlpha = 0.12; c.fillStyle = c.createPattern(pre.scan, "repeat"); c.fillRect(0, 0, W, H);
    c.globalAlpha = 0.05; c.globalCompositeOperation = "multiply";
    c.fillStyle = c.createPattern(pre.grain, "repeat"); c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
    const g = c.createRadialGradient(W * 0.55, H * 0.5, H * 0.45, W * 0.55, H * 0.5, H * 1.15);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.55)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.restore();
  }

  /* ---------------- 世界 ---------------- */
  function drawWorld(c, side, t, charSide, fx) {
    charSide = charSide || side; fx = fx || {};
    drawBackground(c, side, t);
    TVS.filter((v) => v.depth < 0.5).forEach((v) => drawTV(c, v, side, t));
    drawRing(c, side, t);
    TVS.filter((v) => v.depth >= 0.5).forEach((v) => drawTV(c, v, side, t));
    drawTV(c, SPEC, side, t);
    drawMasthead(c, side, t);
    drawTitle(c, side, t, fx);
    drawTV(c, CLOCK, side, t);
    drawTV(c, CAL, side, t);
    drawTV(c, HERO, side, t);
    drawParticles(c, charSide, t, false, fx.chroma ? fx.chroma / 32 : 0);
    drawCharacter(c, charSide, t, fx);
    drawParticles(c, charSide, t, true, fx.chroma ? fx.chroma / 32 : 0);
    drawCallouts(c, charSide, t);
    drawTV(c, FG, side, t);
    drawHUD(c, side, t);
    drawPost(c, side);
  }

  /* =====================================================================
   * 第2阶段：导演（夺舍状态机）
   * 统治方 ruler 稳定运行；被赶下台的一方（attacker）随机发起"尝试"，
   * 尝试越多越猛，压力满了就"夺舍"：大干扰 → CRT 收缩 → 翻面 → 残余干扰。
   * ===================================================================== */
  const CFG = Object.assign({
    speed: 1,          // 整体时间倍率（演示用，可调大）
    dayStart: 6, nightStart: 18,
    favGap: [8, 22], unfavGap: [25, 70],     // 两次尝试的间隔（秒）
    favNeed: [2, 4], unfavNeed: [4, 7],      // 需要几次尝试才能夺舍
    ambientGap: [5, 12],                     // 统治方自身的微小电子噪声
    glitchScale: 0.6,                        // 干扰期间离屏画面的分辨率比例（省性能）
    freq: 1,                                 // 入侵频率倍率（>1 更频繁）
    audioReact: true,                        // 跟随音乐律动
    beatAttack: false,                       // 强拍时可能触发入侵尝试
  }, env.config || {});
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rndi = (a, b) => Math.floor(rnd(a, b + 1));
  const other = (s) => (s === "A" ? "B" : "A");
  function favored() { const h = env.now().getHours(); return h >= CFG.dayStart && h < CFG.nightStart ? "A" : "B"; }

  const D = {
    ruler: env.initialSide || favored(), clock: 0,
    phase: "calm", t0: 0, dur: 0, S: 0, seed: 1,
    attempts: 0, need: 3, nextAttempt: 0, nextAmbient: 0,
    repairT0: -99, repairS: 0,
  };
  function planNext(first) {
    const attackerFav = other(D.ruler) === favored();
    const gap = (attackerFav ? CFG.favGap : CFG.unfavGap).map((v) => v / Math.max(0.1, CFG.freq));
    if (first) { D.attempts = 0; D.need = rndi(...(attackerFav ? CFG.favNeed : CFG.unfavNeed)); }
    D.nextAttempt = D.clock + rnd(gap[0], gap[1]) * (first ? 0.6 : 1);
  }
  function startAttempt(force) {
    const prog = D.attempts / D.need;
    D.phase = "attempt"; D.t0 = D.clock; D.seed = Math.random() * 1000;
    D.S = clamp(0.22 + 0.55 * prog + rnd(0, 0.28), 0.15, 0.95);
    D.dur = (0.18 + rnd(0, 1.2)) * (0.6 + prog);
    if (force) { D.S = Math.max(D.S, 0.6); D.dur = Math.max(D.dur, 0.9); }
  }
  // 夺舍：约 1.6 秒。里夺权 → 大字 ERROR；表夺回 → 大字 RESTORED
  function startTakeover() { D.phase = "takeover"; D.t0 = D.clock; D.dur = 1.6; D.seed = Math.random() * 1000; D.flipped = false; D.target = other(D.ruler); }
  planNext(true); D.nextAmbient = rnd(...CFG.ambientGap);

  // 每帧推进状态，返回本帧的干扰参数
  // 音乐律动：Wallpaper Engine 每秒约 30 次传来 128 个频谱值（左右声道各 64）
  let gainPeak = 0.1, bassAvg = 0.05, lastBeatT = -99;
  const RAW = new Float32Array(64);
  let feedAge = 99;
  function feedAudio(arr, nowSec) {
    feedAge = 0;
    if (!CFG.audioReact) { AUD.level = AUD.bass = AUD.mid = AUD.high = 0; AUD.spec.fill(0); return; }
    let mx = 0;
    for (let i = 0; i < 64; i++) { const v = (Math.min(1.5, arr[i]) + Math.min(1.5, arr[i + 64])) / 2; RAW[i] = v; if (v > mx) mx = v; }
    gainPeak = Math.max(mx, gainPeak * 0.996);                // 自动增益：按最近的最大音量放大
    const g = 1 / Math.max(0.06, gainPeak);
    let sb = 0, sm = 0, sh = 0, sl = 0;
    for (let i = 0; i < 64; i++) {
      const v = Math.min(1, Math.pow(RAW[i] * g, 0.7) * (1.05 + (i / 64) * 0.9)); // 压缩动态 + 补偿高频（高频能量天然偏小）
      AUD.spec[i] = v > AUD.spec[i] ? v : AUD.spec[i] * 0.8 + v * 0.2; // 快起慢落
      sl += AUD.spec[i]; if (i < 6) sb += AUD.spec[i]; else if (i < 25) sm += AUD.spec[i]; else sh += AUD.spec[i];
    }
    AUD.bass = sb / 6; AUD.mid = sm / 19; AUD.high = sh / 39; AUD.level = mx < 0.004 ? 0 : sl / 64;
    let rb = 0; for (let i = 0; i < 6; i++) rb += RAW[i] * g; rb /= 6;
    bassAvg += (rb - bassAvg) * 0.06;
    if (rb > bassAvg * 1.28 + 0.06 && nowSec - lastBeatT > 0.2) { lastBeatT = nowSec; onBeat(Math.min(1, (rb - bassAvg) / (bassAvg + 0.15))); }
  }
  function audioTick(dt) { // 律动状态随时间衰减（导演每帧调用；宣传片渲染时单独调用）
    AUD.beat *= Math.pow(0.02, dt);                          // 节拍光感约 0.25 秒衰减
    AUD.lift += dt * (AUD.beat * 6 + AUD.level * 1.2);       // 重拍时碎片加速上冲
    feedAge += dt;
    if (feedAge > 0.5) { AUD.level *= 0.9; AUD.bass *= 0.9; AUD.mid *= 0.9; AUD.high *= 0.9; for (let i = 0; i < 64; i++) AUD.spec[i] *= 0.9; } // 没有音频数据时慢慢归零
    for (let i = 0; i < 64; i++) AUD.peak[i] = Math.max(AUD.spec[i], AUD.peak[i] - dt * 0.35);
  }
  let beatFlashT = -99, lastBeatAttack = -99;
  function onBeat(strength) {
    if (!CFG.audioReact) return;
    AUD.beat = Math.max(AUD.beat, clamp(strength));
    if (D.phase !== "calm") return;
    if (strength > 0.7 && D.clock - beatFlashT > 1.2) beatFlashT = D.clock; // 重拍上一下极短的微干扰（最多约 1 秒一次）
    if (CFG.beatAttack && strength > 0.75 && D.clock - lastBeatAttack > 7 && Math.random() < 0.35) {
      lastBeatAttack = D.clock; startAttempt(); D.dur = Math.min(D.dur, 0.6);
    }
  }
  function direct(dt) {
    audioTick(dt);
    D.clock += dt * CFG.speed;
    const c = D.clock, st = { g: 0, altP: 0, altMix: 0, crt: -1, repairY: -1, residual: 0, attacker: other(D.ruler), ruler: D.ruler, seed: D.seed, phase: D.phase };
    if (D.phase === "calm") {
      if (c >= D.nextAttempt) startAttempt();
      else if (c >= D.nextAmbient) { D.phase = "ambient"; D.t0 = c; D.dur = rnd(0.08, 0.22); D.seed = Math.random() * 1000; }
    }
    const u = D.dur ? (c - D.t0) / D.dur : 0;
    if (D.phase === "ambient") {
      if (u >= 1) { D.phase = "calm"; D.nextAmbient = c + rnd(...CFG.ambientGap); }
      else { st.g = 0.07; st.altP = 0; }
    } else if (D.phase === "attempt") {
      if (u >= 1) {
        D.attempts++; D.repairT0 = c; D.repairS = D.S;
        if (D.attempts >= D.need) startTakeover();
        else { D.phase = "calm"; planNext(false); }
      } else {
        const env_ = u < 0.1 ? u / 0.1 : u > 0.8 ? (1 - u) / 0.2 : 1;
        const fl = hash(Math.floor(c * 24) + D.seed) > 0.32 ? 1 : 0.25; // 断续闪烁
        st.g = D.S * env_ * fl; st.altP = 0.2 + 0.55 * D.S; st.altMix = Math.floor(c * 11);
      }
    }
    if (D.phase === "takeover") {
      const tt = c - D.t0;
      st.word = { text: D.target === "B" ? "ERROR" : "RESTORED", side: D.target, a: 0 };
      if (tt < 0.6) { // 冲击：干扰迅速拉满，大字闪入
        const u2 = tt / 0.6; st.g = 0.7 + 0.3 * u2; st.altP = 0.5 + 0.3 * u2; st.altMix = Math.floor(c * 16);
        st.word.a = tt < 0.1 ? 0 : (hash(Math.floor(c * 30)) > 0.25 ? 1 : 0);
      } else if (tt < 0.76) { // 抢夺的一瞬：两个世界整帧来回闪，中途翻面
        st.g = 1; st.altP = 0.6; st.altMix = Math.floor(c * 30); st.swap = hash(Math.floor(c * 30) + D.seed) > 0.5; st.word.a = 1;
        if (tt >= 0.68 && !D.flipped) { D.flipped = true; D.ruler = other(D.ruler); }
      } else if (tt < 1.6) { // 新统治方站稳，残余干扰快速退去
        const k = 1 - (tt - 0.76) / 0.84; st.g = 0.85 * k * k; st.altP = 0.4 * k; st.altMix = Math.floor(c * 12);
        st.word.a = tt < 1.15 ? (hash(Math.floor(c * 24)) > 0.15 ? 1 : 0) : (hash(Math.floor(c * 24)) > 0.6 + (tt - 1.15) ? 0.8 : 0);
      } else { D.phase = "calm"; D.repairT0 = -99; planNext(true); D.nextAmbient = c + rnd(...CFG.ambientGap); st.word = null; }
    }
    if (D.phase === "calm" && D.clock - beatFlashT < 0.08) { st.g = 0.1; st.altP = 0.1; st.altMix = 0; st.seed = beatFlashT * 13; }
    // 修复扫描线：每次尝试被挡下后，从上往下扫一遍
    const rt = c - D.repairT0;
    if (D.phase !== "takeover" && rt >= 0 && rt < 1.1) { st.repairY = (rt / 1.1) * H; st.residual = D.repairS * 0.35 * (1 - rt / 1.1); }
    st.phase = D.phase; st.ruler = D.ruler; st.attacker = other(D.ruler);
    return st;
  }

  /* =====================================================================
   * 干扰合成器：两个世界各画一张离屏图，按切片/方块互相撕开
   * ===================================================================== */
  const off = {};
  function offCanvas(name) {
    let cv = off[name];
    const w = Math.round(canvas.width * CFG.glitchScale), h = Math.round(canvas.height * CFG.glitchScale);
    if (!cv || cv.width !== w || cv.height !== h) cv = off[name] = mk(w, h);
    return cv;
  }
  function camMatrix(c, w) { // 把"虚拟摄像机"套到某块画布上
    const cam = camera || { x: W / 2, y: H / 2, z: 1 }, ks = w / W;
    c.setTransform(ks * cam.z, 0, 0, ks * cam.z, ks * (W / 2 - cam.z * cam.x), ks * (H / 2 - cam.z * cam.y));
  }
  function renderTo(cv, side, t, charSide, fx) {
    const c = cv.getContext("2d");
    camMatrix(c, cv.width);
    drawWorld(c, side, t, charSide, fx);
  }
  const ERR = ["SEGMENT VIOLATION", "HANDSHAKE REFUSED", "ROOT ACCESS: DENIED", "MEMORY OVERWRITE", "IDENTITY CONFLICT", "PERSONA MISMATCH", "CHECKSUM FAILED", "UNAUTHORIZED PROCESS", "SIGIL-04 COLLISION"];

  function composeGlitch(c, base, alt, st, t, g) {
    const sx = base.width / W, f = Math.floor(t * 30), sd = st.seed;
    const atk = PAL[st.attacker];
    // 垂直跳帧
    let vj = 0;
    if (g > 0.55 && hash(f * 1.7 + sd) > 0.72) vj = (hash(f + sd) - 0.5) * 90 * g;
    c.drawImage(base, 0, vj, W, H);
    if (vj) c.drawImage(base, 0, vj > 0 ? vj - H : vj + H, W, H);
    // 横向撕裂切片（部分切片露出另一个世界）
    const n = Math.floor(3 + g * 22);
    for (let i = 0; i < n; i++) {
      const y = hash(f * 13.1 + i * 7.3 + sd) * H, h = (4 + hash(i * 3.7 + f) * 120) * (0.35 + g);
      const dx = (hash(f * 5.3 + i) - 0.5) * 2 * (40 + 260 * g);
      const src = hash(i * 11.9 + f * 0.7 + sd) < st.altP ? alt : base;
      c.drawImage(src, 0, y * sx, base.width, h * sx, dx, y, W, h);
      if (hash(i + f * 2.2) > 0.6) { c.fillStyle = alpha(i % 2 ? atk.acc : "#ffffff", 0.5 * g); c.fillRect(dx, y, W, 2); }
    }
    // 数据块：错位复制 / 另一个世界 / 噪点
    const m = Math.floor(g * 14);
    for (let i = 0; i < m; i++) {
      const bw = 50 + hash(i * 4.1 + f * 0.3 + sd) * 380, bh = 16 + hash(i * 2.9 + f) * 150;
      const x = hash(i * 9.7 + f * 1.3 + sd) * (W - bw), y = hash(i * 5.3 + f * 0.9) * (H - bh);
      const r = hash(i * 1.9 + f * 3.1);
      if (r < st.altP * 0.8) c.drawImage(alt, x * sx, y * sx, bw * sx, bh * sx, x, y, bw, bh);
      else if (r < 0.75) { const x2 = hash(i + f * 7.7) * (W - bw), y2 = hash(i * 2 + f * 5.5) * (H - bh); c.drawImage(base, x2 * sx, y2 * sx, bw * sx, bh * sx, x, y, bw, bh); }
      else {
        c.save(); c.translate(x, y); c.fillStyle = c.createPattern(pre.noise, "repeat"); c.globalAlpha = 0.8; c.fillRect(0, 0, bw, bh);
        c.globalCompositeOperation = "multiply"; c.fillStyle = atk.glow; c.fillRect(0, 0, bw, bh); c.restore();
      }
    }
    // 整屏噪点 + 入侵方颜色闪
    if (g > 0.35) {
      c.save(); c.globalAlpha = (g - 0.35) * 0.35; c.globalCompositeOperation = "screen";
      c.translate(-hash(f) * 200, -hash(f + 1) * 200); c.fillStyle = c.createPattern(pre.noise, "repeat"); c.fillRect(0, 0, W + 200, H + 200); c.restore();
    }
    if (g > 0.75 && hash(f * 3.3 + sd) > 0.8) { c.fillStyle = alpha(atk.glow, 0.18); c.fillRect(0, 0, W, H); }
    // 错误弹窗
    const k = Math.floor(g * 4.5);
    for (let i = 0; i < k; i++) {
      const fr = Math.floor(t * 4) + i * 17, x = 300 + hash(fr + sd) * 1800, y = 120 + hash(fr * 1.3 + sd) * 1100;
      c.fillStyle = alpha(atk.ink, 0.88); c.fillRect(x, y, 430, 74);
      c.fillStyle = atk.acc; c.fillRect(x, y, 430, 18); c.fillRect(x, y, 6, 74);
      c.font = `700 13px ${F_MONO}`; c.fillStyle = atk.ink; c.textBaseline = "top";
      c.fillText(`ERR 0x${Math.floor(hash(fr) * 0xffff).toString(16).toUpperCase().padStart(4, "0")} // ${st.attacker === "A" ? "EGO" : "EGO?"}`, x + 12, y + 3);
      c.font = `700 22px ${F_MONO}`; c.fillStyle = atk.text;
      c.fillText(ERR[Math.floor(hash(fr * 2.1) * ERR.length)], x + 18, y + 32);
    }
  }

  /* 夺舍大字：ERROR（里夺权）/ RESTORED（表夺回），本身也在花屏 */
  const wordCache = {};
  function wordSprite(text, side) {
    const key = text + side; if (wordCache[key]) return wordCache[key];
    const pal = PAL[side], h = 300;
    const tmp = mk(10, 10).getContext("2d"); tmp.font = `700 ${h}px ${F_DISP}`;
    let w = 0; for (const ch of text) w += tmp.measureText(ch).width + 34; w = Math.ceil(w + 40);
    const cv = mk(w, h + 40), c = cv.getContext("2d");
    c.font = `700 ${h}px ${F_DISP}`; c.textBaseline = "alphabetic"; c.fillStyle = "#fff";
    let x = 20; for (const ch of text) { c.fillText(ch, x, h * 0.95); x += c.measureText(ch).width + 34; }
    return (wordCache[key] = { w, h: h + 40, base: tint(cv, pal.text), acc: tint(cv, pal.acc), cy: tint(cv, side === "B" ? "#45ffd4" : "#ff3a46") });
  }
  function drawBigWord(c, word, t) {
    const pal = PAL[word.side], S = wordSprite(word.text, word.side), f = Math.floor(t * 30);
    const cy = 660, bandH = 420, x0 = (W - S.w) / 2, y0 = cy - S.h / 2;
    c.save(); c.globalAlpha = word.a;
    // 警示带
    c.fillStyle = alpha(pal.ink, 0.86); c.fillRect(0, cy - bandH / 2, W, bandH);
    c.fillStyle = pal.acc; c.fillRect(0, cy - bandH / 2, W, 10); c.fillRect(0, cy + bandH / 2 - 10, W, 10);
    for (let x = -60 + (t * 300) % 60; x < W; x += 60) { // 斜纹
      c.beginPath(); c.moveTo(x, cy - bandH / 2 + 10); c.lineTo(x + 24, cy - bandH / 2 + 10); c.lineTo(x + 4, cy - bandH / 2 + 34); c.lineTo(x - 20, cy - bandH / 2 + 34); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(x, cy + bandH / 2 - 34); c.lineTo(x + 24, cy + bandH / 2 - 34); c.lineTo(x + 4, cy + bandH / 2 - 10); c.lineTo(x - 20, cy + bandH / 2 - 10); c.closePath(); c.fill();
    }
    // 大字：横向切片错位 + 色分离
    const bands = 12, bh = S.h / bands;
    for (let i = 0; i < bands; i++) {
      const off = hash(f * 7 + i) > 0.5 ? (hash(f + i * 3) - 0.5) * 140 : 0, sy = i * bh;
      if (hash(f * 13 + i) > 0.94) continue;
      c.drawImage(S.cy, 0, sy, S.w, bh, x0 + off - 14, y0 + sy, S.w, bh);
      c.drawImage(S.acc, 0, sy, S.w, bh, x0 + off + 14, y0 + sy, S.w, bh);
      c.drawImage(word.side === "B" ? S.acc : S.base, 0, sy, S.w, bh, x0 + off, y0 + sy, S.w, bh);
    }
    // 说明行
    c.font = `700 30px ${F_MONO}`; c.fillStyle = pal.text; c.textBaseline = "alphabetic";
    const sub = word.side === "B" ? "PERSONA OVERRIDE  //  EGO? HAS SEIZED CONTROL" : "INTEGRITY RECOVERED  //  EGO PRIMARY PERSONA RESTORED";
    CORRUPT = word.side === "B" ? 0.25 : 0.08; tracked(c, sub, W / 2, cy + bandH / 2 - 52, 6, "center"); CORRUPT = 0;
    c.font = `700 22px ${F_MONO}`; c.fillStyle = pal.acc;
    tracked(c, `0x${Math.floor(hash(f) * 0xffffff).toString(16).toUpperCase().padStart(6, "0")}  ::  ${word.side === "B" ? "FATAL" : "OK"}`, W / 2, cy - bandH / 2 + 70, 6, "center");
    c.restore();
  }

  /* 修复扫描线：线以上已修复，线以下残留轻微撕裂 */
  function composeRepair(c, base, alt, st, t) {
    const y = st.repairY, sx = base.width / W, f = Math.floor(t * 30);
    if (st.residual > 0.01) {
      for (let i = 0; i < 8; i++) {
        const yy = y + hash(f + i * 3.3) * (H - y), hh = 3 + hash(i + f) * 26;
        const dx = (hash(f * 2 + i) - 0.5) * 120 * st.residual;
        c.drawImage(hash(i * 7 + f) < 0.3 ? alt : base, 0, yy * sx, base.width, hh * sx, dx, yy, W, hh);
      }
    }
    const pal = PAL[st.ruler];
    const gr = c.createLinearGradient(0, y - 60, 0, y);
    gr.addColorStop(0, alpha(pal.glow, 0)); gr.addColorStop(1, alpha(pal.glow, 0.14));
    c.fillStyle = gr; c.fillRect(0, y - 60, W, 60);
    c.fillStyle = alpha(pal.acc, 0.8); c.fillRect(0, y, W, 2);
    c.font = `700 14px ${F_MONO}`; c.fillStyle = pal.acc; c.textBaseline = "bottom";
    c.fillText(`>> RESTORING ${st.ruler === "A" ? "EGO" : "EGO?"} :: ${Math.floor((y / H) * 100)}%`, 2200, y - 6);
  }

  /* ---------------- 一帧 ---------------- */
  let lastT = null;
  function frame(t, forced) {
    const dt = lastT == null ? 0 : Math.min(0.1, t - lastT); lastT = t;
    const st = forced || direct(dt);
    const R = st.ruler, A2 = st.attacker;
    CFRAME = Math.floor(t * 15);
    const g = Math.max(st.g, st.residual * 0.5);
    // 人物/背景各自被撕开 → 错配
    const mixMode = st.altMix % 3; // 0: 对方整套 1: 对方背景+本方人物 2: 本方背景+对方人物
    const altBg = mixMode === 2 ? R : A2, altChar = mixMode === 1 ? R : A2;
    const fx = {
      chroma: st.g > 0.12 ? 6 + st.g * 26 : 0,
      starOther: st.g > 0.1 && hash(Math.floor(t * 18) + 0.3) > 0.5 ? st.g * 0.9 : 0,
      glowMul: st.g > 0.1 ? (hash(Math.floor(t * 22)) > 0.4 ? 1 : 0.1) : 1,
      qShow: R === "A" ? st.g * 0.8 : 0, qHide: R === "B" ? st.g * 0.8 : 0,
    };
    ctx.save();
    // 干扰是"屏幕层面"的：两个世界先各自带着摄像机画进离屏图，再在屏幕坐标里撕开
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    {
      if (g <= 0.001 && st.repairY < 0) {
        CORRUPT = 0; camMatrix(ctx, canvas.width); drawWorld(ctx, R, t, R, {}); ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
      } else {
        CORRUPT = Math.min(0.5, st.g * 0.45);
        const base = offCanvas("base"), alt = offCanvas("alt");
        renderTo(base, R, t, R, fx);
        CORRUPT = Math.min(0.8, g);
        renderTo(alt, altBg, t, altChar, { chroma: fx.chroma, qShow: 1 });
        CORRUPT = 0;
        if (st.g > 0.001) st.swap ? composeGlitch(ctx, alt, base, st, t, st.g) : composeGlitch(ctx, base, alt, st, t, st.g);
        else ctx.drawImage(base, 0, 0, W, H);
        if (st.repairY >= 0) composeRepair(ctx, base, alt, st, t);
      }
    }
    if (st.word && st.word.a > 0) drawBigWord(ctx, st.word, t);
    if (env.debug) {
      ctx.fillStyle = "rgba(0,0,0,0.7)"; ctx.fillRect(1900, 1330, 640, 90);
      ctx.fillStyle = "#fff"; ctx.font = `600 18px ${F_MONO}`; ctx.textBaseline = "top";
      ctx.fillText(`ruler ${R}  phase ${st.phase}  g ${st.g.toFixed(2)}`, 1915, 1340);
      ctx.fillText(`attempts ${D.attempts}/${D.need}  next ${(D.nextAttempt - D.clock).toFixed(1)}s  fav ${favored()}`, 1915, 1366);
      ctx.fillText(`speed x${CFG.speed}`, 1915, 1392);
    }
    ctx.restore();
    return st;
  }

  let camera = null;
  prepare();
  return {
    W, H, D, CFG, AUD, PAL,
    frame, step: direct, onBeat,
    setCamera(c) { camera = c; },
    feedAudio, audioTick,
    setAudio(a) { AUD.level = a.level; AUD.bass = a.bass; AUD.mid = a.mid; AUD.high = a.high; },
    render(t, side) { // 静态渲染（测试用）
      ctx.save(); ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
      CORRUPT = 0; drawWorld(ctx, side, t); ctx.restore();
    },
    forceAttempt() { if (D.phase === "calm" || D.phase === "ambient") startAttempt(true); },
    forceTakeover() { if (D.phase !== "takeover") startTakeover(); },
  };
}
if (typeof module !== "undefined") module.exports = EgoWallpaper;
