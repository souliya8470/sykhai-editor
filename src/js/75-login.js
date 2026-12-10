// ============================================================
//  v2.07  LOGIN WITH THE MARKETING STUDIO ACCOUNT
//  Tar 2026-12-10: "log in with one account and every device is linked — like CapCut". Staff log in here with the SAME name + password they use
//  in Marketing Studio (RPC ms_login). Edge function editor-api then checks the session and the owner's allow-list (editor_access) and hands this device
//  the shop-server address + password and the AI keys (kept in Supabase table editor_config, never in the page, never readable with the public key).
//   - startup: logged in -> config is fetched again (so a new server address / password / key reaches every device by itself);
//              not logged in and no server set -> the login box opens.
//   - owner (role "owner"): Settings -> "👥 จัดการสิทธิ์ ..." = choose which accounts may use the editor, set server address / password / keys.
//   - an account that is not allowed (or removed) loses the server password + keys on this device at the next start.
//  The old ways (server password typed by hand, #sk= staff link) keep working. Honest limit: an allowed account CAN read the server password and keys
//  with the browser tools — to cut someone off for good, remove the account here AND change the server password (token.txt) + save it in this dialog.
// ============================================================
const ELG = { url: 'https://swrijpkkufarddsyqhrh.supabase.co', key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3cmlqcGtrdWZhcmRkc3lxaHJoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI5MDQ4ODYsImV4cCI6MjA5ODQ4MDg4Nn0.GoGsR4Z4u4UiCJ03-jZkJAgjJtjD8J4MosiBh4cpths', dlg: null, adm: null };
const elgGet = () => { try { return JSON.parse(localStorage.getItem('sk_ms') || 'null'); } catch (e) { return null; } };
const elgSet = v => { try { if (v) localStorage.setItem('sk_ms', JSON.stringify(v)); else localStorage.removeItem('sk_ms'); } catch (e) { } };
async function elgCall(action, extra) {   // text/plain body = a "simple" request, so the browser makes no CORS pre-flight
  const s = elgGet();
  const r = await fetch(ELG.url + '/functions/v1/editor-api', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(Object.assign({ action, token: s ? s.token : '' }, extra || {})) });
  const j = await r.json().catch(() => ({})); j.status = r.status; return j;
}
async function elgLogin(name, pw) {
  const r = await fetch(ELG.url + '/rest/v1/rpc/ms_login', { method: 'POST', headers: { apikey: ELG.key, Authorization: 'Bearer ' + ELG.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_name: name, p_password: pw }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const m = String(j.message || j.error || j.hint || ''); throw new Error(/TOO_MANY/.test(m) ? 'ใส่รหัสผิดหลายครั้ง รอ 10 นาทีแล้วลองใหม่' : /BAD_LOGIN/.test(m) ? 'ชื่อหรือรหัสผ่านไม่ถูก' : 'ล็อกอินไม่สำเร็จ (' + (m || r.status) + ')'); }
  if (!j || !j.token || !j.user) throw new Error('ล็อกอินไม่สำเร็จ');
  if (!j.user.approved) throw new Error('บัญชีนี้ยังไม่ได้รับการอนุมัติใน Marketing Studio');
  return j;
}
// fetch the config for this account and put it on this device. returns { ok, changed, expired, denied, net }
async function elgSync(manual) {
  if (!elgGet()) return { ok: false };
  let j; try { j = await elgCall('config'); } catch (e) { if (manual) toast('ติดต่อระบบบัญชีไม่ได้: ' + (e.message || e), 6000); return { ok: false, net: true }; }
  if (j.status === 401) { elgSet(null); elgRenderAcc(); return { ok: false, expired: true }; }
  if (j.status === 403) {   // account exists but is not (or no longer) allowed to use the editor: take the shop password + keys off this device
    try { localStorage.removeItem('sk_srv'); localStorage.removeItem('sk_keys'); } catch (e) { }
    try { updateSrvBadge(); } catch (e) { }
    toast('บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้โปรแกรมตัดต่อ — แจ้งเจ้าของร้านให้เปิดสิทธิ์', 8000); elgRenderAcc(); return { ok: false, denied: true };
  }
  if (!j.ok) { if (manual) toast('ดึงค่าไม่สำเร็จ: ' + (j.error || j.status), 6000); return { ok: false }; }
  let changed = false, cur = {}; try { cur = JSON.parse(localStorage.getItem('sk_srv') || '{}'); } catch (e) { }
  if (j.server && j.server.url && j.server.token && (cur.url !== j.server.url || cur.token !== j.server.token)) { try { localStorage.setItem('sk_srv', JSON.stringify({ url: j.server.url, token: j.server.token })); changed = true; } catch (e) { } }
  const k = loadKeys(), nk = { claude: (j.keys && j.keys.claude) || k.claude || '', gemini: (j.keys && j.keys.gemini) || k.gemini || '' };
  if (nk.claude !== (k.claude || '') || nk.gemini !== (k.gemini || '')) { try { localStorage.setItem('sk_keys', JSON.stringify(Object.assign({}, k, nk))); changed = true; } catch (e) { } }
  elgRenderAcc();
  if (changed || manual) {
    toast(changed ? 'ล็อกอินแล้ว ✔ ดึงที่อยู่เซิร์ฟเวอร์ + คีย์ AI ให้อัตโนมัติ' : 'ล็อกอินแล้ว ✔ ค่าในเครื่องนี้เป็นปัจจุบันอยู่แล้ว', 5000);
    try { if (srvOn() && await srvPing()) { await srvLoadSizes(); srvSyncAll(); trcSync(true); } else if (srvOn() && manual) toast('ติดต่อเซิร์ฟเวอร์ร้านไม่ได้: ' + SRV.err, 7000); } catch (e) { }
  }
  return { ok: true, changed };
}
function elgLogout() { elgSet(null); elgRenderAcc(); toast('ออกจากระบบแล้ว (ที่อยู่เซิร์ฟเวอร์และคีย์ยังอยู่ในเครื่องนี้ — ลบเองได้ในตั้งค่า)', 5000); }

// ---------- login box ----------
function elgDlgMake() {
  if (ELG.dlg) return ELG.dlg;
  const d = document.createElement('dialog'); d.id = 'dlgLogin'; d.style.cssText = 'width:min(420px,94vw)';
  d.innerHTML = `<h3>🔐 เข้าสู่ระบบ</h3><div class="hint">ใช้ <b>ชื่อและรหัสผ่านเดียวกับ Marketing Studio</b> ล็อกอินครั้งเดียว เครื่องนี้ก็ต่อเซิร์ฟเวอร์ร้านและใช้ AI ได้เลย</div>
  <div class="fld col"><label>ชื่อผู้ใช้</label><input id="elgName" type="text" autocomplete="username" autocapitalize="off" spellcheck="false"></div>
  <div class="fld col"><label>รหัสผ่าน</label><input id="elgPw" type="password" autocomplete="current-password"></div>
  <div id="elgMsg" class="hint" style="min-height:20px"></div>
  <div class="row"><button id="elgSkip">ข้ามไปก่อน</button><span class="sp"></span><button id="elgGo" class="primary">เข้าสู่ระบบ</button></div>`;
  document.body.appendChild(d); ELG.dlg = d;
  const go = async () => {
    const n = $('#elgName').value.trim(), p = $('#elgPw').value; if (!n || !p) { $('#elgMsg').textContent = 'ใส่ชื่อและรหัสผ่านก่อน'; return; }
    $('#elgGo').disabled = true; $('#elgMsg').textContent = 'กำลังตรวจสอบ…';
    try {
      const r = await elgLogin(n, p); elgSet({ token: r.token, name: r.user.name, role: r.user.role, at: Date.now() }); $('#elgPw').value = '';
      const s = await elgSync(true);
      if (s.denied) { $('#elgMsg').textContent = 'ล็อกอินได้ แต่บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้โปรแกรมตัดต่อ — แจ้งเจ้าของร้าน'; }
      else d.close();
    } catch (e) { $('#elgMsg').textContent = '⚠ ' + (e.message || e); }
    finally { $('#elgGo').disabled = false; }
  };
  $('#elgGo').onclick = go; $('#elgSkip').onclick = () => d.close();
  d.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  return d;
}
function elgShowLogin(msg) { const d = elgDlgMake(); $('#elgMsg').textContent = msg || ''; if (!d.open) d.showModal(); setTimeout(() => { try { $('#elgName').focus(); } catch (e) { } }, 50); }

// ---------- account box inside Settings ----------
function elgRenderAcc() {
  const box = $('#elgAccInfo'); if (!box) return; const s = elgGet();
  box.innerHTML = s ? `ล็อกอินเป็น <b translate="no">${esc(s.name)}</b> (${s.role === 'owner' ? 'เจ้าของ' : 'พนักงาน'})` : 'ยังไม่ได้ล็อกอิน';
  const b = $('#elgBtnLogin'); if (b) b.textContent = s ? 'ออกจากระบบ' : '🔐 เข้าสู่ระบบ';
  const a = $('#elgBtnAdmin'); if (a) a.hidden = !(s && s.role === 'owner');
  const r = $('#elgBtnRefresh'); if (r) r.hidden = !s;
}
function elgInit() {
  const h = $('#dlgSettings h3'); if (!h || $('#elgAcc')) return;
  h.insertAdjacentHTML('afterend', `<div class="fld col" id="elgAcc"><label>บัญชี (ล็อกอินด้วยบัญชีเดียวกับ Marketing Studio)</label><div id="elgAccInfo" class="hint"></div>
    <div class="row"><button id="elgBtnLogin">🔐 เข้าสู่ระบบ</button><button id="elgBtnRefresh" hidden>↻ ดึงค่าใหม่</button><button id="elgBtnAdmin" hidden>👥 จัดการสิทธิ์ + ตั้งค่าเซิร์ฟเวอร์/คีย์ (เจ้าของ)</button></div></div><hr>`);
  $('#dlgSettings').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'elgBtnLogin') { if (elgGet()) elgLogout(); else { $('#dlgSettings').close(); elgShowLogin(''); } }
    else if (t.id === 'elgBtnRefresh') elgSync(true);
    else if (t.id === 'elgBtnAdmin') { $('#dlgSettings').close(); elgAdmin(); }
  });
  const sb = $('#btnSettings'); if (sb) sb.addEventListener('click', elgRenderAcc); elgRenderAcc();
}

