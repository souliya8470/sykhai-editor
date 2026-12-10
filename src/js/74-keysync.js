// ============================================================
//  v2.06  AI keys follow the shop server
//  Tar 2026-12-10: "I opened http://192.168.68.50:8787 and the Anthropic / Gemini keys did not come with it."
//  Keys live in the browser of each address (localStorage sk_keys), so every new address / computer / phone started empty.
//  Now the keys are also kept on the shop server (in its transcript store under the key '~sk-keys' — no change to server.js needed)
//  and every device that is connected to the server fills in the keys it is missing, once per session.
//   - settings -> Save   : the keys are sent to the server
//   - first connection   : keys missing here are taken from the server; keys only found here are sent up
//  Anyone who has the server password can therefore use these keys (cost goes to the owner's account).
// ============================================================
const KSY = { key: '~sk-keys', done: false };
async function keysPull() {
  try { const r = await srvFetch('/tr/' + encodeURIComponent(KSY.key)); if (!r.ok) return null; const rec = await r.json(); const k = rec && rec.tr && rec.tr.keys && rec.tr.keys.k; return k && typeof k === 'object' ? k : null; } catch (e) { return null; }
}
async function keysPush(k) {
  if (!srvOn()) return false;
  try {
    if (!SRV.up && !(await srvPing())) return false;
    const clean = { claude: String(k.claude || ''), gemini: String(k.gemini || '') };
    const r = await srvFetch('/tr/' + encodeURIComponent(KSY.key), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: KSY.key, name: 'ai-keys', size: 0, duration: 0, savedAt: Date.now(), tr: { keys: { segs: [], k: clean } } }) });
    return r.ok;
  } catch (e) { return false; }
}
async function keysSync() {
  if (JOBMODE || !srvOn()) return;
  const loc = loadKeys(), rem = (await keysPull()) || {}, merged = { claude: loc.claude || rem.claude || '', gemini: loc.gemini || rem.gemini || '' };
  const gotNew = (merged.claude !== (loc.claude || '')) || (merged.gemini !== (loc.gemini || ''));
  if (gotNew) { try { localStorage.setItem('sk_keys', JSON.stringify(Object.assign({}, loc, merged))); } catch (e) { } toast('ดึงคีย์ AI จากเซิร์ฟเวอร์ร้านแล้ว ✔', 4000); }
  if ((merged.claude && merged.claude !== (rem.claude || '')) || (merged.gemini && merged.gemini !== (rem.gemini || ''))) await keysPush(Object.assign({}, rem, merged));
}
