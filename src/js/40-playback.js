// ============================================================
//  Audio graph + transport (play / seek / sync of media elements)
// ============================================================
let AC = null, MASTER = null, MONITOR = null, EXPDEST = null, ANALYSER = null, _vuBuf = null, _vuLvl = 0;
function ensureAudio() {
  if (AC) return AC;
  AC = new (window.AudioContext || window.webkitAudioContext)();
  MASTER = AC.createGain();
  const comp = AC.createDynamicsCompressor();
  comp.threshold.value = -10; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
  MONITOR = AC.createGain();
  MASTER.connect(comp); comp.connect(MONITOR); MONITOR.connect(AC.destination);
  EXPDEST = AC.createMediaStreamDestination(); comp.connect(EXPDEST);
  ANALYSER = AC.createAnalyser(); ANALYSER.fftSize = 512; comp.connect(ANALYSER); _vuBuf = new Uint8Array(ANALYSER.fftSize);
  return AC;
}
function connectEl(el) {
  ensureAudio();
  try { const src = AC.createMediaElementSource(el); const g = AC.createGain(); src.connect(g); g.connect(MASTER); g._src = src; return g; }
  catch (e) { console.warn('connectEl', e); return null; }
}


// ---------- per-clip voice chain (voice changer / enhance voice / reduce noise) ----------
const VOICES = [
  ['orig', 'ต้นฉบับ'], ['sweet', 'หวาน'], ['echo', 'เอคโค่'], ['bass', 'เบสแน่น'], ['high', 'แหลมใส'], ['full', 'เสียงเต็ม'], ['crisp', 'ชัดแจ๋ว'], ['robot', 'หุ่นยนต์'], ['phone', 'โทรศัพท์เก่า'], ['radio', 'วิทยุสื่อสาร'], ['mega', 'โทรโข่ง'], ['dist', 'แตกพร่า'], ['hall', 'ห้องโถง'], ['water', 'ใต้น้ำ'], ['old', 'ยุค 1950']
];
function _bq(type, f, q, gain) { const n = AC.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q != null) n.Q.value = q; if (gain != null) n.gain.value = gain; return n; }
function _dist(k) { const w = AC.createWaveShaper(); const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; c[i] = (1 + k) * x / (1 + k * Math.abs(x)); } w.curve = c; return w; }
function _echo(time, fb, wet) { const i = AC.createGain(), o = AC.createGain(), d = AC.createDelay(1), f = AC.createGain(), w = AC.createGain(); d.delayTime.value = time; f.gain.value = fb; w.gain.value = wet; i.connect(o); i.connect(d); d.connect(f); f.connect(d); d.connect(w); w.connect(o); return { i, o, nodes: [i, o, d, f, w] }; }
function voiceNodes(kind) {   // -> {i, o, nodes[], osc?}
  const seq = list => { for (let k = 0; k < list.length - 1; k++) list[k].connect(list[k + 1]); return { i: list[0], o: list[list.length - 1], nodes: list }; };
  switch (kind) {
    case 'sweet': return seq([_bq('highshelf', 3500, null, 7), _bq('lowshelf', 220, null, -4), _bq('peaking', 2200, 1, 3)]);
    case 'echo': return _echo(.23, .38, .5);
    case 'bass': return seq([_bq('lowshelf', 190, null, 11), _bq('peaking', 90, 1, 4)]);
    case 'high': return seq([_bq('highshelf', 4000, null, 10), _bq('lowshelf', 300, null, -6)]);
    case 'full': return seq([_bq('lowshelf', 250, null, 6), _bq('peaking', 1100, .9, 3)]);
    case 'crisp': return seq([_bq('peaking', 3600, 1.1, 7), _bq('highpass', 90)]);
    case 'robot': { const g = AC.createGain(); g.gain.value = 0; const o = AC.createOscillator(); o.type = 'square'; o.frequency.value = 55; const og = AC.createGain(); og.gain.value = 1; o.connect(og); og.connect(g.gain); o.start(); const r = seq([g, _bq('peaking', 1500, 2, 5)]); r.nodes.push(o, og); r.osc = o; return r; }
    case 'phone': return seq([_bq('highpass', 450), _bq('lowpass', 2800), _dist(2)]);
    case 'radio': return seq([_bq('highpass', 600), _bq('lowpass', 2500), _dist(6), _bq('peaking', 1500, 1.5, 6)]);
    case 'mega': return seq([_bq('bandpass', 1500, .7), _dist(10), _bq('peaking', 2500, 1, 4)]);
    case 'dist': return seq([_dist(40), _bq('lowpass', 6000)]);
    case 'hall': { const a = _echo(.09, .55, .45), b = _echo(.17, .5, .4); a.o.connect(b.i); return { i: a.i, o: b.o, nodes: a.nodes.concat(b.nodes) }; }
    case 'water': return seq([_bq('lowpass', 650, 1.2), _bq('peaking', 400, 1, 4)]);
    case 'old': return seq([_bq('highpass', 300), _bq('lowpass', 3400), _dist(1.5)]);
  }
  return null;
}
function vchainApply(r, it) {
  if (!r || !r.gain || !r.gain._src || !AC) return; const a = it.enh && it.enh.on ? Math.round(it.enh.v ?? 75) : 0; const sig = (it.vfx || 'orig') + '|' + a + '|' + (it.aDn ? 1 : 0);
  if (r.vsig === sig) return; if (r.vsig === undefined && sig === 'orig|0|0') { r.vsig = sig; return; }
  try { r.gain._src.disconnect(); } catch (e) { }
  for (const n of (r.vnodes || [])) { try { n.disconnect(); } catch (e) { } try { n.stop && n.stop(); } catch (e) { } }
  const list = [];
  if (it.aDn) { list.push(_bq('highpass', 120, .7)); list.push(_bq('lowpass', 7500, .7)); list.push(_bq('peaking', 6200, 1, -3)); }
  if (a) { const k = a / 100; list.push(_bq('highpass', 85, .7)); list.push(_bq('peaking', 3000, 1, 5 * k)); list.push(_bq('highshelf', 6000, null, 2.5 * k)); list.push(_bq('lowshelf', 180, null, 2 * k)); }
  const vn = it.vfx && it.vfx !== 'orig' ? voiceNodes(it.vfx) : null; if (vn) { list.push(vn.i); }
  let prev = r.gain._src; const all = [];
  for (const n of list) { prev.connect(n); prev = n; all.push(n); }
  if (vn) { prev = vn.o; for (const n of vn.nodes) all.push(n); }
  prev.connect(r.gain); r.vnodes = all; r.vsig = sig;
}