// ---------- owner: who may use the editor + server / keys ----------
async function elgAdmin() {
  if (!ELG.adm) {
    const d = document.createElement('dialog'); d.id = 'dlgAdmin'; d.style.cssText = 'width:min(640px,96vw);max-height:92vh;overflow:auto';
    d.innerHTML = `<h3>👥 จัดการสิทธิ์ + ตั้งค่า (เจ้าของ)</h3>
    <div class="hint">ติ๊กชื่อที่ให้ใช้โปรแกรมตัดต่อ (บัญชีเดียวกับ Marketing Studio) เจ้าของใช้ได้เสมอ</div><div id="admUsers" style="margin:8px 0"></div><hr>
    <div class="hint"><b>ค่าที่ส่งให้ทุกเครื่องที่ล็อกอิน</b> (เว้นช่องว่าง = ใช้ค่าเดิม)</div>
    <div class="fld col"><label>ที่อยู่เซิร์ฟเวอร์ร้าน (เช่น https://server.touktashop.online)</label><input id="admUrl" type="text" autocomplete="off" spellcheck="false"></div>
    <div class="fld col"><label>รหัสผ่านเซิร์ฟเวอร์</label><input id="admTok" type="password" autocomplete="off"></div>
    <div class="fld col"><label>Anthropic API key</label><input id="admCl" type="password" autocomplete="off"></div>
    <div class="fld col"><label>Gemini API key</label><input id="admGm" type="password" autocomplete="off"></div>
    <div class="row"><button id="admFromHere">⬇ ใช้ค่าจากเครื่องนี้</button><span class="sp"></span><button id="admSave" class="primary">💾 บันทึกขึ้นระบบ</button></div>
    <div id="admMsg" class="hint" style="min-height:20px"></div>
    <div class="hint small">ผู้ที่ได้สิทธิ์จะได้ที่อยู่ + รหัสผ่านเซิร์ฟเวอร์และคีย์ AI มาไว้ในเบราว์เซอร์ของตัวเอง (ดูได้ด้วยเครื่องมือนักพัฒนา) จึงควรให้เฉพาะคนที่ไว้ใจ ถ้าตัดสิทธิ์ใคร ให้เปลี่ยนรหัสผ่านเซิร์ฟเวอร์ (ไฟล์ token.txt) แล้วบันทึกรหัสใหม่ที่นี่ด้วย ค่า AI ที่ใช้จะเข้าบัญชีของเจ้าของ</div>
    <div class="row"><span class="sp"></span><button id="admClose">ปิด</button></div>`;
    document.body.appendChild(d); ELG.adm = d;
    $('#admClose').onclick = () => d.close();
    d.addEventListener('change', async e => {
      const c = e.target; if (!c.dataset || !c.dataset.u) return; c.disabled = true;
      try { const j = await elgCall('admin_set_access', { user_id: c.dataset.u, allowed: c.checked }); if (!j.ok) throw new Error(j.error || j.status); $('#admMsg').textContent = (c.checked ? '✔ เปิดสิทธิ์ให้ ' : '✔ ปิดสิทธิ์ของ ') + c.dataset.n; }
      catch (er) { c.checked = !c.checked; $('#admMsg').textContent = '⚠ ' + (er.message || er); }
      c.disabled = false;
    });
    $('#admFromHere').onclick = () => {
      let c = {}; try { c = JSON.parse(localStorage.getItem('sk_srv') || '{}'); } catch (e) { } const k = loadKeys();
      if (c.url && !SRV_SELF) $('#admUrl').value = c.url; if (c.token) $('#admTok').value = c.token; if (k.claude) $('#admCl').value = k.claude; if (k.gemini) $('#admGm').value = k.gemini;
      $('#admMsg').textContent = 'ใส่ค่าจากเครื่องนี้แล้ว — ตรวจดู แล้วกด 💾 บันทึกขึ้นระบบ' + (SRV_SELF ? ' (หน้านี้เปิดจากเซิร์ฟเวอร์ ช่องที่อยู่เซิร์ฟเวอร์ต้องพิมพ์เอง)' : '');
    };
    $('#admSave').onclick = async () => {
      const body = {}; const u = $('#admUrl').value.trim(), t = $('#admTok').value.trim(), c = $('#admCl').value.trim(), g = $('#admGm').value.trim();
      if (u) body.server_url = u; if (t) body.server_token = t; if (c) body.claude_key = c; if (g) body.gemini_key = g;
      if (!Object.keys(body).length) { $('#admMsg').textContent = 'ยังไม่ได้กรอกอะไร'; return; }
      $('#admSave').disabled = true; $('#admMsg').textContent = 'กำลังบันทึก…';
      try { const j = await elgCall('admin_set_config', body); if (!j.ok) throw new Error(j.error === 'BAD_URL' ? 'ที่อยู่เซิร์ฟเวอร์ต้องขึ้นต้นด้วย https://' : (j.error || j.status)); ['#admUrl', '#admTok', '#admCl', '#admGm'].forEach(s => { $(s).value = ''; }); $('#admMsg').textContent = '✔ บันทึกแล้ว — เครื่องอื่นจะได้ค่าใหม่ตอนเปิดโปรแกรมครั้งต่อไป'; await elgAdminLoad(); }
      catch (er) { $('#admMsg').textContent = '⚠ ' + (er.message || er); }
      $('#admSave').disabled = false;
    };
  }
  if (!ELG.adm.open) ELG.adm.showModal(); $('#admMsg').textContent = ''; await elgAdminLoad();
}
async function elgAdminLoad() {
  const box = $('#admUsers'); box.textContent = 'กำลังโหลด…';
  let j; try { j = await elgCall('admin_get'); } catch (e) { box.textContent = '⚠ ติดต่อระบบไม่ได้: ' + (e.message || e); return; }
  if (j.status === 401) { elgSet(null); elgRenderAcc(); box.textContent = '⚠ หมดอายุการล็อกอิน — ปิดหน้านี้แล้วล็อกอินใหม่'; return; }
  if (!j.ok) { box.textContent = '⚠ ' + (j.error === 'OWNER_ONLY' ? 'เฉพาะเจ้าของเท่านั้น' : (j.error || j.status)); return; }
  box.innerHTML = j.users.map(u => `<label style="display:flex;gap:8px;align-items:center;padding:4px 0"><input type="checkbox" data-u="${esc(u.id)}" data-n="${esc(u.name)}" ${u.allowed ? 'checked' : ''} ${u.role === 'owner' ? 'disabled' : ''}> <span translate="no">${esc(u.display_name || u.name)}</span> <span class="mini">${u.role === 'owner' ? 'เจ้าของ' : 'พนักงาน'}</span></label>`).join('');
  const c = j.config || {};
  $('#admUrl').placeholder = c.server_url ? 'ตั้งไว้แล้ว: ' + c.server_url : 'ยังไม่ได้ตั้ง';
  $('#admTok').placeholder = c.has_token ? '•••••• (ตั้งไว้แล้ว)' : 'ยังไม่ได้ตั้ง';
  $('#admCl').placeholder = c.has_claude ? '•••••• (ตั้งไว้แล้ว)' : 'ยังไม่ได้ตั้ง';
  $('#admGm').placeholder = c.has_gemini ? '•••••• (ตั้งไว้แล้ว)' : 'ยังไม่ได้ตั้ง';
}

// ---------- startup ----------
async function elgBoot() {
  try { elgInit(); } catch (e) { console.warn(e); }
  if (JOBMODE) return;   // the hidden Chrome on the shop server never needs a login
  const s = elgGet();
  if (!s) { if (!srvOn()) elgShowLogin(''); return; }
  const r = await elgSync(false);
  if (r.expired) elgShowLogin('หมดอายุการล็อกอิน — ล็อกอินใหม่อีกครั้ง');
}
