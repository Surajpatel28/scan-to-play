const $ = s => document.querySelector(s), v = $('#v'), IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let info, cur = 0, hls = null, wantSound = true, retries = 0, audioPick = 0, subPick = -1, subTimer = 0, load = 0, blocked = false;
const key = () => 'at-' + info.items[cur].id;
const say = t => { $('#msg').textContent = t; };
const post = (p, d) => fetch(p, { method: 'POST', body: JSON.stringify(d) }).then(r => r.ok ? r.json() : {}).catch(() => ({}));

async function begin() { // browsers block sound until a tap, so fall back to silent playback plus one button
  v.muted = !wantSound || blocked;
  try { await v.play(); }
  catch (e) { if (e.name !== 'NotAllowedError') return; blocked = v.muted = true; try { await v.play(); } catch (x) { if (x.name === 'NotAllowedError') say('Tap play to start'); } }
  $('#sound').hidden = !v.muted;
}
function unmute() { wantSound = true; blocked = false; v.muted = false; v.play().catch(() => {}); $('#sound').hidden = true; say(''); }
$('#sound').onclick = unmute;
v.onvolumechange = () => { if (!v.muted) $('#sound').hidden = true; };
v.onplaying = () => { say(''); retries = 0; };
v.onended = () => { localStorage.removeItem(key()); if (cur + 1 < info.items.length) { wantSound = !v.muted; open_(cur + 1); } };

function failed(n, decode) {
  if (n !== load) return;
  if (decode) return post('convert', { i: cur }).then(d => { if (n !== load) return; if (d.ok) { say('Converting for this phone…'); source(); } else say('This phone cannot play this video.'); });
  if (retries++ < 5) { say('Reconnecting…'); setTimeout(() => n === load && source(), 2000); }
  else say('Lost the laptop. Check that both are on the same WiFi, then reload this page.');
}
const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
async function source() {
  const n = ++load, url = `m/${cur}/master.m3u8`;
  let at = v.dataset.item === String(cur) && v.currentTime > 5 ? v.currentTime : +localStorage.getItem(key()) || 0;
  v.dataset.item = cur; v.onloadedmetadata = v.onerror = null; $('#over').hidden = true;
  if (hls) { hls.destroy(); hls = null; }
  if (at) { // the laptop may not have prepared the saved position yet
    v.pause(); v.removeAttribute('src'); v.load(); fetch(url).catch(() => {});
    $('#over').onclick = () => { at = 0; $('#over').hidden = true; localStorage.removeItem(key()); unmute(); };
    while (at) {
      const it = await fetch('info').then(r => r.json()).then(d => d.items[cur]).catch(() => null);
      if (n !== load) return;
      if (!it || it.state === 'done' || it.state === 'failed' || it.progress * it.duration > at + 20) break;
      say(`Getting back to ${clock(at)}…`); $('#over').hidden = false; $('#sound').hidden = true;
      await new Promise(r => setTimeout(r, 1000));
    }
    if (n !== load) return;
    $('#over').hidden = true; say('Starting your video…');
  }
  v.onloadedmetadata = () => {
    if (n !== load) return;
    if (hls) { if (at) v.currentTime = at; } else { const end = v.seekable.length ? v.seekable.end(v.seekable.length - 1) : 0; v.currentTime = at && at < end - 5 ? at : 0; }
    tracks(); begin();
  };
  v.oncanplay = () => { v.oncanplay = null; if (n === load && v.paused) begin(); };
  if (!IOS && window.Hls && Hls.isSupported()) {
    v.onerror = null;
    hls = new Hls({ startPosition: at, maxBufferLength: 60, manifestLoadPolicy: { default: { maxTimeToFirstByteMs: 30000, maxLoadTimeMs: 40000, timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 }, errorRetry: { maxNumRetry: 3, retryDelayMs: 1000, maxRetryDelayMs: 4000 } } } });
    let recovered = 0;
    hls.on(Hls.Events.ERROR, (_, d) => {
      if (!d.fatal) return;
      if (/codec/i.test(d.details)) return failed(n, true);
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return recovered++ < 2 ? hls.recoverMediaError() : failed(n, true);
      failed(n, false);
    });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, tracks);
    hls.loadSource(url); hls.attachMedia(v);
  } else {
    v.onerror = async () => { const ok = await fetch(url).then(r => r.ok).catch(() => false); failed(n, ok && v.error && v.error.code >= 3); };
    v.src = url; v.load(); begin();
  }
}
function tracks() {
  if (hls) { if (hls.audioTracks.length > audioPick && hls.audioTrack !== audioPick) hls.audioTrack = audioPick; }
  else if (v.audioTracks && v.audioTracks.length > audioPick) for (let i = 0; i < v.audioTracks.length; i++) v.audioTracks[i].enabled = i === audioPick;
}
function buttons(box, names, on, pick) {
  box.replaceChildren(...names.map((t, i) => { const b = document.createElement('button'); b.textContent = t; b.setAttribute('aria-pressed', i === on); b.onclick = () => { pick(i); buttons(box, names, i, pick); }; return b; }));
}
// Two tracks in one language need telling apart
const unique = a => a.map((t, i) => a.filter(x => x === t).length > 1 ? `${t} ${a.slice(0, i + 1).filter(x => x === t).length}` : t);
function showSubs() { v.querySelectorAll('track').forEach((t, i) => { t.track.mode = i === subPick ? 'showing' : 'disabled'; }); }
async function loadSubs() { // subtitles are complete only once the whole video is prepared
  clearTimeout(subTimer); const at = cur, it = info.items[cur]; if (!it.subs.length) return;
  const fresh = await fetch('info').then(r => r.json()).catch(() => null);
  if (at !== cur) return;
  if (!fresh || fresh.items[cur].state !== 'done') { subTimer = setTimeout(loadSubs, 4000); return; }
  unique(it.subs).forEach((label, i) => { const t = document.createElement('track'); t.kind = 'subtitles'; t.label = label; t.src = `m/${cur}/sub${i}.vtt`; v.append(t); });
  $('#subBox').hidden = false; buttons($('#subs'), ['Off', ...unique(it.subs)], 0, i => { subPick = i - 1; showSubs(); }); showSubs();
}
function open_(i) {
  cur = i; audioPick = 0; subPick = -1; retries = 0; v.querySelectorAll('track').forEach(t => t.remove());
  const it = info.items[i];
  $('#title').textContent = document.title = it.title; $('#detail').textContent = it.detail; $('#subBox').hidden = true;
  $('#audioBox').hidden = it.audio.length < 2; buttons($('#audio'), unique(it.audio), 0, n => { audioPick = n; tracks(); });
  $('#moreBox').hidden = info.items.length < 2;
  $('#more').replaceChildren(...info.items.map((x, n) => { const b = document.createElement('button'); b.textContent = x.detail || x.title; b.setAttribute('aria-current', n === i); b.onclick = () => { if (n !== cur) { wantSound = true; blocked = false; v.muted = false; open_(n); } }; return b; }));
  say('Starting your video…'); source(); loadSubs();
}
setInterval(() => { if (!info) return; if (v.readyState && v.currentTime > 5 && !v.ended) localStorage.setItem(key(), Math.floor(v.currentTime)); post('beat', { i: cur, time: v.currentTime, paused: v.paused }); }, 3000);
fetch('info').then(r => r.json()).then(d => { info = d; open_(0); }).catch(() => say('Could not reach the laptop. Reload this page.'));
const home = localStorage.getItem('library'); // set only on phones that opened the library
if (home) { $('#back').href = home; $('#back').hidden = false; }
