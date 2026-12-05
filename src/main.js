/* 浏览器 / Wallpaper Engine 入口：加载素材、画布自适应、音效、音乐律动、设置面板、主循环。
 * SRC（内联素材）由 build.py 注入。
 */
(async () => {
  "use strict";
  const load = (s) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = s; });
  const assets = {};
  for (const k in SRC) assets[k] = await load(SRC[k]);

  const canvas = document.getElementById("wp");
  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1280, Math.min(2560, Math.round(Math.max(window.innerWidth, window.innerHeight * 16 / 9) * dpr)));
    canvas.width = w; canvas.height = Math.round(w * 9 / 16);
  }
  fit(); window.addEventListener("resize", fit);

  const Q = new URLSearchParams(location.search);
  const num = (k, d) => (Q.has(k) ? parseFloat(Q.get(k)) : d);
  const wp = EgoWallpaper(canvas, assets, {
    createCanvas: (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; },
    now: () => new Date(),
    debug: Q.has("debug"),
    initialSide: Q.get("side") || undefined,
    config: { speed: num("speed", 1) },
  });
  const sfx = EgoSfx();
  if (Q.has("sfx")) sfx.setEnabled(true);
  window.EGO = wp; window.EGO_SFX = sfx; // 方便在控制台调试

  /* ---------- 跟随音乐律动（Wallpaper Engine 把电脑正在播放的声音频谱传进来；自动增益与节拍检测在核心里） ---------- */
  if (window.wallpaperRegisterAudioListener) {
    window.wallpaperRegisterAudioListener((arr) => wp.feedAudio(arr, performance.now() / 1000));
  }

  /* ---------- Wallpaper Engine 设置面板 ---------- */
  window.wallpaperPropertyListener = {
    applyUserProperties(p) {
      if (p.sfx) sfx.setEnabled(p.sfx.value);
      if (p.sfxvolume) sfx.setVolume(p.sfxvolume.value / 100);
      if (p.audioreact) wp.CFG.audioReact = p.audioreact.value;
      if (p.beatattack) wp.CFG.beatAttack = p.beatattack.value;
      if (p.freq) wp.CFG.freq = p.freq.value / 100;
      if (p.daystart) wp.CFG.dayStart = p.daystart.value;
      if (p.nightstart) wp.CFG.nightStart = p.nightstart.value;
    },
  };

  // 测试按键：A = 立刻发起一次入侵尝试；空格 = 立刻夺舍；S = 开关音效（浏览器里需要先按键才允许出声）
  window.addEventListener("keydown", (e) => {
    sfx.resume();
    if (e.code === "KeyA") wp.forceAttempt();
    if (e.code === "Space") wp.forceTakeover();
    if (e.code === "KeyS") sfx.setEnabled(!sfx.S.enabled);
  });
  window.addEventListener("pointerdown", () => sfx.resume());

  const t0 = performance.now();
  (function loop() {
    const st = wp.frame((performance.now() - t0) / 1000);
    sfx.update(st);
    requestAnimationFrame(loop);
  })();
})();