// audio-item element pool
const APOOL = new Map();
function apoolGet(it) {
  let r = APOOL.get(it.id); if (r) { r.last = performance.now(); return r; }
  const m = MEDIA.get(it.mediaId); if (!m) return null;
  const el = document.createElement('audio'); el.preload = 'auto'; el.src = m.purl || m.url; el.crossOrigin = 'anonymous';
  const gain = connectEl(el);
  r = { el, gain, last: performance.now(), itemId: it.id }; APOOL.set(it.id, r); return r;
}
function apoolRelease(id) { const r = APOOL.get(id); if (!r) return; try { r.el.pause(); r.el.removeAttribute('src'); r.el.load(); r.gain && r.gain.disconnect(); } catch (e) { } APOOL.delete(id); }

// ---------- transport state ----------
const PB = { playing: false, t: 0, t0: 0, wall0: 0, exporting: false, duck: 1, lastTick: 0 };
let PW = 540, PH = 960;
const ASPECTS = [['9:16', 1080, 1920], ['1:1', 1080, 1080], ['4:5', 1080, 1350], ['16:9', 1920, 1080], ['4:3', 1440, 1080]];
function aspectName(w, h) { const a = ASPECTS.find(x => x[1] === w && x[2] === h); return a ? a[0] : w + '×' + h; }
function fitStage() {
  const c = $('#center'), st = $('#stage'); if (!c || !st || !c.clientWidth) return;
  const cs = getComputedStyle(c), w = D.w || 1080, h = D.h || 1920;
  st.style.flex = 'none'; st.style.width = '0px'; st.style.height = '0px';
  const kids = [...c.children].filter(k => k.offsetParent !== null || k === st);
  const gap = parseFloat(cs.rowGap) || 0; let used = gap * (kids.length - 1);
  for (const k of kids) if (k !== st) used += k.offsetHeight;
  const aw = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const ah = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - used;
  const k = Math.max(0, Math.min(aw / w, ah / h));
  st.style.width = Math.floor(w * k) + 'px'; st.style.height = Math.floor(h * k) + 'px';
}
function applyAspect() {
  const w = D.w || 1080, h = D.h || 1920; PW = Math.round(w / 2); PH = Math.round(h / 2);
  for (const id of ['#pv', '#ov']) { const c = $(id); if (c && (c.width !== PW || c.height !== PH)) { c.width = PW; c.height = PH; } }
  const st = $('#stage'); if (st) st.style.aspectRatio = w + ' / ' + h;
  const sel = $('#ratioSel'); if (sel) sel.value = aspectName(w, h);
  const rs = $('#expRes'); if (rs) rs.textContent = w + '×' + h;
  DIRTY = true; if (typeof fitStage === 'function') fitStage();
}
let PCANVAS = null, PCTX = null;
const durEnd = () => Math.max(0.1, projectEnd());

