const $ = s => document.querySelector(s), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
let films = [], recent = [], picked = [], phone = null, live = null, busy = false;
const gb = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB';
const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
async function post(url, data) {
  const r = await fetch(url, { method: 'POST', headers: { 'x-scan-to-play': '1' }, body: JSON.stringify(data || {}) });
  const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.'); return d;
}
function drawFilms() {
  const q = $('#search').value.toLowerCase(), list = films.filter(f => (f.title + f.detail + f.file).toLowerCase().includes(q));
  $('#films').replaceChildren(...(list.length ? list.map(f => {
    const box = el('input', { type: 'checkbox', checked: picked.includes(f.id) });
    box.onchange = () => { picked = box.checked ? [...picked, f.id] : picked.filter(x => x !== f.id); changed(); };
    const img = el('img', { src: 'thumb/' + f.id, alt: '', loading: 'lazy' }); img.onerror = () => { img.style.visibility = 'hidden'; };
    return el('label', { className: 'film-row', title: f.file }, box, img, el('span', {}, el('strong', { textContent: f.title }), el('small', { textContent: f.detail || f.file })), el('small', { textContent: gb(f.size) }));
  }) : [el('p', { className: 'note', textContent: q ? 'No videos match that search.' : 'No videos in Downloads, Videos or Desktop. Use Browse this laptop to find one.' })]));
}
function drawModels() {
  const kind = $('[name=kind]:checked').value, rank = p => { const i = recent.indexOf(p.id); return i < 0 ? 9 : i; };
  $('#models').replaceChildren(...PHONES.filter(p => p.kind === kind).sort((a, b) => rank(a) - rank(b)).map(p => {
    const r = el('input', { type: 'radio', name: 'model', checked: phone === p.id }); r.onchange = () => { phone = p.id; changed(); };
    return el('label', {}, r, el('span', { textContent: p.name }), ...(recent.includes(p.id) ? [el('small', { textContent: 'used before' })] : []));
  }));
}
function changed() { live = null; drawTicket(); }
function drawTicket() {
  const on = live?.active, chosen = on ? live.items : picked.map(id => films.find(f => f.id === id)).filter(Boolean);
  const p = on ? live.phone : PHONES.find(x => x.id === phone), first = chosen[0];
  $('#tTitle').textContent = first?.title || 'Pick a video';
  $('#tDetail').textContent = !first ? '' : chosen.length > 1 ? `${first.detail || 'This video'}, then ${chosen.length - 1} more` : first.detail;
  $('#tPhone').textContent = p ? `For ${/not sure/.test(p.name) ? (p.kind === 'iphone' ? 'an iPhone' : 'an Android phone') : p.name}` : '';
  $('#make').hidden = !!on; $('#make').disabled = busy || !first || !p; $('#make').textContent = busy ? 'Making QR code…' : 'Make QR code';
  $('#stubText').textContent = on ? 'Scan with your phone camera' : !first ? 'Choose a video to begin' : !p ? 'Now choose a phone' : 'Phone and laptop need the same WiFi';
  const key = on ? live.url : '';
  if ($('#qr').dataset.url !== key) { $('#qr').dataset.url = key; $('#qr').innerHTML = on ? live.qr : ''; $('#ticket').classList.toggle('live-ticket', !!on); }
  $('#live').hidden = !on; if (!on) return;
  const v = live.viewer, now = v && live.items[v.i];
  $('#viewer').textContent = !v ? 'Waiting for your phone' : !v.connected ? 'Phone disconnected' : v.paused && v.time < 1 ? 'Phone connected' : `${v.paused ? 'Paused' : 'Playing'} at ${clock(v.time)}${live.items.length > 1 ? `, ${now.detail || now.title}` : ''}`;
  $('#prep').replaceChildren(...live.items.map(i => {
    const label = i.detail || i.title, text = { waiting: `${label} is next in line`, working: `${label}: ${Math.floor(i.progress * 100)}% ${i.converting ? 'converted' : 'ready'}, play any time`, done: `${label} is ready`, failed: `${label}: ${i.error}` }[i.state];
    const li = el('li', { textContent: text }); if (i.state === 'working') li.append(el('progress', { value: i.progress, max: 1, ariaLabel: label })); return li;
  }));
  $('#url').textContent = live.url;
}
$('#search').oninput = drawFilms;
document.querySelectorAll('[name=kind]').forEach(r => r.onchange = () => { phone = null; drawModels(); changed(); });
$('#browse').onclick = async e => {
  const b = e.currentTarget; b.disabled = true;
  try { const got = await post('api/browse'); films = [...got, ...films.filter(f => !got.some(g => g.id === f.id))]; picked = [...new Set([...picked, ...got.map(g => g.id)])]; drawFilms(); if (got.length) changed(); }
  catch (x) { $('#error').textContent = x.message; } b.disabled = false;
};
$('#make').onclick = async () => {
  busy = true; $('#error').textContent = ''; drawTicket();
  try { live = await post('api/ticket', { ids: picked, phone }); recent = [phone, ...recent.filter(x => x !== phone)].slice(0, 3); } catch (x) { $('#error').textContent = x.message; }
  busy = false; drawTicket();
};
$('#stop').onclick = async () => { await post('api/stop').catch(() => {}); live = null; drawTicket(); };
let seen = '', lost = false;
setInterval(async () => { const url = live?.url; try { const s = await (await fetch('api/status')).json(); if (lost) { lost = false; $('#error').textContent = ''; }
  if (busy) return;
  if (url && live?.url === url) { live = s.active ? s : null; drawTicket(); } // the ticket on show
  else if (!live && s.active && s.url !== seen) { live = s; drawTicket(); } // a phone started one from the library
  if (s.active) seen = s.url; } catch { lost = true; $('#error').textContent = 'Scan to Play has stopped. Open it again.'; } }, 1500);
function drawLib(l) {
  $('#libText').textContent = !l.on ? 'Scan one lasting code, then choose any video on your phone while this app is open. Anyone on your WiFi with the code can watch everything in the list.'
    : l.url ? `Scan this once with ${/not sure/.test(l.phone.name) ? 'your phone' : 'your ' + l.phone.name}, then save the page to its home screen.` : 'Connect this laptop to WiFi to see the code.';
  $('#libQr').innerHTML = l.on ? l.qr : ''; $('#libUrl').textContent = l.url || ''; $('#libOn').hidden = l.on; $('#libOff').hidden = !l.on;
}
const lib = (path, data) => post('api/lib/' + path, data).then(l => { drawLib(l); $('#error').textContent = ''; }).catch(x => { $('#error').textContent = x.message; });
$('#libOn').onclick = () => lib('on', { phone }); $('#libOff').onclick = () => lib('off');
fetch('api/lib').then(r => r.json()).then(drawLib).catch(() => {});
(async () => {
  drawModels(); drawTicket();
  const [lib, st] = await Promise.all([fetch('api/library').then(r => r.json()), fetch('api/status').then(r => r.json())]);
  films = lib.files; recent = lib.recent;
  if (st.active) { live = st; phone = st.phone.id; picked = st.items.map(i => i.id); }
  else if (recent[0]) phone = recent[0];
  const p = PHONES.find(x => x.id === phone); if (p) $(`[name=kind][value=${p.kind}]`).checked = true;
  drawFilms(); drawModels(); drawTicket();
})().catch(() => { $('#error').textContent = 'Your videos could not be listed. Open Scan to Play again.'; });
