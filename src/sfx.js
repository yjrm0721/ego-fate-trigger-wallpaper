/* 夺舍干扰音效：全部用 WebAudio 实时合成，不需要任何音频文件。
 * 由每帧的导演状态驱动：干扰强度 → 噪声/电流声；尝试开始 → 短促电击；修复 → 上扬的扫频；
 * 夺舍 → 低频冲击 + 撕裂；ERROR → 刺耳和弦；RESTORED → 干净的上行琶音。
 */
function EgoSfx() {
  "use strict";
  let ac = null, master, bedGain, bedFilter, buzz, buzzGain, noiseBuf;
  const S = { enabled: false, volume: 0.5 };
  let prev = { phase: "calm", word: null, flipped: false, repair: false }, gSmooth = 0, lastJump = 0;

  function init() {
    if (ac) return true;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // 持续的干扰底噪（强度随画面干扰变化）
    const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    bedFilter = ac.createBiquadFilter(); bedFilter.type = "bandpass"; bedFilter.Q.value = 0.8; bedFilter.frequency.value = 2000;
    bedGain = ac.createGain(); bedGain.gain.value = 0;
    n.connect(bedFilter); bedFilter.connect(bedGain); bedGain.connect(master); n.start();
    // 数据损坏的"电流嗡嗡"：方波随机跳频
    buzz = ac.createOscillator(); buzz.type = "square"; buzz.frequency.value = 120;
    buzzGain = ac.createGain(); buzzGain.gain.value = 0;
    buzz.connect(buzzGain); buzzGain.connect(master); buzz.start();
    return true;
  }
  function env(node, t0, a, peak, d) { node.gain.setValueAtTime(0.0001, t0); node.gain.exponentialRampToValueAtTime(peak, t0 + a); node.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d); }
  function tone(type, f0, f1, dur, peak, delay = 0) {
    const t0 = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    o.connect(g); g.connect(master); env(g, t0, 0.005, peak, dur); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function burst(dur, peak, freq, type = "lowpass") {
    const t0 = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
    s.connect(f); f.connect(g); g.connect(master); env(g, t0, 0.004, peak, dur); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  }

  function update(st) {
    if (!S.enabled || !ac) { prev = { phase: st.phase, word: st.word && st.word.text, flipped: false, repair: st.repairY >= 0 }; return; }
    const now = ac.currentTime;
    master.gain.setTargetAtTime(S.volume * 0.6, now, 0.05);
    gSmooth += (st.g - gSmooth) * 0.35;
    bedGain.gain.setTargetAtTime(Math.pow(gSmooth, 1.4) * 0.5, now, 0.02);
    if (now - lastJump > 0.035) { // 30Hz 左右随机跳一次频率，听起来像数据断续
      lastJump = now;
      bedFilter.frequency.setValueAtTime(400 + Math.random() * 5000, now);
      buzz.frequency.setValueAtTime(60 + Math.random() * (st.g > 0.6 ? 1800 : 600), now);
      buzzGain.gain.setValueAtTime(st.g > 0.2 && Math.random() < st.g ? st.g * 0.12 : 0, now);
    }
    // 事件
    if (st.phase === "attempt" && prev.phase !== "attempt") { tone("sawtooth", 1400, 180, 0.14, 0.18); burst(0.12, 0.25, 3000, "highpass"); }
    const rep = st.repairY >= 0;
    if (rep && !prev.repair) tone("sine", 300, 900, 1.0, 0.05);
    const w = st.word && st.word.a > 0 ? st.word.text : null;
    if (st.phase === "takeover" && prev.phase !== "takeover") {
      burst(0.5, 0.35, 1200);
      if (st.word && st.word.text === "ERROR") { tone("square", 220, 210, 0.6, 0.08); tone("square", 233, 230, 0.6, 0.08); tone("sawtooth", 110, 55, 0.7, 0.12); }
      else { [523, 659, 784, 1046].forEach((f, i) => tone("triangle", f, f, 0.35, 0.09, 0.08 * i)); }
    }
    if (st.swap && !prev.flipped) { tone("sine", 90, 35, 0.6, 0.6); burst(0.25, 0.5, 6000, "highpass"); prev.flipped = true; }
    if (st.phase !== "takeover") prev.flipped = false;
    prev.phase = st.phase; prev.word = w; prev.repair = rep;
  }

  return {
    S, update,
    setEnabled(v) { S.enabled = !!v; if (S.enabled) { init(); if (ac && ac.state === "suspended") ac.resume(); } else if (master) master.gain.setTargetAtTime(0, ac.currentTime, 0.05); },
    setVolume(v) { S.volume = Math.max(0, Math.min(1, v)); },
    resume() { if (ac && ac.state === "suspended") ac.resume(); },
  };
}