function playGo() { PB.starting = 0; PB.playing = true; PB.t0 = PB.t; PB.wall0 = performance.now(); emit('transport'); }
function prerollReady() {   // every video that is on screen at the playhead (or starts within 0.4 s) has its frame loaded and is not seeking
  const t = PB.t;
  for (const it of D.items) {
    if (it.type !== 'video' || it.hidden || !(t >= it.start - 0.4 && t < it.start + it.dur)) continue;
    const r = POOL.get(it.id); if (!r) return false; const el = r.el; if (el.readyState < 3 || el.seeking) return false;
  }
  return true;
}
// v2.00 iPhone: inside the finger tap, start (muted) and stop the first few video elements so Safari marks them as "allowed to play" for the rest of the preview
function unlockVideos() {
  if (!ONE_AUDIO || PB.exporting) return;
  const list = D.items.filter(it => it.type === 'video' && !it.hidden && it.start + it.dur > PB.t).sort((a, b) => a.start - b.start).slice(0, 5);
  for (const it of list) {
    const el = poolGet(it); if (!el || el._unl) continue; el._unl = 1;
    try { el.muted = true; const p = el.play(); if (p && p.catch) p.catch(() => { }); el.pause(); } catch (e) { }
  }
}
function play() {
  if (PB.playing || PB.starting) return; ensureAudio(); if (AC.state !== 'running') AC.resume();
  try { unlockVideos(); } catch (e) { }
  if (PB.t >= durEnd() - 0.05) PB.t = 0;
  if (PB.exporting) return playGo();
  // pre-roll: get the first frames of all layers decoded and positioned BEFORE the clock starts, otherwise the phone spends the first
  // seconds decoding at 5-12 fps while the playhead already runs (v1.24 recording)
  // v1.71: syncMedia(false) here and in the poll below — syncMedia(true) re-assigned currentTime on every poll, which restarts the seek each time, so "seeking" never ended and play always waited the full 0.9 s cap
  syncMedia(false); if (prerollReady()) return playGo();
  const tok = PB.starting = performance.now() + Math.random(); emit('transport');
  const t0 = performance.now(), poll = () => {
    if (PB.starting !== tok) return;
    syncMedia(false);
    if (prerollReady() || performance.now() - t0 > 900) return playGo();
    setTimeout(poll, 40);
  };
  setTimeout(poll, 40);
}
function pause() {
  if (PB.starting) { PB.starting = 0; emit('transport'); return; }
  if (!PB.playing) return; PB.playing = false;
  for (const r of POOL.values()) { try { r.el.pause(); } catch (e) { } }
  for (const r of APOOL.values()) { try { r.el.pause(); } catch (e) { } }
  emit('transport');
}
function vuUpdate() {
  const bar = $('#vu i'); if (!bar) return; const active = (PB.playing || (SRC.el && SRC.el.paused === false)) && ANALYSER;
  let lvl = 0;
  if (active) { ANALYSER.getByteTimeDomainData(_vuBuf); let pk = 0; for (let i = 0; i < _vuBuf.length; i++) { const v = Math.abs(_vuBuf[i] - 128) / 128; if (v > pk) pk = v; } lvl = Math.min(1, Math.pow(pk, .6)); }
  _vuLvl = lvl > _vuLvl ? lvl : _vuLvl * .86; bar.style.width = (_vuLvl * 100).toFixed(0) + '%';
}
function togglePlay() { if (SRC.m) return srcToggle(); (PB.playing || PB.starting) ? pause() : play(); }

