// ============================================================
//  AI auto-edit (Kitti-style), built on the AI module (60-ai.js)
//   A) one-click cleanup: silence + filler words (เอ่อ/อืม) + retakes
//   B) auto subtitles from the transcript
//   C) "cut it all for me": many clips -> story concepts -> storyboard -> approve scene by scene -> timeline
// ============================================================

// ---------- shared helpers ----------
const FILLER_RE = /^(?:เอ่อ|เออ|เอ้อ|เอิ่ม|เอิม|เอ๊อ|เอ่อะ|เออะ|อ่า|อ้า|อืม|อึม|อื้ม|หืม|ເອີ|ເອີ່|ເອີ້|ເອິ|ເອີ່ມ|ອືມ|ອື|ອໍ|ອ່າ|ອ້າ|ຮືມ|ອຶມ)+$/;
const stripP = s => String(s || '').replace(/[\s.,!?…"'“”‘’()\-–—ๆ、。]+/g, '');
const isFiller = s => { s = stripP(s); return !!s && FILLER_RE.test(s); };
function mergeRanges(rs, gap = .03) {
  rs = rs.filter(r => r[1] > r[0]).sort((x, y) => x[0] - y[0]); const out = [];
  for (const r of rs) { const l = out[out.length - 1]; if (l && r[0] <= l[1] + gap) l[1] = Math.max(l[1], r[1]); else out.push([r[0], r[1]]); }
  return out;
}
function srcPieces(mediaId, a, b) {   // source range -> timeline pieces [start,end] (handles cuts and speed)
  const out = [];
  for (const it of D.items) {
    if (it.type !== 'video' || it.mediaId !== mediaId) continue;
    const s0 = it.in || 0, s1 = s0 + it.dur * (it.speed || 1), lo = Math.max(a, s0), hi = Math.min(b, s1);
    if (hi - lo > .05) out.push([srcToTimeline(it, lo), srcToTimeline(it, hi)]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}
function ensureOnTimeline(m) { if (!D.items.some(it => it.type === 'video' && it.mediaId === m.id)) addMediaToTimeline(m.id); }
async function ensureTranscript(m) { const t = getTr(m.id); if (t) return t; const lang = $('#aiLang').value, eng = $('#aiEng').value; return transcribe(m, lang, lang === 'lo' ? 'gemini' : eng); }
function withDoc(doc, fn) { const prev = D; D = doc; try { return fn(); } finally { D = prev; } }

// ============================================================
//  A) cleanup
// ============================================================
function findFillers(tr) {
  const out = [];
  if (tr.words && tr.words.length) { tr.words.forEach(w => { if (isFiller(w.text)) out.push({ a: w.a, b: w.b, text: w.text.trim(), approx: false }); }); return out; }
  for (const s of tr.segs) {
    const toks = s.text.split(/[\s,，、]+/).filter(Boolean); if (!toks.length) continue;
    if (toks.every(isFiller)) { out.push({ a: s.a, b: s.b, text: s.text, approx: false }); continue; }
    const L = s.text.length || 1; let pos = 0;
    for (const tk of toks) { const i = s.text.indexOf(tk, pos); if (i < 0) continue; pos = i + tk.length; if (isFiller(tk)) out.push({ a: s.a + (s.b - s.a) * i / L, b: s.a + (s.b - s.a) * (i + tk.length) / L, text: tk, approx: true }); }
  }
  return out;
}
async function findRetakes(m, tr) {
  const txt = await claude({ system: 'You review raw takes of a spoken product video and find false starts, stumbles and repeated takes of the same sentence. Reply with JSON only.', label: 'หาเทคซ้ำ', max_tokens: 1500, estUsd: .03, content: `Phrases ("index: text", ${tr.lang === 'lo' ? 'Lao' : 'Thai'}), in recording order:\n${trText(tr)}\n\nFind phrases that should be DROPPED: incomplete/false starts, stumbles, and earlier attempts when the same sentence is repeated later (keep the best, most complete/fluent take — usually the last). Never drop the only occurrence of an idea. Return {"drop":[{"seg":2,"why":"short reason in Thai"}]}` });
  const j = parseJsonLoose(txt);
  return (j.drop || []).filter(d => tr.segs[d.seg | 0]).map(d => { const s = tr.segs[d.seg | 0]; return { a: snapValley(m, s.a - .03, .15), b: snapValley(m, s.b + .05, .15), text: s.text, why: d.why || '' }; });
}
function aiCleanUI() {
  const m = selMedia(); if (!m) return toast('เลือกคลิปก่อน'); if (!m.pcm16) { toast('กำลังวิเคราะห์เสียง… รอสักครู่แล้วกดอีกครั้ง'); ensurePcm(m).then(ok => toast(ok ? 'วิเคราะห์เสียงเสร็จแล้ว — กดอีกครั้ง' : noPcmMsg(m))); return; }
  const hasC = !!loadKeys().claude;
  aiDlg('ตัดอัตโนมัติ', `<div class="hint">เลือกสิ่งที่จะหา แล้วดูรายการก่อนตัดจริง (ตัดแล้วกด ↶ ย้อนกลับได้)</div>
    <div class="fld chk"><label><input type="checkbox" id="cSil" checked> ช่วงเงียบ</label></div>
    <div class="fld"><label>เงียบนานกว่า (วิ)</label><input id="cMin" type="range" min=".25" max="1.5" step=".05" value=".5"><output>0.5</output></div>
    <div class="fld chk"><label><input type="checkbox" id="cFil" checked> คำอ้ำอึ้ง (เอ่อ อืม…) — ต้องถอดเสียง</label></div>
    <div class="fld chk"><label><input type="checkbox" id="cRet" ${hasC ? 'checked' : 'disabled'}> พูดผิด / พูดซ้ำ (AI) — ต้องใช้ Claude API key</label></div>
    <div class="row"><span class="sp"></span><button class="primary" id="cGo">หาช่วงที่จะตัด</button></div>`, root => {
    $('#cMin', root).oninput = e => { e.target.nextElementSibling.textContent = e.target.value; };
    $('#cGo', root).onclick = () => cleanFind(m, { sil: $('#cSil', root).checked, min: +$('#cMin', root).value, fil: $('#cFil', root).checked, ret: $('#cRet', root).checked });
  });
}
async function cleanFind(m, o) {
  if (AI.busy) return; if (!o.sil && !o.fil && !o.ret) return toast('เลือกอย่างน้อย 1 อย่าง'); AI.busy = true;
  try {
    ensureOnTimeline(m); const rows = [];
    if (o.sil) D.items.filter(it => it.type === 'video' && it.mediaId === m.id).forEach(it => findSilences(m, it.in, it.in + it.dur * (it.speed || 1), o.min, .12).forEach(r => rows.push({ k: 'sil', a: r[0], b: r[1], text: '', on: true })));
    let tr = null; if (o.fil || o.ret) tr = getTr(m.id) || await ensureTranscript(m);
    if (o.fil) findFillers(tr).forEach(f => rows.push({ k: 'fil', a: snapValley(m, f.a - .02, .1), b: snapValley(m, f.b + .03, .1), text: f.text, approx: f.approx, on: !f.approx }));
    if (o.ret) { aiProg('AI กำลังหาเทคที่พูดซ้ำ/พูดผิด…', 60); (await findRetakes(m, tr)).forEach(r => rows.push(Object.assign({ k: 'ret', on: true }, r))); }
    AI.busy = false; cleanShow(m, rows);
  } catch (e) { aiErr(e); }
}
const CLEAN_KIND = { sil: 'เงียบ', fil: 'คำอ้ำอึ้ง', ret: 'พูดซ้ำ' };
function cleanShow(m, rows) {
  rows.sort((x, y) => x.a - y.a); if (!rows.length) return aiDlg('ตัดอัตโนมัติ', '<div class="hint">ไม่พบช่วงที่ควรตัด</div>');
  const body = rows.map((r, i) => `<tr><td><input type="checkbox" data-i="${i}" ${r.on ? 'checked' : ''}></td><td>${CLEAN_KIND[r.k]}${r.approx ? '<br><span class="mini">ตำแหน่งโดยประมาณ</span>' : ''}</td><td style="white-space:nowrap">${fmt(r.a)}–${fmt(r.b)}</td><td>${escN(r.text || '')}${r.why ? `<div class="mini">${escN(r.why)}</div>` : ''}</td></tr>`).join('');
  aiDlg('พบช่วงที่ควรตัด', `<table class="aitbl">${body}</table><div id="cSum" class="hint" style="margin-top:6px"></div><div class="row"><span class="sp"></span><button class="primary" id="cApply">ตัดที่เลือก</button></div>`, root => {
    const picked = () => mergeRanges(rows.filter((r, i) => $(`[data-i="${i}"]`, root).checked).map(r => [r.a, r.b]));
    const sum = () => { const rs = picked(); $('#cSum', root).textContent = `ตัดออก ${rs.length} จุด ลดได้ ${rs.reduce((a, r) => a + r[1] - r[0], 0).toFixed(1)} วินาที`; };
    root.onchange = sum; sum();
    $('#cApply', root).onclick = () => { const n = cutSourceRanges(m.id, picked()); commit('clean'); $('#dlgAi').close(); toast(`ตัดแล้ว ${n} จุด`); };
  });
}

// ============================================================
//  B) subtitles
// ============================================================
function wordPieces(text, lang) {
  try { const sg = new Intl.Segmenter(lang === 'lo' ? 'lo' : 'th', { granularity: 'word' }); const a = [...sg.segment(text)].map(x => x.segment); if (a.length) return a; } catch (e) { }
  const a = text.split(/(\s+)/).filter(Boolean); return a.length ? a : [text];
}
function splitSubText(text, maxC, lang) {
  text = String(text || '').replace(/\s+/g, ' ').trim(); if (text.length <= maxC) return text ? [text] : [];
  const lines = []; let cur = '';
  for (const tk of wordPieces(text, lang)) { if (cur && (cur + tk).trim().length > maxC) { lines.push(cur.trim()); cur = ''; } cur += tk; }
  if (cur.trim()) lines.push(cur.trim());
  if (lines.length > 1 && lines[lines.length - 1].length < maxC * .25 && (lines[lines.length - 2] + lines[lines.length - 1]).length <= maxC * 1.3) lines.splice(-2, 2, (lines[lines.length - 2] + ' ' + lines[lines.length - 1]).trim());
  return lines;
}
function subChunks(tr, maxC) {   // -> [{a,b,text}] in source seconds
  const out = [];
  if (tr.words && tr.words.length) {
    let cur = null; const flush = () => { if (cur && cur.text.trim()) out.push({ a: cur.a, b: cur.b, text: cur.text.trim() }); cur = null; };
    for (const w of tr.words) {
      if (isFiller(w.text)) continue;
      if (cur && (w.a - cur.b > .45 || (cur.text + w.text).trim().length > maxC)) flush();
      if (!cur) cur = { a: w.a, b: w.b, text: '' }; cur.text += w.text; cur.b = w.b;
    }
    flush(); return out;
  }
  for (const s of tr.segs) {
    const clean = s.text.split(/(\s+)/).filter(t => !(t.trim() && isFiller(t))).join('');
    const parts = splitSubText(clean, maxC, tr.lang); if (!parts.length) continue; const tot = parts.reduce((a, p) => a + p.length, 0) || 1; let c = 0;
    parts.forEach(p => { const a = s.a + (s.b - s.a) * c / tot; c += p.length; out.push({ a, b: s.a + (s.b - s.a) * c / tot, text: p }); });
  }
  return out;
}
async function translateLines(lines, to) {
  const out = [];
  for (let i = 0; i < lines.length; i += 80) {
    const part = lines.slice(i, i + 80);
    const txt = await claude({ system: `You translate video subtitle lines into natural spoken ${to}. Keep each line short and in the same order. Reply with JSON only.`, label: 'แปลซับ', max_tokens: 4000, estUsd: .04, content: `Translate these ${part.length} subtitle lines to ${to} (${to === 'Lao' ? 'Lao script' : 'Thai script'}). Return {"t":["..."]} with exactly ${part.length} strings in the same order.\n${part.map((s, k) => `${k}|${s}`).join('\n')}` });
    const j = parseJsonLoose(txt), arr = j.t || j; part.forEach((s, k) => out.push(String((arr && arr[k]) || s)));
  }
  return out;
}
function makeSubItems(mediaId, chunks, styleId, extra) {   // adds text items to the CURRENT doc
  let n = 0;
  for (const c of chunks) {
    const txt = String(c.text || '').trim(); if (!txt) continue;
    for (const [s, e] of srcPieces(mediaId, c.a, c.b)) {
      if (e - s < .3) continue; const dur = Math.max(.4, e - s); const it = mkText(styleId, txt, s, dur, Object.assign({ sub: 1, subOf: mediaId, anim: { in: 'none', out: 'none', d: 0 }, reveal: 0 }, extra || {}));
      it.track = freeTrack('text', it.start, it.dur, 'T2'); addItem(it); n++;
    }
  }
  return n;
}
async function aiSubsUI() {
  const m = selMedia(); if (!m) return toast('เลือกคลิปก่อน'); if (AI.busy) return; AI.busy = true;
  try { ensureOnTimeline(m); const tr = getTr(m.id) || await ensureTranscript(m); AI.busy = false; subsDialog(m, tr); } catch (e) { aiErr(e); }
}
function subsDialog(m, tr) {
  const hasC = !!loadKeys().claude;
  aiDlg('ซับอัตโนมัติ', `<div class="hint">สร้างซับจากเสียงที่ถอดไว้ แล้วดู/แก้ข้อความก่อนใส่เข้าไทม์ไลน์</div>
    <div class="fld"><label>ภาษาซับ</label><select id="sbLang"><option value="orig">ตามที่พูด</option><option value="Lao" ${hasC ? '' : 'disabled'}>แปลเป็นลาว (Claude)</option><option value="Thai" ${hasC ? '' : 'disabled'}>แปลเป็นไทย (Claude)</option></select></div>
    <div class="fld"><label>สไตล์</label><select id="sbStyle">${['sub', 'subbox', 'subGlow', 'clean', 'plain', 'hl'].map(id => `<option value="${id}" ${id === (D.presetSub || 'sub') ? 'selected' : ''}>${esc(TEXT_STYLES.find(s => s.id === id).label)}</option>`).join('')}</select></div>
    <div class="fld"><label>ตัวอักษรต่อซับ</label><input id="sbMax" type="range" min="12" max="40" step="1" value="24"><output>24</output></div>
    <div class="fld chk"><label><input type="checkbox" id="sbRep" checked> แทนที่ซับเดิมของคลิปนี้</label></div>
    <div class="row"><span class="sp"></span><button class="primary" id="sbGo">สร้างซับ</button></div>`, root => {
    $('#sbMax', root).oninput = e => { e.target.nextElementSibling.textContent = e.target.value; };
    $('#sbGo', root).onclick = async () => {
      if (AI.busy) return; AI.busy = true;
      try {
        const lang = $('#sbLang', root).value, style = $('#sbStyle', root).value, rep = $('#sbRep', root).checked; let chunks = subChunks(tr, +$('#sbMax', root).value);
        if (!chunks.length) { AI.busy = false; return aiDlg('ซับอัตโนมัติ', '<div class="hint">ไม่พบข้อความพูดในคลิปนี้</div>'); }
        if (lang !== 'orig') { aiProg('AI กำลังแปลซับ…', 50); const tl = await translateLines(chunks.map(c => c.text), lang); chunks = chunks.map((c, i) => Object.assign({}, c, { text: tl[i] })); }
        AI.busy = false; subsPreview(m, chunks, style, rep);
      } catch (e) { aiErr(e); }
    };
  });
}
function subsPreview(m, chunks, style, rep) {
  const rows = chunks.map((c, i) => `<tr><td style="width:64px;white-space:nowrap">${fmt(c.a)}</td><td><input data-t="${i}" value="${esc(c.text)}" style="width:100%;box-sizing:border-box"></td></tr>`).join('');
  aiDlg('ตรวจซับก่อนใส่', `<div class="hint">${chunks.length} ซับ · แก้ข้อความได้ (ลบข้อความ = ไม่ใส่ซับนั้น)</div><table class="aitbl" translate="no">${rows}</table><div class="row"><span class="sp"></span><button class="primary" id="sbApply">ใส่เข้าไทม์ไลน์</button></div>`, root => {
    $('#sbApply', root).onclick = () => {
      const fin = chunks.map((c, i) => Object.assign({}, c, { text: $(`[data-t="${i}"]`, root).value }));
      if (rep) D.items = D.items.filter(it => !(it.sub && it.subOf === m.id));
      const n = makeSubItems(m.id, fin, style); commit('subs'); $('#dlgAi').close(); toast(n ? `ใส่ซับ ${n} จุดแล้ว` : 'ไม่ได้ใส่ซับ');
    };
  });
}

// ============================================================
//  C) "cut it all for me" — concepts -> storyboard -> approve -> timeline
// ============================================================
const KIT = { clips: [], sel: [], concepts: [], boards: [], brief: '', target: 30, modes: ['full'], footer: true, music: true, takes: true, groups: [], segIdx: new Map() };
// v1.95: subtitle modes — tick several = one finished video per mode (full subtitles / keyword-only like v5.5 / none)
const KIT_MODES = [['none', 'ไม่มีซับ'], ['full', 'ซับเต็ม'], ['key', 'ซับเน้นคีย์เวิร์ด']];
const kitModesHtml = () => `<div class="fld col kmodes"><label>ซับในวิดีโอ (ติ๊กได้หลายแบบ — ได้วิดีโอแยกให้ทุกแบบ)</label><div class="chk">${KIT_MODES.map(([k, t]) => `<label><input type="checkbox" data-mode="${k}" ${KIT.modes.includes(k) ? 'checked' : ''}> ${t}</label>`).join(' ')}</div></div>`;
const kitModesGet = root => KIT_MODES.map(m => m[0]).filter(k => { const el = root.querySelector(`[data-mode="${k}"]`); return el && el.checked; });
const kitModeName = k => T((KIT_MODES.find(m => m[0] === k) || KIT_MODES[1])[1]);
function kitKeySubs(m, tr, kw, sl) {   // keyword-only captions in the v5.5 look: bold white text, key phrase yellow, yellow underline that fades out (adds to the CURRENT doc)
  const blocks = capBlocks(tr, 6, { rows: 1, minDur: 0, kw }); const L = [];
  for (const c of blocks) { const pcs = srcPieces(m.id, c.a, c.b); if (!pcs.length) continue; const [a, b] = pcs[0]; if (b - a < .25) continue; L.push({ c, s: a, dur: Math.max(1.2, b - a) }); }
  L.sort((x, y) => x.s - y.s); L.forEach((q, i) => { const nx = L[i + 1]; if (nx) q.dur = Math.max(.4, Math.min(q.dur, nx.s - q.s - .03)); });
  for (const q of L) {
    const ph = q.c.text.replace(/\n/g, ' ').trim(); if (!ph) continue;
    const it = mkText('sub', '*' + ph + '*', q.s, q.dur, { sub: 1, subOf: m.id, size: Math.round(74 * sl.scale), weight: 900, ay: sl.sub, anim: { in: 'none', out: 'none', d: 0 }, reveal: 0, maxW: sl.maxW }); it.color = '#ffffff'; it.color2 = '#FFD84A';
    it.track = freeTrack('text', q.s, q.dur, 'T2'); addItem(it);
    const ud = Math.max(.3, q.dur - .12), us = mkSticker('underline', q.s + .08, ud, { size: Math.max(80, Math.round(34 * [...ph.replace(/\s/g, '')].length)), color: '#FFD84A', ay: +(sl.sub + .045 * sl.scale).toFixed(3), anim: { in: 'none', out: 'fade', d: .15 } });
    us.track = freeTrack('text', us.start, ud, 'T3'); addItem(us);
  }
}
// ---- v1.67: take analysis (retakes across clips) ----
const takeNorm = s => stripP(s).replace(/[0-9๐-๙໐-໙]/g, '').toLowerCase();
function takeSim(x, y) {   // Dice coefficient on character bigrams (works for Lao/Thai without word breaks)
  x = takeNorm(x); y = takeNorm(y); if (x.length < 5 || y.length < 5) return 0;
  const bg = t => { const m = new Map(); for (let i = 0; i < t.length - 1; i++) { const k = t.substr(i, 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = bg(x), B = bg(y); let n = 0; for (const [k, v] of A) n += Math.min(v, B.get(k) || 0);
  return 2 * n / ((x.length - 1) + (y.length - 1));
}
function kitPrepTakes() {
  const all = [];
  KIT.clips.forEach((c, ci) => {
    const segs = (c.tr && c.tr.segs) || [], e = envelope(c.m), dur = c.m.duration; c.sm = [];
    let med = 0; if (e) { const x = Array.from(e).filter(v => v > 0).sort((p, q) => p - q); med = x[Math.floor(x.length * .6)] || 0; }
    const avg = (t0, t1) => { if (!e) return 0; const i0 = Math.max(0, Math.floor(t0 * 100)), i1 = Math.min(e.length, Math.ceil(t1 * 100)); let q = 0, n = 0; for (let i = i0; i < i1; i++) { q += e[i]; n++; } return n ? q / n : 0; };
    segs.forEach((s, i) => {
      const pv = segs[i - 1], nx = segs[i + 1], lead = +(s.a - (pv ? pv.b : 0)).toFixed(2), tail = +((nx ? nx.a : dur) - s.b).toFixed(2);
      const toks = String(s.text || '').split(/\s+/).filter(Boolean), fill = toks.filter(isFiller).length; let stut = 0; for (let k = 1; k < toks.length; k++) if (toks[k] === toks[k - 1] && toks[k].length <= 4) stut++;
      const qS = !e || avg(s.a - .15, s.a - .03) < med * .35, qE = !e || avg(s.b + .03, s.b + .15) < med * .35, cut = s.b >= dur - .25, d = s.b - s.a;
      const score = 60 + (qS || lead >= .35 ? 10 : -10) + (qE || tail >= .35 ? 10 : -5) - 12 * fill - 15 * stut - (cut ? 25 : 0) - (d < 1.2 ? 15 : 0) - (/\.{2,}|…$/.test(s.text || '') ? 10 : 0);
      const o = { id: c.id + '.' + i, c, ci, i, a: s.a, b: s.b, text: s.text, lead, tail, fill, stut, qS, qE, cut, score: clamp(Math.round(score), 0, 100), grp: '' };
      c.sm.push(o); all.push(o);
    });
  });
  const par = all.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (takeSim(all[i].text, all[j].text) >= .6) par[find(j)] = find(i);
  const gm = new Map(); all.forEach((q, i) => { const r = find(i); if (!gm.has(r)) gm.set(r, []); gm.get(r).push(q); });
  KIT.groups = []; let g = 0;
  for (const mem of gm.values()) if (mem.length > 1) { g++; mem.forEach((q, k) => { q.grp = 'G' + g; q.score = clamp(q.score + Math.min(k, 3) * 3, 0, 100); }); KIT.groups.push({ id: 'G' + g, segs: mem }); }
  KIT.segIdx = new Map(all.map(q => [q.id, q]));
}
const kitSegLine = q => `${q.id} | ${q.a.toFixed(1)}-${q.b.toFixed(1)} | lead ${q.lead}s tail ${q.tail}s | start ${q.qS ? 'clean' : 'noisy'} end ${q.qE ? 'clean' : 'noisy'}${q.cut ? ' CUT-OFF(recording stopped)' : ''} | filler ${q.fill} stutter ${q.stut} | score ${q.score}${q.grp ? ' | ' + q.grp : ''} | ${q.text}`;
function kitGroupText() { return KIT.groups.length ? 'RETAKE GROUPS (the same line spoken more than once — use at most ONE member of each group):\n' + KIT.groups.map(g => g.id + ': ' + g.segs.map(q => `${q.id}(score ${q.score})`).join(', ')).join('\n') : 'No retake groups found.'; }
function kitClipBlocks() {
  const out = [];
  for (const c of KIT.clips) {
    const trTxt = !c.tr ? 'No transcript (no speech).' : (KIT.takes && c.sm ? 'Transcript segments (id | start-end s | silence before/after | start/end cleanliness | fillers | score | retake group | text):\n' + c.sm.map(kitSegLine).join('\n') : 'Transcript phrases (start-end seconds | text):\n' + c.tr.segs.map(s => `${s.a.toFixed(1)}-${s.b.toFixed(1)} | ${s.text}`).join('\n'));
    out.push({ type: 'text', text: `--- CLIP ${c.id} "${c.m.name}" duration ${c.m.duration.toFixed(1)}s, sharpness ${c.sharp}, brightness ${c.bright}. ${trTxt}\nSample frames at 15%, 50%, 85%:` });
    c.frames.forEach(f => out.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.b64 } }));
  }
  return out;
}
function kitClipText() { return KIT.clips.map(c => `${c.id} | ${c.m.name} | ${c.m.duration.toFixed(1)}s | ${c.tr ? (KIT.takes && c.sm ? '\n' + c.sm.map(kitSegLine).join('\n') : c.tr.segs.map(s => `${s.a.toFixed(1)}-${s.b.toFixed(1)} ${s.text}`).join(' / ')) : 'no speech'}`).join('\n'); }
const KIT_TAKE_RULES = 'TAKE RULES (very important): the owner filmed many takes; some lines were re-shot. (1) A scene is built from consecutive transcript segment ids of ONE clip: give "segs":["c1.2","c1.3"] — the editor cuts exactly at their sentence boundaries; never give raw seconds for a scene that has speech (use "a"/"b" only for a b-roll scene with no speech). (2) Choose the BEST take per beat: highest score, complete sentence, start clean and end clean, no filler/stutter, not CUT-OFF, sharp well-lit picture; never use two members of the same retake group, and never repeat a line the viewer already heard. (3) Order the beats like a sales story: hook -> problem -> product -> how-to/dose -> proof -> cta (skip beats the footage does not have). (4) The FIRST scene is the hook and MUST open on the start of a complete, strong sentence with a clean start (never mid-sentence, never a filler like เอ่อ/ເອີ, never right after a cut-off) so the viewer is not dropped into the middle of a thought; if the first line needs context, open with the strongest complete sentence and put the context right after. (5) Also list every retake member you did NOT use in "dropped" with a short Thai reason.';
const KIT_RULES = 'Rules: use only clip ids above; segment start/end are SOURCE seconds and must align with phrase boundaries (never cut a sentence in half); prefer the best complete take, skip stumbles/repeats/dead air; avoid blurry or dark footage unless it is the only take; keep the speaker\'s voice continuous. Overlay text: "line1" short Lao-script text (2-5 words, wrap the key word in *asterisks*), "line2" optional short Lao detail (translate to Lao if the speech is Thai); leave both empty when the scene needs no text.';

function aiKittiUI() {
  const vids = projMedia().filter(m => m.type === 'video'); if (!vids.length) return toast('นำเข้าคลิปวิดีโอก่อน');
  if (!loadKeys().claude) return toast('ต้องใส่ Claude API key ก่อน (⚙ ตั้งค่า)');
  const hasMus = [...MEDIA.values()].some(m => m.type === 'audio' && !m.builtin);
  aiDlg('ให้ AI ตัดให้ทั้งคลิป', `<div class="hint">① เลือกคลิป → ② AI ดูคลิปแล้วเสนอแนวเรื่อง → ③ ตรวจ storyboard ทีละฉาก → ④ ได้คลิปแนวตั้ง 9:16 ลงไทม์ไลน์ (แก้ต่อได้)</div>
    <div class="kclips">${vids.map(m => `<label class="kcl"><input type="checkbox" data-m="${m.id}" checked> <span translate="no">${esc(m.name)}</span> <span class="mini">${fmt(m.duration)}</span></label>`).join('')}</div>
    <div class="fld col"><label>โจทย์ / สิ่งที่อยากได้ (ไม่ใส่ก็ได้)</label><textarea id="kBrief" rows="2" placeholder="เช่น ขายครีมกันแดด เน้นไม่เหนียว"></textarea></div>
    <div class="fld"><label>ความยาวที่ต้องการ</label><select id="kLen"><option value="15">ประมาณ 15 วินาที</option><option value="30" selected>ประมาณ 30 วินาที</option><option value="45">ประมาณ 45 วินาที</option><option value="60">ประมาณ 60 วินาที</option></select></div>
    <div class="fld chk"><label><input type="checkbox" id="kTake" checked> เลือกเทคที่ดีที่สุดจากเทคซ้ำ (ข้ามคลิป เริ่มที่ต้นประโยคเสมอ)</label></div>
    ${kitModesHtml()}
    <div class="fld chk"><label><input type="checkbox" id="kFoot" checked> ใส่ข้อความท้ายจอ</label></div>
    ${hasMus ? '<div class="fld chk"><label><input type="checkbox" id="kMus" checked> ใส่เพลงพื้นหลังที่นำเข้าไว้</label></div>' : ''}
    <div class="row">${KIT.concepts.length ? '<button id="kSkip">▶ ใช้ผลเดิม (ไม่เสียเงิน)</button>' : ''}<span class="sp"></span><button class="primary" id="kGo">ให้ AI ดูคลิป</button></div>`, root => {
    if (KIT.sel.length) {   // v1.94: coming back to this page keeps what was chosen before
      root.querySelectorAll('[data-m]').forEach(x => { x.checked = KIT.sel.includes(x.dataset.m); });
      $('#kBrief', root).value = KIT.brief || ''; $('#kLen', root).value = String(KIT.target); $('#kTake', root).checked = KIT.takes; $('#kFoot', root).checked = KIT.footer; if ($('#kMus', root)) $('#kMus', root).checked = KIT.music;
    }
    if ($('#kSkip', root)) $('#kSkip', root).onclick = () => KIT.boards.length ? kitShowBoards() : kitShowConcepts();
    $('#kGo', root).onclick = () => {
      const ids = [...root.querySelectorAll('[data-m]')].filter(x => x.checked).map(x => x.dataset.m); if (!ids.length) return toast('เลือกคลิปก่อน');
      const modes = kitModesGet(root); if (!modes.length) return toast('เลือกซับอย่างน้อย 1 แบบ');
      Object.assign(KIT, { brief: $('#kBrief', root).value.trim(), target: +$('#kLen', root).value, takes: $('#kTake', root).checked, modes, footer: $('#kFoot', root).checked, music: !!($('#kMus', root) && $('#kMus', root).checked) });
      KIT.sel = ids.slice(0, 24); kitAnalyze(KIT.sel);
    };
  });
}
async function kitFindFaces(clips) {   // v1.98: where is the person's head in each clip (cached per file, so asked only once)
  const cache = loadFaces(), todo = clips.filter(c => !cache[c.m.id] && c.frames && c.frames.length);
  if (todo.length) {
    const content = [{ type: 'text', text: 'Each clip below is a vertical video shown as 3 sample frames. For EACH clip give the vertical position of the main person\'s head: "top" = top of the hair, "bottom" = the chin, both as a fraction of the frame height (0 = top edge, 1 = bottom edge), covering the head in ALL three frames (smallest top, largest bottom). If nobody is visible use null for both. Return ONLY JSON: [{"clip":"c1","top":0.2,"bottom":0.45}]' }];
    todo.forEach(c => { content.push({ type: 'text', text: '--- CLIP ' + c.id }); c.frames.forEach(f => content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.b64 } })); });
    const arr = parseJsonLoose(await claude({ system: 'You locate the main person\'s head in video frames. Reply with JSON only.', content, max_tokens: 1500, label: 'หาตำแหน่งหน้าคน', estUsd: .05 }));
    (Array.isArray(arr) ? arr : []).forEach(r => { const c = todo.find(x => x.id === r.clip), t = +r.top, b = +r.bottom; if (c && Number.isFinite(t) && Number.isFinite(b) && b > t && t >= 0 && b <= 1) cache[c.m.id] = { t: +t.toFixed(3), b: +b.toFixed(3), v: 1 }; });
    saveFaces(cache);
  }
  clips.forEach(c => { c.face = cache[c.m.id] || null; });
}
async function kitAnalyze(ids) {
  if (AI.busy) return; AI.busy = true;
  try {
    const lang = $('#aiLang').value, eng = $('#aiEng').value; KIT.clips = []; KIT.concepts = []; KIT.boards = [];
    for (let i = 0; i < ids.length; i++) {
      const m = MEDIA.get(ids[i]); if (!m) continue; let tr = getTr(m.id);
      if (!tr && m.pcm16) { try { aiProg(`ถอดเสียงคลิป ${i + 1}/${ids.length}: ${m.name}`, 5 + 35 * i / ids.length); tr = await transcribe(m, lang, lang === 'lo' ? 'gemini' : eng); } catch (e) { if (/งบ|API key/.test(e.message)) throw e; console.warn(e); } }
      aiProg(`กำลังดูภาพคลิป ${i + 1}/${ids.length}`, 40 + 25 * i / ids.length); const frames = [];
      for (const q of [.15, .5, .85]) { const c = await grabFrame(m, m.duration * q, 288); const a = analyzePixels(c); frames.push({ b64: c.toDataURL('image/jpeg', .6).split(',')[1], a }); }
      KIT.clips.push({ id: 'c' + (KIT.clips.length + 1), m, tr, frames, sharp: Math.round(frames.reduce((s, f) => s + f.a.sharp, 0) / 3), bright: +(frames.reduce((s, f) => s + f.a.mean, 0) / 3).toFixed(2) });
    }
    aiProg('AI กำลังหาตำแหน่งหน้าคนในคลิป…', 68); try { await kitFindFaces(KIT.clips); } catch (e) { console.warn(e); }
    KIT.groups = []; KIT.segIdx = new Map(); if (KIT.takes) { aiProg('กำลังเทียบเทคซ้ำข้ามคลิป…', 70); kitPrepTakes(); }
    aiProg('AI กำลังคิดแนวเรื่อง…', 75);
    const content = [{ type: 'text', text: `You plan short vertical (9:16) videos for a Lao online shop (cosmetics/supplements) from the raw clips below. ${KIT.brief ? 'Owner brief: ' + KIT.brief + '\n' : ''}Target length about ${KIT.target} seconds each.` }, ...kitClipBlocks(),
      { type: 'text', text: (KIT.takes && KIT.groups.length ? kitGroupText() + '\n' : '') + 'Task: propose EXACTLY 3 clearly different story angles (concepts) that are realistic with THIS footage (e.g. hook-first, problem->solution, proof/result, offer-focused). For each: "name" short Thai name, "pitch" 1-2 Thai sentences describing what the viewer sees and hears, "hook" the opening hook in Thai. Return ONLY JSON: {"concepts":[{"name":"","pitch":"","hook":""}]}' }];
    const txt = await claude({ system: 'You are an expert short-form video editor and storyteller. Reply with JSON only.', content, max_tokens: 2500, useStyle: true, label: 'แนวเรื่อง', estUsd: .1 });
    KIT.concepts = (parseJsonLoose(txt).concepts || []).slice(0, 4).map(c => ({ name: String(c.name || ''), pitch: String(c.pitch || ''), hook: String(c.hook || '') })).filter(c => c.name || c.pitch);
    AI.busy = false; kitShowConcepts();
  } catch (e) { aiErr(e); }
}
function kitShowConcepts() {
  if (!KIT.concepts.length) return aiDlg('แนวเรื่อง', '<div class="hint">AI ไม่ได้ส่งแนวเรื่องที่ใช้ได้กลับมา ลองใหม่อีกครั้ง</div>');
  const sheet = KIT.clips.map(c => `<div class="kc"><img src="data:image/jpeg;base64,${c.frames[1].b64}"><div class="kn" translate="no">${esc(c.m.name)}</div><div>${fmt(c.m.duration)}${c.tr ? ' · 🎤' : ''}</div></div>`).join('');
  const cards = KIT.concepts.map((c, i) => `<label class="vcard"><input type="checkbox" data-c="${i}" ${i === 0 ? 'checked' : ''}><div class="vt"><b translate="no">${i + 1}. ${esc(c.name)}</b><div class="hint" translate="no">${esc(c.pitch)}</div>${c.hook ? `<div class="mini" translate="no">🎣 ${esc(c.hook)}</div>` : ''}</div></label>`).join('');
  aiDlg('เลือกแนวเรื่อง', `<div class="hint">AI ดูคลิปทั้งหมดแล้ว — เลือกได้มากกว่า 1 แนว แต่ละแนวจะเป็น 1 คลิป</div><div class="ksheet">${sheet}</div>${cards}<div class="row"><button id="kBack">◀ กลับ</button>${KIT.boards.length ? '<button id="kToBoards">▶ ไป storyboard เดิม (ไม่เสียเงิน)</button>' : ''}<span class="sp"></span><button class="primary" id="kNext">ต่อ: สร้าง storyboard</button></div>`, root => {
    $('#kBack', root).onclick = () => aiKittiUI(); if ($('#kToBoards', root)) $('#kToBoards', root).onclick = () => kitShowBoards();
    $('#kNext', root).onclick = () => { const sel = [...root.querySelectorAll('[data-c]')].filter(x => x.checked).map(x => +x.dataset.c); if (!sel.length) return toast('เลือกอย่างน้อย 1 แนว'); kitMakeBoards(sel); };
  });
}
function kitScene(s) {
  let c = KIT.clips.find(x => x.id === s.clip);
  let segs = (Array.isArray(s.segs) ? s.segs : []).map(id => KIT.segIdx.get(String(id))).filter(Boolean);
  if (segs.length) { c = segs[0].c; segs = segs.filter(q => q.c === c).sort((p, q) => p.i - q.i); }
  if (!c) return null;
  const m = c.m; let a, b, warn = '', segIds = [];
  if (segs.length) {   // v1.67: cut exactly on the sentence boundaries, then settle in the nearest silence
    segIds = segs.map(q => q.id); a = clamp(snapValley(m, segs[0].a - .04, .22), 0, m.duration); b = clamp(snapValley(m, segs[segs.length - 1].b + .04, .22), 0, m.duration);
    if (a > segs[0].a + .15) a = Math.max(0, segs[0].a - .04); if (b < segs[segs.length - 1].b - .15) b = Math.min(m.duration, segs[segs.length - 1].b + .04);
    if (segs[0].fill || isFiller(segs[0].text)) warn = 'เริ่มด้วยคำเอ่อ/อืม'; else if (!segs[0].qS && segs[0].lead < .35) warn = 'ต้นประโยคอาจติดเสียงก่อนหน้า'; else if (segs[segs.length - 1].cut) warn = 'จบแบบถูกตัด (กดหยุดอัด)';
  } else {
    a = clamp(snapValley(m, toSec(s.a), .2), 0, m.duration); b = clamp(snapValley(m, toSec(s.b), .2), 0, m.duration); if (b - a < .3) { a = clamp(toSec(s.a), 0, m.duration); b = clamp(toSec(s.b), 0, m.duration); }
    if (KIT.takes && c.tr && c.sm) { const st = c.sm.find(q => a > q.a + .3 && a < q.b - .3); if (st) { a = clamp(st.a - .04, 0, m.duration); warn = 'ปรับให้เริ่มที่ต้นประโยค'; } const en = c.sm.find(q => b > q.a + .3 && b < q.b - .3); if (en) { b = clamp(en.b + .04, 0, m.duration); warn = warn || 'ปรับให้จบที่ท้ายประโยค'; } }
  }
  if (b - a < .3) return null;
  return { id: uid(), role: String(s.role || ''), c, m, a, b, line1: String(s.line1 || ''), line2: String(s.line2 || ''), why: String(s.why || ''), segIds, warn, grp: segs.map(q => q.grp).filter(Boolean).join(','), score: segs.length ? Math.round(segs.reduce((x, q) => x + q.score, 0) / segs.length) : 0, status: 'pending', thumb: '' };
}
async function kitMakeBoards(sel) {
  if (AI.busy) return; AI.busy = true;
  try {
    KIT.boards = [];
    for (let k = 0; k < sel.length; k++) {
      const cc = KIT.concepts[sel[k]]; aiProg(`AI กำลังเขียน storyboard ${k + 1}/${sel.length}: ${cc.name}`, 10 + 80 * k / sel.length);
      const content = [{ type: 'text', text: `You build a storyboard for ONE short vertical (9:16) product video for a Lao online shop (cosmetics/supplements) from the raw clips below. ${KIT.brief ? 'Owner brief: ' + KIT.brief + '\n' : ''}Target length about ${KIT.target} seconds in total.` }, ...kitClipBlocks(),
        { type: 'text', text: `Chosen concept: ${JSON.stringify(cc)}\nTask: write a storyboard of 3-6 scenes in playing order that tells this concept and totals about ${KIT.target}s. Each scene = one continuous piece of ONE clip. ${KIT_RULES}${KIT.takes ? '\n' + KIT_TAKE_RULES + '\n' + kitGroupText() : ''}\nReturn ONLY JSON: ${KIT.takes ? '{"scenes":[{"role":"hook|problem|product|howto|proof|offer|cta","clip":"c1","segs":["c1.2"],"line1":"","line2":"","why":"1 short Thai sentence: why this take"}],"dropped":[{"seg":"c1.1","reason":"short Thai reason"}]}' : '{"scenes":[{"role":"hook|problem|product|proof|offer|cta","clip":"c1","a":0.0,"b":3.2,"line1":"","line2":"","why":"1 short Thai sentence"}]}'}` }];
      const txt = await claude({ system: 'You are an expert short-form video editor producing storyboards as edit decision lists. Reply with JSON only.', content, max_tokens: 4500, useStyle: true, label: 'storyboard', estUsd: .1 });
      const pj = parseJsonLoose(txt); const scenes = (pj.scenes || []).map(kitScene).filter(Boolean);
      const used = new Set(scenes.flatMap(x => x.segIds)), dropped = (pj.dropped || []).map(d => ({ q: KIT.segIdx.get(String(d.seg)), reason: String(d.reason || '') })).filter(d => d.q && !used.has(d.q.id));
      const seenG = new Map(); scenes.forEach(x => { (x.grp || '').split(',').filter(Boolean).forEach(g => { if (seenG.has(g)) x.warn = x.warn || 'เทคซ้ำกับฉากก่อนหน้า'; else seenG.set(g, 1); }); });
      if (scenes[0] && KIT.takes && !scenes[0].warn && scenes[0].segIds.length === 0) scenes[0].warn = 'ฉากเปิดไม่มีเสียงพูด — ตรวจว่าเปิดเรื่องพอไหม';
      KIT.boards.push({ concept: cc, scenes, dropped });
    }
    const all = KIT.boards.flatMap(b => b.scenes); for (let i = 0; i < all.length; i++) { aiProg(`กำลังทำภาพตัวอย่างฉาก ${i + 1}/${all.length}`, 92); try { const c = await grabFrame(all[i].m, all[i].a + .2, 120); all[i].thumb = c.toDataURL('image/jpeg', .55); } catch (e) { } }
    AI.busy = false; kitShowBoards();
  } catch (e) { aiErr(e); }
}
function kitSceneHtml(sc) {
  const segs = sc.c.tr ? sc.c.tr.segs.filter(s => Math.min(s.b, sc.b) - Math.max(s.a, sc.a) > .25).map(s => s.text).join(' ') : '';
  return `<img src="${sc.thumb || ''}" alt=""><div class="kb"><div><span class="chip">${esc(sc.role || 'scene')}</span> <span class="mini" translate="no">${esc(sc.m.name)} · ${fmt(sc.a)}–${fmt(sc.b)} (${(sc.b - sc.a).toFixed(1)}s)</span>${sc.score ? ` <span class="mini">· ${T('เทคนี้คะแนน')} ${sc.score}${sc.grp ? ' · ' + T('มีเทคซ้ำ') : ''}</span>` : ''}</div>${sc.warn ? `<div class="kt" style="color:#e8a33d">⚠ ${esc(T(sc.warn))}</div>` : ''}${segs ? `<div class="kt" translate="no">🎤 ${esc(segs)}</div>` : ''}${sc.why ? `<div class="kt" translate="no">${esc(sc.why)}</div>` : ''}
    <textarea data-k="txt" rows="2" placeholder="(ไม่มีข้อความบนจอ)">${esc(sc.line1 + (sc.line2 ? '\n' + sc.line2 : ''))}</textarea>
    <div class="krow"><button data-k="ok" class="primary">✓ ผ่าน</button><button data-k="rev">✎ แก้</button><button data-k="drop">✕ ตัดฉากนี้ทิ้ง</button></div>
    <div class="krev"><input data-k="note" placeholder="บอกสิ่งที่อยากแก้ เช่น ตัดสั้นลง / ใช้ช็อตอื่น"><button data-k="send">ส่ง</button></div></div>`;
}
function kitShowBoards() {
  if (!KIT.boards.length || !KIT.boards.some(b => b.scenes.length)) return aiDlg('Storyboard', '<div class="hint">AI ไม่ได้ส่งฉากที่ใช้ได้กลับมา ลองใหม่อีกครั้ง</div>');
  const hasMus = [...MEDIA.values()].some(m => m.type === 'audio' && !m.builtin);
  const html = KIT.boards.map((b, bi) => `<div class="aicard"><h4 translate="no">${bi + 1}. ${esc(b.concept.name)}</h4><div class="mini" translate="no">${esc(b.concept.pitch)}</div><div data-board="${bi}">${b.scenes.map((s, si) => `<div class="kscene" data-s="${si}">${kitSceneHtml(s)}</div>`).join('')}</div>${b.dropped && b.dropped.length ? `<details class="mini"><summary>${T('เทคที่ไม่ได้ใช้')} (${b.dropped.length})</summary>${b.dropped.map(d => `<div translate="no">✕ ${esc(d.q.c.m.name)} ${fmt(d.q.a)}–${fmt(d.q.b)} · ${esc(d.q.text)}${d.reason ? ' — ' + esc(d.reason) : ''}</div>`).join('')}</details>` : ''}<div class="row"><span class="sp"></span><button data-allok="${bi}">ผ่านทั้งหมดของแนวนี้</button></div></div>`).join('');
  aiDlg('ตรวจ storyboard ทีละฉาก', `<div class="hint">กด ✓ ผ่าน ฉากที่ใช้ได้ · ไม่ผ่านให้กด ✎ แก้ แล้วพิมพ์บอก · ผ่านครบทุกฉากแล้วจึงสร้างคลิปได้</div>${html}${kitModesHtml()}<div class="fld col"><label>ปลายทางวิดีโอ (กำหนดโซนที่ Facebook บัง)</label><select id="kDest"><option value="post">โพสต์ปกติ (Reels)</option><option value="ad">โฆษณา</option>${loadSafe().mode === 'custom' ? '<option value="custom">กำหนดเอง</option>' : ''}</select></div><div id="kCount" class="hint"></div><div class="fld chk"><label><input type="checkbox" id="kFoot2"> ใส่ข้อความท้ายจอ</label></div>${hasMus ? '<div class="fld chk"><label><input type="checkbox" id="kMus2"> ใส่เพลงพื้นหลังที่นำเข้าไว้</label></div>' : ''}<div id="kSum" class="hint"></div><div class="row"><button id="kBack">◀ กลับ</button><button id="kAllOk">✓ ผ่านทุกฉากที่เหลือ</button><span class="sp"></span><button class="primary" id="kBuild">สร้างคลิป</button></div>`, root => {
    $('#kDest', root).value = loadSafe().mode; $('#kFoot2', root).checked = KIT.footer; if ($('#kMus2', root)) $('#kMus2', root).checked = KIT.music;
    $('#kBack', root).onclick = () => kitShowConcepts();
    const upd = () => { const pend = KIT.boards.reduce((a, b) => a + b.scenes.filter(s => s.status === 'pending').length, 0), kept = KIT.boards.reduce((a, b) => a + b.scenes.filter(s => s.status !== 'drop').length, 0); $('#kCount', root).textContent = T('จำนวนวิดีโอที่จะได้') + ': ' + KIT.boards.filter(b => b.scenes.some(s => s.status !== 'drop')).length * KIT.modes.length; $('#kSum', root).textContent = pend ? `ยังไม่ได้ตรวจ ${pend} ฉาก — กด ✓ ผ่าน ให้ครบก่อนจึงสร้างคลิปได้` : (kept ? 'ผ่านครบแล้ว — กดสร้างคลิปได้' : 'ตัดทุกฉากทิ้งหมดแล้ว'); $('#kSum', root).style.color = pend ? '#e8a33d' : ''; $('#kBuild', root).classList.toggle('dim', !!pend || !kept); };
    const paint = (el, sc) => { el.className = 'kscene' + (sc.status === 'ok' ? ' ok' : sc.status === 'drop' ? ' drop' : ''); };
    root.querySelectorAll('.kscene').forEach(el => { const sc = KIT.boards[+el.parentElement.dataset.board].scenes[+el.dataset.s]; paint(el, sc); });
    root.onclick = async e => {
      const all = e.target.closest('[data-allok]'); if (all) { const b = KIT.boards[+all.dataset.allok]; b.scenes.forEach(s => { if (s.status === 'pending') s.status = 'ok'; }); root.querySelectorAll(`[data-board="${all.dataset.allok}"] .kscene`).forEach((el, i) => paint(el, b.scenes[i])); return upd(); }
      const btn = e.target.closest('[data-k]'); if (!btn) return; const el = btn.closest('.kscene'); if (!el) return; const sc = KIT.boards[+el.parentElement.dataset.board].scenes[+el.dataset.s]; const k = btn.dataset.k;
      const saveTxt = () => { const v = $('[data-k=txt]', el).value.split('\n'); sc.line1 = (v[0] || '').trim(); sc.line2 = v.slice(1).join(' ').trim(); };
      if (k === 'ok') { saveTxt(); sc.status = sc.status === 'ok' ? 'pending' : 'ok'; paint(el, sc); upd(); }
      else if (k === 'drop') { sc.status = sc.status === 'drop' ? 'pending' : 'drop'; paint(el, sc); upd(); }
      else if (k === 'rev') { $('.krev', el).classList.toggle('on'); }
      else if (k === 'send') {
        const note = $('[data-k=note]', el).value.trim(); if (!note || AI.busy) return; AI.busy = true; btn.disabled = true; btn.textContent = '…';
        try { await kitRevise(el.parentElement.dataset.board, sc, note); el.innerHTML = kitSceneHtml(sc); paint(el, sc); upd(); } catch (er) { toast(er.message, 5000); btn.disabled = false; btn.textContent = 'ส่ง'; } AI.busy = false;
      }
    };
    root.onchange = e => { if (e.target.id === 'kDest') { if (e.target.value !== 'custom') saveSafeMode(e.target.value); safeGuide(); } else if (e.target.dataset.mode) { let md = kitModesGet(root); if (!md.length) { e.target.checked = true; md = kitModesGet(root); toast('เลือกซับอย่างน้อย 1 แบบ'); } KIT.modes = md; upd(); } else if (e.target.id === 'kFoot2') KIT.footer = e.target.checked; else if (e.target.id === 'kMus2') KIT.music = e.target.checked; else if (e.target.matches('[data-k=txt]')) { const el = e.target.closest('.kscene'), sc = KIT.boards[+el.parentElement.dataset.board].scenes[+el.dataset.s]; const v = e.target.value.split('\n'); sc.line1 = (v[0] || '').trim(); sc.line2 = v.slice(1).join(' ').trim(); } };
    $('#kAllOk', root).onclick = () => { KIT.boards.forEach((b, bi) => { b.scenes.forEach(s => { if (s.status === 'pending') s.status = 'ok'; }); root.querySelectorAll(`[data-board="${bi}"] .kscene`).forEach((el, i) => paint(el, b.scenes[i])); }); upd(); };
    $('#kBuild', root).onclick = () => {   // v1.95: a click always answers — says what is missing instead of doing nothing
      const all = KIT.boards.flatMap(b => b.scenes), pend = all.filter(s => s.status === 'pending').length, kept = all.filter(s => s.status !== 'drop').length;
      if (pend) { const el = [...root.querySelectorAll('.kscene')].find(e => KIT.boards[+e.parentElement.dataset.board].scenes[+e.dataset.s].status === 'pending'); toast(`ยังเหลือ ${pend} ฉากที่ยังไม่ได้ตรวจ — กด ✓ ผ่าน (หรือ ✕ ตัด) ให้ครบก่อน`, 5000); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1800); } return; }
      if (!kept) return toast('ตัดทุกฉากทิ้งหมดแล้ว — ไม่มีฉากให้สร้างคลิป', 4000);
      kitBuild();
    };
    upd();
  });
}
async function kitRevise(bi, sc, note) {
  const b = KIT.boards[+bi], idx = b.scenes.indexOf(sc);
  const cur = b.scenes.map(s => ({ role: s.role, clip: s.c.id, segs: s.segIds, a: +s.a.toFixed(2), b: +s.b.toFixed(2), line1: s.line1, line2: s.line2 }));
  const txt = await claude({ system: 'You revise ONE scene of a short-video storyboard according to the owner\'s note. Reply with JSON only.', label: 'แก้ฉาก', useStyle: true, max_tokens: 1200, estUsd: .04,
    content: `Clips (id | name | duration | transcript phrases):\n${kitClipText()}\n\nConcept: ${JSON.stringify(b.concept)}\nCurrent storyboard: ${JSON.stringify(cur)}\n\nRevise ONLY scene index ${idx} following the owner's note: "${note}". ${KIT_RULES}${KIT.takes ? '\n' + KIT_TAKE_RULES + '\n' + kitGroupText() : ''}\nReturn ONLY JSON: ${KIT.takes ? '{"scene":{"role":"","clip":"c1","segs":["c1.2"],"line1":"","line2":"","why":"1 short Thai sentence"}}' : '{"scene":{"role":"","clip":"c1","a":0.0,"b":3.2,"line1":"","line2":"","why":"1 short Thai sentence"}}'}` });
  const ns = kitScene(Object.assign({ role: sc.role }, parseJsonLoose(txt).scene || {})); if (!ns) throw new Error('AI ตอบกลับฉากที่ใช้ไม่ได้ ลองพิมพ์ใหม่');
  try { const c = await grabFrame(ns.m, ns.a + .2, 120); ns.thumb = c.toDataURL('image/jpeg', .55); } catch (e) { }
  Object.assign(sc, ns, { id: sc.id, status: 'pending' });
}
async function kitBuild() {
  if (AI.busy) return toast('AI ยังทำงานอยู่ รอให้เสร็จก่อน', 4000); AI.busy = true;
  const T0 = Date.now(); let S0 = T0, msg = '', pct = 30, tick = 0;   // v1.95: visible progress with a running clock, so the owner can tell 'working' from 'stuck'
  const show = () => aiProg(msg + ` · ${Math.round((Date.now() - T0) / 1000)} ${T('วิ')}` + (Date.now() - S0 > 40000 ? ' — ' + T('ขั้นตอนนี้นานกว่าปกติ แต่ยังทำงานอยู่ (ไม่ได้ค้าง)') : ''), pct);
  const prog = async (m, p) => { msg = m; pct = p; S0 = Date.now(); show(); await new Promise(r => setTimeout(r, 30)); };
  try {
    await prog('กำลังสร้างคลิป…', 30); tick = setInterval(show, 1000); const docs = []; const modes = KIT.modes.length ? KIT.modes : ['full'], kws = new Map();
    if (modes.includes('key')) {   // keyword subtitles: Gemini picks the key phrases of each clip once (kept with the transcript)
      const mids = [...new Set(KIT.boards.flatMap(b => b.scenes.filter(s => s.status !== 'drop').map(s => s.m.id)))];
      for (let i = 0; i < mids.length; i++) { const tr = getTr(mids[i]); if (!tr) continue; await prog(`กำลังเลือกคำสำคัญ ${i + 1}/${mids.length}`, 32 + 25 * i / mids.length); try { kws.set(mids[i], await capKeywords(tr)); } catch (e) { if (/งบ|API key/.test(e.message)) throw e; console.warn(e); } }
    }
    const total = KIT.boards.filter(b => b.scenes.some(s => s.status !== 'drop')).length * modes.length;
    for (const b of KIT.boards) {
      const sc = b.scenes.filter(s => s.status !== 'drop'); if (!sc.length) continue;
      for (const mode of modes) {
        await prog(`กำลังสร้างวิดีโอ ${docs.length + 1}/${total}: ${b.concept.name} · ${kitModeName(mode)}`, 60 + 25 * docs.length / total);
        const v = { name: b.concept.name, segs: sc.map(s => ({ m: s.m, a: s.a, b: s.b, transition: 'none' })), overlays: sc.map((s, i) => s.line1 || s.line2 ? { seg: i, line1: s.line1, line2: s.line2 } : null).filter(Boolean) };
        const sl = safeSlots(sc.map(x => x.c.face).filter(Boolean));   // v1.98: text goes into the free bands (not under Facebook's buttons, not over the face)
        const doc = buildVariantDoc(v, { style: 'hl', footer: KIT.footer ? FOOTER_TEXT : '', music: KIT.music, headAy: sl.head, scale: sl.scale, maxW: sl.maxW }); doc.name = b.concept.name + (modes.length > 1 ? ' · ' + kitModeName(mode) : ''); doc.desc = kitModeName(mode) + ' — ' + b.concept.name;
        const mids = [...new Set(sc.map(s => s.m.id))];
        if (mode === 'full') withDoc(doc, () => { for (const mid of mids) { const tr = getTr(mid); if (tr) makeSubItems(mid, subChunks(tr, 24), 'sub', { ay: sl.sub, maxW: sl.maxW, size: Math.round(52 * sl.scale) }); } });
        else if (mode === 'key') withDoc(doc, () => { for (const mid of mids) { const tr = getTr(mid), kw = kws.get(mid); if (tr && kw) kitKeySubs(MEDIA.get(mid), tr, kw, sl); } });
        docs.push(doc);
      }
    }
    if (!docs.length) { AI.busy = false; return aiDlg('สร้างคลิป', '<div class="hint">ไม่มีฉากให้สร้างคลิป</div>'); }
    await prog('กำลังบันทึกโปรเจกต์…', 90); await projSaveNow();
    for (const d of docs.slice(1)) { const rec = projRec(d); await projPut(rec); if (typeof srvSync === 'function') srvSync(rec); }
    clearInterval(tick); D = docs[0]; SEL = null; if (typeof srvCheckNewer === 'function') srvCheckNewer(); commit('kitti'); emit('sel'); seek(0); AI.busy = false; $('#dlgAi').close();
    toast(docs.length > 1 ? `สร้างแล้ว ${docs.length} คลิป — คลิปแรกอยู่ในไทม์ไลน์ ที่เหลืออยู่ในหน้าโปรเจกต์` : 'สร้างคลิปแล้ว — ✂ แก้ต่อได้เลย', 5000);
  } catch (e) { clearInterval(tick); aiErr(e); }
}
