const $ = s => document.querySelector(s), note = t => { $('#note').textContent = t; };
let all = [];
localStorage.setItem('library', location.pathname);
const clock = s => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
async function play(id) {
  note('Getting your video ready…'); document.querySelectorAll('#list button').forEach(b => { b.disabled = true; });
  try {
    const r = await fetch('play', { method: 'POST', body: JSON.stringify({ id }) }), d = await r.json();
    if (!r.ok) throw new Error(d.error);
    location.href = d.path;
  } catch (e) { note(e instanceof TypeError ? 'Could not reach the laptop. Check that Scan to Play is open.' : e.message); draw(); }
}
function draw() {
  const q = $('#q').value.toLowerCase();
  $('#list').replaceChildren(...all.filter(f => (f.title + ' ' + f.detail).toLowerCase().includes(q)).map(f => {
    const b = document.createElement('button'), img = new Image(), text = document.createElement('span'), name = document.createElement('strong'), sub = document.createElement('small');
    const at = +localStorage.getItem('at-' + f.id);
    img.loading = 'lazy'; img.alt = ''; img.width = 120; img.height = 68; img.src = 'thumb/' + f.id; name.textContent = f.title;
    sub.textContent = [f.detail, at ? `Continue at ${clock(at)}` : ''].filter(Boolean).join(', ');
    text.append(name, sub); b.append(img, text); b.onclick = () => play(f.id); return b;
  }));
  if (all.length && !$('#list').children.length) note('No videos match that search.');
}
$('#q').oninput = () => { note(''); draw(); };
async function load() {
  try { all = await fetch('list').then(r => { if (!r.ok) throw 0; return r.json(); }); note(all.length ? '' : 'No videos in Downloads, Videos or Desktop on the laptop.'); draw(); }
  catch { note('Could not reach the laptop. Check that Scan to Play is open, then reload.'); }
}
addEventListener('pageshow', load); // also refreshes when you come back from a video