// ---------- source preview (click a file in the media bin -> watch it in real time, like CapCut) ----------
const SRC = { m: null, el: null };
function srcExit() {
  if (!SRC.m) return;
  const el = SRC.el; SRC.m = null; SRC.el = null;
  if (el && el.pause) { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (e) { } }
  const b = $('#srcBadge'); if (b) b.hidden = true; const sk = $('#srcSeek'); if (sk) sk.hidden = true;
  $$('#mediaList .mi.sel').forEach(x => x.classList.remove('sel'));
  $('#tpPlay').textContent = PB.playing ? '⏸' : '▶'; dirty(); if (window.onFrame) window.onFrame();
}
function srcOpen(id) {
  const m = MEDIA.get(id); if (!m) return;
  if (SRC.m && SRC.m.id === id) return;
  if (PB.playing) pause(); srcExit();
  SRC.m = m;
  if (m.type === 'image') { const im = new Image(); im.src = m.url; SRC.el = im; }
  else {
    const el = document.createElement(m.type === 'audio' ? 'audio' : 'video'); el.playsInline = true; el.preload = 'auto'; el.src = m.purl || m.url;
    el.addEventListener('ended', () => { $('#tpPlay').textContent = '▶'; });
    SRC.el = el; el.crossOrigin = 'anonymous'; ensureAudio(); if (AC.state !== 'running') AC.resume(); el.src = m.purl || m.url; connectEl(el); el.play().catch(() => { });
  }
  $$('#mediaList .mi').forEach(x => x.classList.toggle('sel', x.dataset.id === id));
  $('#srcName').textContent = m.name; $('#srcBadge').hidden = false;
  const sk = $('#srcSeek'); sk.hidden = m.type === 'image'; sk.value = 0;
}
function srcToggle() { const el = SRC.el; if (!el || !el.play) return; if (el.paused) { if (el.ended) el.currentTime = 0; el.play().catch(() => { }); } else el.pause(); }
function srcSeekBy(dt) { const el = SRC.el; if (el && el.pause) { el.pause(); el.currentTime = clamp(el.currentTime + dt, 0, el.duration || 1e9); } }
function srcFrame() {
  const el = SRC.el, m = SRC.m; const c = PCTX; c.fillStyle = '#000'; c.fillRect(0, 0, PW, PH);
  const ov = $('#ov'); if (ov) ov.getContext('2d').clearRect(0, 0, ov.width, ov.height);
  let w = el.videoWidth || el.naturalWidth || 0, h = el.videoHeight || el.naturalHeight || 0;
  if (m.type === 'audio') { c.fillStyle = '#2EE6C5'; c.font = '700 160px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('♪', PW / 2, PH / 2); }
  else if (w && h) { const k = Math.min(PW / w, PH / h); const dw = w * k, dh = h * k; try { c.drawImage(el, (PW - dw) / 2, (PH - dh) / 2, dw, dh); } catch (e) { } }
  const dur = m.type === 'image' ? 0 : (el.duration && isFinite(el.duration) ? el.duration : m.duration || 0), cur = el.currentTime || 0;
  $('#tpTime').textContent = fmt(cur) + ' / ' + fmt(dur);
  $('#tpPlay').textContent = (el.paused === false) ? '⏸' : '▶';
  const sk = $('#srcSeek'); if (sk && !sk._drag && dur) sk.value = (cur / dur * 1000) | 0;
}
function seek(t) {
  PB.t = clamp(t, 0, durEnd()); if (PB.playing) { PB.t0 = PB.t; PB.wall0 = performance.now(); }
  syncMedia(true); dirty(); if (window.onFrame) window.onFrame();
}

// effective envelope helpers
function nextOverlap(it) {   // later clip on same track that overlaps our tail via a transition
  let best = null;
  for (const o of D.items) { if (o.track === it.track && o.id !== it.id && o.transIn && o.start > it.start && o.start < it.start + it.dur - 1e-3) { if (!best || o.start < best.start) best = o; } }
  return best;
}
function inMute(it, srcT) { return (it.mutes || []).some(m => srcT >= m.a && srcT < m.b); }
// fade in / out envelope. Ears hear loudness on a log scale, so a straight 0->1 ramp sounds like it is already at full volume after a third of the handle.
// Squared ramp = a fade that audibly lasts as long as the handle on the clip shows.
function fadeEnv(it, lt) {
  let e = 1; if (it.fadeIn) e = Math.min(e, clamp(lt / it.fadeIn, 0, 1)); if (it.fadeOut) e = Math.min(e, clamp((it.dur - lt) / it.fadeOut, 0, 1));
  return e * e;
}
function videoGain(it, t) {
  if (it.hidden || it.muted || trSt(it.track).mute) return 0;
  const m = MEDIA.get(it.mediaId); if (!m || m.hasAudio === false) return 0;
  const lt = t - it.start; let env = 1;
  if (it.transIn && lt < it.transIn.dur) env = Math.min(env, lt / Math.max(.05, it.transIn.dur));
  const nx = nextOverlap(it); if (nx) { const d = it.start + it.dur - nx.start; env = Math.min(env, (it.start + it.dur - t) / Math.max(.05, d)); }
  env = Math.min(env, fadeEnv(it, lt));
  const src = timelineToSrc(it, t); if (inMute(it, src)) return 0;
  return (it.vol ?? 1) * clamp(env, 0, 1) * (it.normalize !== false && m.norm ? m.norm : 1);
}
function isVoice(it, t) {
  if (it.type !== 'video' || it.hidden || it.muted || trSt(it.track).mute) return false;
  const m = MEDIA.get(it.mediaId); if (!m || m.hasAudio === false) return false;
  const src = timelineToSrc(it, t); if (inMute(it, src)) return false;
  if (it.voice && it.voice.length) return it.voice.some(v => src >= v.a - 0.1 && src <= v.b + 0.2);
  return (it.vol ?? 1) > 0.05;
}

function setGain(g, v) { if (!g || !AC) return; try { g.gain.setTargetAtTime(v, AC.currentTime, 0.02); } catch (e) { g.gain.value = v; } }

// iPhone/iPad Safari lets only ONE un-muted video play at a time: starting a second one pauses the first, so two stacked layers
// ping-pong (play/pause every frame, 40–60 ms per tick, video falls behind). Fix: only the loudest active layer stays un-muted.
const ONE_AUDIO = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || (() => { try { return localStorage.getItem('sk_oneaudio') === '1'; } catch (e) { return false; } })();
function syncMedia(force) {
  const t = PB.t;
  const now = performance.now(); const dt = Math.min(.1, (now - (PB.lastTick || now)) / 1000); PB.lastTick = now;
  // --- video ---
  const activeIds = new Set(); let voice = false; let primary = null;
  if (ONE_AUDIO && PB.playing && !PB.exporting) {
    let best = -1; for (const it of D.items) { if (it.type !== 'video' || !(t >= it.start - 1e-6 && t < it.start + it.dur - 1e-6)) continue; const g = videoGain(it, t) + (it.id === (PB.prim || '') ? .02 : 0); if (g > best) { best = g; primary = it.id; } }
    PB.prim = primary;
  }
  for (const it of D.items) {
    if (it.type !== 'video') continue;
    const active = t >= it.start - 1e-6 && t < it.start + it.dur - 1e-6;
    const soon = !active && it.start > t && it.start - t < 1.2 && !PB.exporting ? true : (!active && PB.exporting && it.start > t && it.start - t < 2);
    if (!active && !soon) {
      const r = POOL.get(it.id); if (r && !r.el.paused) r.el.pause(); if (r) setGain(r.gain, 0); continue;
    }
    const el = poolGet(it); if (!el) continue; const r = POOL.get(it.id);
    activeIds.add(it.id); vchainApply(r, it); if (el.preservesPitch === !it.pitchShift === false || true) el.preservesPitch = !it.pitchShift;
    const sp = clamp(it.speed || 1, 0.0625, 16);
    if (el.playbackRate !== sp) el.playbackRate = sp;
    if (soon) {
      if (!r.pre) { r.pre = true; try { el.currentTime = it.in || 0; } catch (e) { } }
      if (!el.paused) el.pause(); setGain(r.gain, 0); continue;
    }
    r.pre = false;
    const target = timelineToSrc(it, t);
    const m = MEDIA.get(it.mediaId); const maxT = (m && m.duration) ? Math.max(0, m.duration - 0.04) : target;
    const tt = Math.min(target, maxT);
    if (ONE_AUDIO && PB.playing && !PB.exporting) { const mu = it.id !== primary || !!r.forceMute; if (el.muted !== mu) el.muted = mu; } else if (el.muted && !r.forceMute) el.muted = false;
    if (PB.playing) {
      if (el.paused && target <= maxT && now - (r.lastPlay || 0) > 350) { r.lastPlay = now; PD.plays = (PD.plays || 0) + 1; el.play().catch(e => { r.playErr = e && e.name; if (e && e.name === 'NotAllowedError' && !r.forceMute) { r.forceMute = 1; el.muted = true; } }); }
      if (Math.abs(el.currentTime - tt) > 0.35 && now - (r.lastSeek || 0) > 1200) { r.lastSeek = now; PD.seeks = (PD.seeks || 0) + 1; try { el.currentTime = tt; } catch (e) { } }
    } else {
      if (!el.paused) el.pause();
      if (force || Math.abs(el.currentTime - tt) > 0.03) { if (el.seeking && !PB.exporting) r.want = tt; else { r.want = null; try { el.currentTime = tt; } catch (e) { } } }
    }
    setGain(r.gain, PB.playing ? videoGain(it, t) : 0);
    if (PB.playing && isVoice(it, t)) voice = true;
  }
  // release far-away elements that are not needed
  for (const [id, r] of POOL) { if (!activeIds.has(id)) { const it = getItem(id); if (!it) poolRelease(id); else if (performance.now() - r.last > 8000 && POOL.size > 4) poolRelease(id); } }
  // --- ducking ---
  const tgt = voice ? D.duckLevel : 1; const tau = tgt < PB.duck ? .08 : .45;
  PB.duck += (tgt - PB.duck) * (1 - Math.exp(-dt / tau));
  // --- audio items ---
  for (const it of D.items) {
    if (it.type !== 'audio') continue;
    const active = t >= it.start - 1e-6 && t < it.start + it.dur - 1e-6;
    const r0 = APOOL.get(it.id);
    if (!active || !PB.playing) { if (r0 && !r0.el.paused) r0.el.pause(); if (r0) setGain(r0.gain, 0); if (!active) continue; if (!PB.playing) continue; }
    const r = apoolGet(it); if (!r) continue; vchainApply(r, it);
    const m = MEDIA.get(it.mediaId); const md = m.duration || 1; const lt = t - it.start;
    let target = (it.in || 0) + lt; const loop = it.loop && md < it.dur + (it.in || 0);
    if (loop) target = target % md;
    r.el.loop = !!loop;
    if (r.el.paused) { if (target < md) r.el.play().catch(() => { }); }
    const diff = Math.abs(r.el.currentTime - target);
    if (diff > 0.3 && (!loop || diff < md - 0.3)) { try { r.el.currentTime = Math.min(target, md - 0.05); } catch (e) { } }
    const env = fadeEnv(it, lt);
    const muteSeg = (it.mutes || []).some(q => lt >= q.a && lt < q.b);
    const g = (muteSeg || trSt(it.track).mute) ? 0 : (it.vol ?? .5) * clamp(env, 0, 1) * (it.duck ? PB.duck : 1);
    setGain(r.gain, g);
  }
  for (const [id] of APOOL) if (!getItem(id)) apoolRelease(id);
}

// ---------- main loop ----------
const PERF = { q: 1, ema: 0, n: 0, lastR: 0, hud: false, shown: 0, frames: 0, t0: 0 };
function perfAdapt(ms, now) {
  PERF.ema = PERF.n ? PERF.ema * .88 + ms * .12 : ms; PERF.n++; PERF.frames++;
  if (PERF.n > 24 && PERF.ema > 42 && PERF.q > .5) { PERF.q = PERF.q > .75 ? .75 : .5; PERF.n = 0; }                  // slow device → lower preview resolution
  else if (PERF.n > 120 && PERF.ema < 14 && PERF.q < 1) { PERF.q = Math.min(1, PERF.q + .25); PERF.n = 0; }              // fast again → raise
  if (PERF.hud && now - PERF.shown > 500) {
    const fps = PERF.frames / Math.max(.001, (now - (PERF.t0 || now)) / 1000); PERF.frames = 0; PERF.t0 = now; PERF.shown = now;
    const e = $('#verTag2'); if (e) e.textContent = `v${APP_VERSION} · ${Math.round(PERF.ema)}ms · ${Math.round(fps)}fps · ${Math.round(PERF.q * 100)}%` + proxyTag();
  }
}
const PD = { vu: 0, sync: 0, ui: 0, tot: 0, tk: 0, rn: 0, lastShow: 0, el: null, last: new Map() };
const _ema = (o, k, v) => { o[k] = o[k] ? o[k] * .9 + v * .1 : v; };
const PHONE_HUD = () => matchMedia('(max-width:820px)').matches;
function perfCompact(now) {
  const e = $('#verTag2'); if (!e) return;
  if (!PB.playing || PB.exporting) { if (PD.cOn) { PD.cOn = false; e.textContent = verText(); } return; }
  if (now - (PD.cShow || 0) < 600) return; const dt = (now - (PD.cShow || now)) / 1000 || 1; PD.cShow = now; PD.cOn = true;
  // v1.83: per-element frame counter (the old single counter read 0 / negative every time the active clip changed) + the state that explains a stall:
  // P = element paused, rs = readyState, ahead = seconds buffered after the playhead, err = last play() rejection, pl/sk = play() and seek calls per second
  let v = '', n = 0, pa = 0, mu = 0, st = '';
  for (const [id, r] of POOL) {
    const it = getItem(id); if (!it || !(PB.t >= it.start - 0.05 && PB.t < it.start + it.dur)) continue; const el = r.el; n++; if (el.paused) pa++; if (el.muted) mu++;
    if (!el._rv && el.requestVideoFrameCallback) { el._rv = 1; el._rvn = 0; const f = () => { el._rvn++; el.requestVideoFrameCallback(f); }; el.requestVideoFrameCallback(f); }
    if (n === 1) {
      const c = el._rvn || 0, same = PD.cEl === el; v = same ? Math.round((c - (PD.cLast || 0)) / dt) + 'f' : '–'; PD.cEl = el; PD.cLast = c;
      const want = clamp(PB.t - it.start + (it.in || 0), 0, 1e6); let ahead = 0; try { const b = el.buffered; for (let q = 0; q < b.length; q++) if (el.currentTime >= b.start(q) - 0.05 && el.currentTime <= b.end(q) + 0.05) ahead = b.end(q) - el.currentTime; } catch (e) { }
      st = `${v} ${(el.currentTime - want).toFixed(1)} rs${el.readyState} a${ahead.toFixed(0)}${el.paused ? ' PAUSED' : ''}${r.playErr ? ' ' + r.playErr : ''}`;
    }
  }
  const pl = Math.round((PD.plays || 0) / dt), sk = Math.round((PD.seeks || 0) / dt); PD.plays = 0; PD.seeks = 0;
  const rr = Math.round((PD.rn - (PD._rn0 || 0)) / dt); PD._rn0 = PD.rn;
  e.textContent = `r${rr}/s ${PERF.ema.toFixed(0)}ms s${PD.sync.toFixed(0)} t${PD.tot.toFixed(0)} v${st} L${n}${pa ? ' P' + pa : ''}${mu ? ' M' + mu : ''} pl${pl} sk${sk} q${Math.round(PERF.q * 100)}${proxyTag()}`;
}
function perfOverlay(now) {
  if (!PERF.hud) { if (PHONE_HUD()) perfCompact(now); if (PD.el) { PD.el.remove(); PD.el = null; } return; }
  if (!PD.el) { const d = document.createElement('div'); d.id = 'perfHud'; d.style.cssText = 'position:fixed;left:6px;top:96px;z-index:99999;background:rgba(0,0,0,.78);color:#8ff;font:11px/1.35 monospace;padding:4px 6px;border-radius:6px;pointer-events:none;white-space:pre'; document.body.appendChild(d); PD.el = d; PD.lastShow = now; PD.tk = 0; PD.rn = 0; }
  if (now - PD.lastShow < 700) return;
  const dt = (now - PD.lastShow) / 1000; PD.lastShow = now;
  const L = [`loop ${Math.round(PD.tk / dt)}/s  render ${Math.round(PD.rn / dt)}/s  q${Math.round(PERF.q * 100)}%`, `ms: render ${PERF.ema.toFixed(0)} sync ${PD.sync.toFixed(0)} vu ${PD.vu.toFixed(0)} ui ${PD.ui.toFixed(0)} tick ${PD.tot.toFixed(0)}`];
  PD.tk = 0; PD.rn = 0; let k = 0;
  for (const [id, r] of POOL) {
    const el = r.el; if (!el || k >= 3) continue; const it0 = getItem(id); if (!it0 || !(PB.t >= it0.start - 0.05 && PB.t < it0.start + it0.dur)) continue; k++;
    if (!el._rv && el.requestVideoFrameCallback) { el._rv = 1; el._rvn = 0; const f = () => { el._rvn++; el.requestVideoFrameCallback(f); }; el.requestVideoFrameCallback(f); }
    const prev = PD.last.get(el) || { n: el._rvn || 0 }; const fps = ((el._rvn || 0) - prev.n) / dt; PD.last.set(el, { n: el._rvn || 0 });
    let q = null; try { q = el.getVideoPlaybackQuality && el.getVideoPlaybackQuality(); } catch (e) { }
    const it = getItem(id), want = it ? clamp(PB.t - it.start + (it.in || 0), 0, 1e6) : 0;
    L.push(`v${k}${el.paused ? ' PAUSED' : ''}${el.muted ? ' M' : ''}${r.playErr ? ' ' + r.playErr : ''} ${el.videoWidth}x${el.videoHeight} ${fps.toFixed(0)}f/s drop ${q ? q.droppedVideoFrames : '?'}/${q ? q.totalVideoFrames : '?'} rs${el.readyState} drift ${(el.currentTime - want).toFixed(2)}`);
  }
  L.push((ONE_AUDIO ? '1audio ' : '') + 'play()/s ' + Math.round((PD.plays || 0) / dt) + ' ' + proxyTag().trim()); PD.plays = 0;
  PD.el.textContent = L.join('\n');
}
function tick() {
  const T0 = performance.now(); PD.tk++;
  vuUpdate(); const T1 = performance.now(); _ema(PD, 'vu', T1 - T0);
  if (PB.playing && !PB.exporting) {
    PB.t = PB.t0 + (performance.now() - PB.wall0) / 1000;
    if (PB.t >= durEnd()) { PB.t = durEnd(); pause(); emit('ended'); }
  }
  if (SRC.m && PB.exporting) srcExit();
  if (SRC.m) { srcFrame(); }
  else if (!PB.exporting) {
    const S0 = performance.now(); syncMedia(false); _ema(PD, 'sync', performance.now() - S0);
    if (PW * 2 !== D.w || PH * 2 !== D.h) applyAspect();
    if (DIRTY || PB.playing) {
      const nowR = performance.now();
      if (!PB.playing || nowR - PERF.lastR >= 30) {   // while playing: preview at most ~30 fps (video is 30 fps anyway) and adaptive resolution
        const q = PB.playing ? PERF.q : 1, rw = Math.round(PW * q), rh = Math.round(PH * q);
        if (PCANVAS.width !== rw || PCANVAS.height !== rh) { PCANVAS.width = rw; PCANVAS.height = rh; }
        BS = 1 / q; const a = performance.now(); SCR.on = true; renderFrame(PCTX, rw, rh, PB.t); SCR.on = false; BS = 1; const ms = performance.now() - a;
        PERF.lastR = nowR; DIRTY = false; PD.rn++; if (PB.playing) perfAdapt(ms, nowR);
      }
      const U0 = performance.now(); if (window.onFrame) window.onFrame(); _ema(PD, 'ui', performance.now() - U0);   // playhead / time move every screen refresh
    }
  }
  const T2 = performance.now(); _ema(PD, 'tot', T2 - T0); perfOverlay(T2);
  requestAnimationFrame(tick);
}

// ---------- audio analysis (peaks / 16 kHz mono PCM / loudness) ----------
// v2.09: the audio analysis keeps its in-flight promise (callers can wait for it), remembers WHY it failed (m.audioErr), and falls back to a real-time capture
// of the <video> element when the file cannot be decoded in one piece (phones run out of memory on big videos / some iPhone .mov files).
function analyzeAudio(m) {
  if (m._aaP) return m._aaP;
  m._aaP = _analyzeAudio(m).finally(() => { m._aaP = null; });
  return m._aaP;
}
function pcmFinish(m, ab) {   // ab: AudioBuffer (any rate)
  const ch = ab.getChannelData(0), N = 1200, step = Math.max(1, Math.floor(ch.length / N)), peaks = new Float32Array(N);
  for (let i = 0; i < N; i++) { let mx = 0; const a = i * step, b = Math.min(ch.length, a + step); for (let j = a; j < b; j += 4) { const v = Math.abs(ch[j]); if (v > mx) mx = v; } peaks[i] = mx; }
  m.peaks = peaks;
}
async function _analyzeAudio(m) {
  try {
    ensureAudio(); m.audioErr = '';
    if (m.file.size > 1.6e9) throw new Error('too big');
    const buf = await m.file.arrayBuffer();
    const ab = await AC.decodeAudioData(buf);
    m.hasAudio = true; if (!m.duration || !isFinite(m.duration)) m.duration = ab.duration;
    pcmFinish(m, ab);
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(ab.duration * 16000)), 16000);
    const s = off.createBufferSource(); s.buffer = ab; s.connect(off.destination); s.start(); const rr = await off.startRendering();
    m.pcm16 = rr.getChannelData(0);
    pcmLoud(m);
  } catch (e) { console.warn('audio analysis failed', m.name, e); m.audioErr = String(e && e.message || e); if (m.hasAudio == null) m.hasAudio = m.type === 'audio' ? true : false; }
  emit('media');
}
function pcmLoud(m) {   // loudness over non-silent windows
  const w = 1600; let acc = 0, cnt = 0;
  for (let i = 0; i + w < m.pcm16.length; i += w) { let e = 0; for (let j = i; j < i + w; j++) e += m.pcm16[j] * m.pcm16[j]; e = Math.sqrt(e / w); if (e > 0.01) { acc += e * e; cnt++; } }
  const rms = cnt ? Math.sqrt(acc / cnt) : 0.1; m.rms = rms; m.norm = clamp(0.12 / Math.max(rms, 0.005), 0.5, 3.5);
}
// plays the clip once (silently) and records its sound at 16 kHz. Needs a tap on the screen on iPhone, so it is started from a button, never in the background.
async function captureAudioRT(m, onProg) {
  ensureAudio(); try { await AC.resume(); } catch (e) { }
  const v = document.createElement('video'); v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.src = m.url;
  await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('load')); setTimeout(() => rej(new Error('timeout')), 20000); });
  const dur = v.duration; if (!isFinite(dur) || dur > 900) throw new Error('clip too long for capture');
  const src = AC.createMediaElementSource(v), sp = AC.createScriptProcessor(4096, 1, 1), g = AC.createGain(); g.gain.value = 0;
  const chunks = []; sp.onaudioprocess = e => { chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
  src.connect(sp); sp.connect(g); g.connect(AC.destination);
  await v.play();
  await new Promise((res, rej) => {
    const t0 = Date.now(); const iv = setInterval(() => { if (onProg) onProg(Math.min(99, Math.round(v.currentTime / dur * 100))); if (Date.now() - t0 > (dur + 15) * 1000) { clearInterval(iv); rej(new Error('capture timeout')); } }, 500);
    v.onended = () => { clearInterval(iv); res(); }; v.onerror = () => { clearInterval(iv); rej(new Error('play error')); };
  });
  try { src.disconnect(); sp.disconnect(); g.disconnect(); } catch (e) { } v.pause(); v.removeAttribute('src'); v.load();
  const n = chunks.reduce((a, c) => a + c.length, 0); if (!n) throw new Error('no audio captured');
  const all = new Float32Array(n); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  const k = AC.sampleRate / 16000, outN = Math.floor(n / k), out = new Float32Array(outN);
  for (let i = 0; i < outN; i++) { const a = Math.floor(i * k), b = Math.min(n, Math.floor((i + 1) * k)); let sum = 0; for (let j = a; j < b; j++) sum += all[j]; out[i] = b > a ? sum / (b - a) : 0; }
  let mx = 0; for (let i = 0; i < outN; i += 8) { const a = Math.abs(out[i]); if (a > mx) mx = a; } if (mx < 0.0005) throw new Error('clip is silent');
  m.pcm16 = out; m.hasAudio = true; m.audioErr = '';
  const N = 1200, step = Math.max(1, Math.floor(outN / N)), peaks = new Float32Array(N);
  for (let i = 0; i < N; i++) { let q = 0; const a = i * step, b = Math.min(outN, a + step); for (let j = a; j < b; j += 2) { const x = Math.abs(out[j]); if (x > q) q = x; } peaks[i] = q; } m.peaks = peaks;
  pcmLoud(m); emit('media'); return true;
}
// called from the AI buttons: waits for a running analysis, retries once, then records the clip in real time. Returns true when m.pcm16 exists.
async function ensurePcm(m) {
  if (!m) return false; if (m.pcm16) return true;
  if (m._aaP) { try { await m._aaP; } catch (e) { } if (m.pcm16) return true; }
  if (m.type === 'audio' || m.type === 'video') {
    if (m.file && !m.audioErr) { await analyzeAudio(m); if (m.pcm16) return true; }
    if (m.url && m.type === 'video') {
      try { toast('วิเคราะห์เสียงแบบเล่นคลิปหนึ่งรอบ (' + fmt(m.duration || 0) + ') — อย่าปิดหน้านี้'); await captureAudioRT(m, p => { try { aiProg('วิเคราะห์เสียง… ' + p + '%', p); } catch (e) { } }); return true; }
      catch (e) { console.warn('captureAudioRT', e); m.audioErr = (m.audioErr ? m.audioErr + ' / ' : '') + String(e && e.message || e); }
    }
  }
  return !!m.pcm16;
}
function noPcmMsg(m) { return 'คลิปนี้ไม่มีเสียง หรือวิเคราะห์เสียงไม่ได้' + (m && m.audioErr ? ' [' + m.audioErr + ']' : ''); }
