// Scan to Play: control page on 127.0.0.1 only, phone pages on the LAN behind a random token.
const http = require('http'), fs = require('fs'), fsp = fs.promises, path = require('path');
const os = require('os'), crypto = require('crypto'), dgram = require('dgram');
const { spawn, execFile } = require('child_process');
const { pipeline } = require('stream');
const QRCode = require('qrcode');
const { cleanTitle, planFor, ffmpegArgs, trackName } = require('./media');
const PHONES = require('./public/phones.js');

const ADMIN = +process.env.ADMIN_PORT || 8810, LAN = +process.env.LAN_PORT || 8811;
const CACHE = path.join(os.tmpdir(), 'scan-to-play-' + ADMIN);
let RECENT = path.join(__dirname, 'recent-phones.json');
let FFMPEG = 'ffmpeg', FFPROBE = 'ffprobe', host = {}; // host: hooks supplied by the desktop app
const PUB = path.join(__dirname, 'public'), MODS = path.join(__dirname, 'node_modules');
const VIDEO = /\.(mkv|mp4|m4v|mov|webm|avi|ts|m2ts|wmv|flv|mpg|mpeg)$/i;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.m4s': 'video/iso.segment', '.mp4': 'video/mp4', '.vtt': 'text/vtt; charset=utf-8' };
const STATIC = {
  'app.css': PUB + '/app.css', 'app.js': PUB + '/app.js', 'phones.js': PUB + '/phones.js', 'phone.css': PUB + '/phone.css', 'phone.js': PUB + '/phone.js',
  'lib.js': PUB + '/lib.js',
  'hls.js': MODS + '/hls.js/dist/hls.min.js',
  'font.woff2': MODS + '/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2'
};

const library = new Map(); // id -> { id, path, title, detail, size, mtime }
let session = null;        // { token, url, qr, phone, items, viewer }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- helpers ---------- */
function send(res, status, body = '', type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
}
const json = (res, data, status = 200) => send(res, status, JSON.stringify(data), 'application/json');
function readBody(req) {
  return new Promise((ok, no) => {
    let s = '';
    req.on('data', d => { s += d; if (s.length > 1e5) { no(new Error('Request too large')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } });
    req.on('error', no);
  });
}
function sendFile(req, res, file, cache = 'no-store') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404);
    let start = 0, end = st.size - 1, status = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], end); } else start = Math.max(0, st.size - +m[2]);
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      status = 206;
    }
    const h = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
    if (status === 206) h['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    res.writeHead(status, h);
    if (req.method === 'HEAD' || !st.size) return res.end();
    pipeline(fs.createReadStream(file, { start, end }), res, () => {});
  });
}
function lanIp() { // address of the default route; a UDP connect sends no packets
  return new Promise(ok => {
    const s = dgram.createSocket('udp4');
    const fin = ip => { try { s.close(); } catch {} ok(ip); };
    s.on('error', () => fin(null));
    s.connect(53, '192.0.2.1', () => fin(s.address().address));
  });
}

/* ---------- library ---------- */
async function addFile(p) {
  const st = await fsp.stat(p);
  if (!st.isFile() || !VIDEO.test(p)) return null;
  const id = crypto.createHash('sha1').update(p.toLowerCase()).digest('hex').slice(0, 12);
  const f = { id, path: p, ...cleanTitle(path.basename(p)), size: st.size, mtime: st.mtimeMs };
  library.set(id, f);
  return f;
}
async function scan(dir, depth, out) {
  let list; try { list = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth) await scan(p, depth - 1, out); }
    else if (VIDEO.test(e.name)) { const f = await addFile(p).catch(() => null); if (f && f.size > 5e6) out.push(f); }
  }
}
const pub = f => ({ id: f.id, title: f.title, detail: f.detail, size: f.size, file: path.basename(f.path) });
async function getLibrary() {
  const out = [];
  await Promise.all(['Downloads', 'Videos', 'Desktop'].map(d => scan(path.join(os.homedir(), d), 3, out)));
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 300).map(pub);
}
let dialogOpen = false;
const addAll = async paths => (await Promise.all(paths.map(p => addFile(p).catch(() => null)))).filter(Boolean).map(pub);
async function browse() {
  if (dialogOpen) return [];
  dialogOpen = true;
  if (host.browse) { try { return await addAll(await host.browse()); } finally { dialogOpen = false; } }
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms;
$o=New-Object Windows.Forms.Form -Property @{TopMost=$true;ShowInTaskbar=$false;Opacity=0;StartPosition='CenterScreen'}; $o.Show(); $o.Activate();
$d=New-Object Windows.Forms.OpenFileDialog -Property @{Multiselect=$true;Title='Choose videos';Filter='Videos|*.mkv;*.mp4;*.m4v;*.mov;*.webm;*.avi;*.ts;*.m2ts;*.wmv;*.flv;*.mpg;*.mpeg'};
if($d.ShowDialog($o) -eq 'OK'){ $d.FileNames | ForEach-Object { $_ } }; $o.Close()`;
  return new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { encoding: 'utf8' }, async (e, out) => {
    dialogOpen = false;
    ok(await addAll((out || '').split(/\r?\n/).filter(Boolean)));
  }));
}

/* ---------- thumbnails (two at a time, kept in memory) ---------- */
const thumbs = new Map(); let thumbBusy = 0; const thumbQueue = [];
function pumpThumbs() {
  while (thumbBusy < 2 && thumbQueue.length) {
    const { f, ok } = thumbQueue.shift(); thumbBusy++;
    const grab = (at, next) => execFile(FFMPEG, ['-v', 'error', '-ss', at, '-i', f.path, '-map', '0:V:0', '-frames:v', '1', '-vf', 'scale=320:-2', '-f', 'mjpeg', '-'],
      { encoding: 'buffer', maxBuffer: 5e6, timeout: 15000, windowsHide: true }, (e, out) => next(out && out.length ? out : null));
    const fin = b => { thumbBusy--; ok(b); pumpThumbs(); };
    grab('240', b => b ? fin(b) : grab('1', fin));
  }
}
function thumb(f) {
  if (!thumbs.has(f.id)) thumbs.set(f.id, new Promise(ok => { thumbQueue.push({ f, ok }); pumpThumbs(); }));
  return thumbs.get(f.id);
}

/* ---------- preparing videos ---------- */
function probe(p) {
  return new Promise((ok, no) => execFile(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', p], { maxBuffer: 2e7, timeout: 30000, windowsHide: true },
    (e, out) => { if (e) return no(new Error('This file could not be read as a video.')); try { ok(JSON.parse(out)); } catch (x) { no(x); } }));
}
function start(item, encoder = 'h264_amf') {
  if (item.state === 'working' || item.state === 'done') return;
  item.state = 'working'; item.progress = 0; item.error = '';
  item.run = (item.run || 0) + 1;
  item.dir = path.join(CACHE, `${item.key}-${item.run}`);
  fs.mkdirSync(item.dir, { recursive: true });
  const p = spawn(FFMPEG, ffmpegArgs(item.file.path, item.plan, encoder), { cwd: item.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  item.proc = p; let err = '', settled = false;
  p.stdout.on('data', d => { const m = [...String(d).matchAll(/out_time_us=(\d+)/g)].pop(); if (m) item.progress = Math.min(1, m[1] / 1e6 / item.plan.duration); });
  p.stderr.on('data', d => { err = (err + d).slice(-2000); });
  const finish = code => {
    if (settled) return; settled = true;
    if (item.proc !== p) return; // replaced or stopped
    item.proc = null;
    if (code === 0) { item.state = 'done'; item.progress = 1; }
    else {
      const produced = fs.existsSync(path.join(item.dir, 'v0.m3u8'));
      item.state = 'failed'; item.error = 'This video could not be prepared.';
      console.error(`ffmpeg stopped with code ${code} at ${Math.round(item.progress * 100)}%: ${item.file.path}\n${err}`);
      if (item.plan.transcode && encoder === 'h264_amf' && !produced) { rm(item.dir); return start(item, 'libx264'); }
      if (!item.retried) { item.retried = true; rm(item.dir); return start(item, encoder); } // one fresh attempt after an unexpected stop
    }
    startNext();
  };
  p.on('error', e => { err += e.message; finish(-1); });
  p.on('close', finish);
}
function startNext() {
  if (!session || session.items.some(i => i.state === 'working')) return;
  const next = session.items.find(i => i.state === 'waiting');
  if (next) start(next);
}
const rm = d => fsp.rm(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(e => console.error('cleanup', e.message));
async function halt(item) {
  const p = item.proc; item.proc = null;
  if (p && p.exitCode === null) { const gone = new Promise(r => p.once('close', r)); p.kill(); await Promise.race([gone, sleep(3000)]); }
  if (item.dir) await rm(item.dir);
}
async function stop() {
  const s = session; session = null;
  if (s) await Promise.all(s.items.map(halt));
}
let turn = Promise.resolve(); // one ticket at a time
const createTicket = d => { const r = turn.then(() => makeTicket(d)); turn = r.catch(() => {}); return r; };
async function makeTicket({ ids, phone }) {
  const model = PHONES.find(p => p.id === phone);
  const files = (Array.isArray(ids) ? ids : []).map(i => library.get(i)).filter(Boolean);
  if (!model || !files.length) throw new Error('Choose at least one video and a phone.');
  const ip = await lanIp();
  if (!ip) throw new Error('This laptop is not on a network. Connect to WiFi, then try again.');
  const probes = await Promise.all(files.map(f => probe(f.path)));
  const plans = probes.map(p => planFor(p, model));
  await stop();
  await fsp.mkdir(CACHE, { recursive: true });
  const disk = await fsp.statfs(CACHE), need = files.reduce((n, f) => n + f.size * 1.15, 0) + 2e9;
  if (disk.bavail * disk.bsize < need) throw new Error(`These videos need about ${Math.ceil(need / 1e9)} GB of free space on this laptop while they play.`);
  const token = crypto.randomBytes(9).toString('base64url');
  const url = `http://${ip}:${LAN}/${token}/`;
  const qr = await qrFor(url);
  session = { token, url, qr, phone: model, viewer: null, items: files.map((file, i) => ({ key: `${token}-${i}`, file, plan: plans[i], state: 'waiting', progress: 0 })) };
  let recent = []; try { recent = JSON.parse(await fsp.readFile(RECENT, 'utf8')); } catch {}
  await fsp.writeFile(RECENT, JSON.stringify([phone, ...recent.filter(x => x !== phone)].slice(0, 3)));
  startNext();
  return status();
}
const qrFor = url => QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#240f2c', light: '#ffffff' } });

/* ---------- phone library: a lasting link to every listed video, off until turned on ---------- */
let lib = null; // { key, phone }
const libFile = () => path.join(path.dirname(RECENT), 'phone-library.json');
async function libInfo() {
  const ip = lib && await lanIp();
  if (!lib) return { on: false };
  const url = ip && `http://${ip}:${LAN}/${lib.key}/`;
  return { on: true, url, qr: url ? await qrFor(url) : '', phone: PHONES.find(p => p.id === lib.phone) };
}
async function libOn(phone) {
  if (!PHONES.some(p => p.id === phone)) throw new Error('Choose a phone first.');
  lib = { key: lib?.key || crypto.randomBytes(12).toString('base64url'), phone };
  await fsp.writeFile(libFile(), JSON.stringify(lib));
  return libInfo();
}
async function libOff() { lib = null; await fsp.rm(libFile(), { force: true }); return libInfo(); }
async function libRequest(req, res, a, b) {
  if (req.method === 'POST' && a === 'play') {
    const { id } = await readBody(req).catch(() => ({})), v = session?.viewer;
    if (v && Date.now() - v.seen < 12000 && v.ip !== req.socket.remoteAddress) return json(res, { error: 'Another phone is watching right now. Stop it there or on the laptop first.' }, 409);
    try { return json(res, { path: new URL((await createTicket({ ids: [id], phone: lib.phone })).url).pathname }); } catch (e) { return json(res, { error: e.message }, 400); }
  }
  if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405);
  if (!a) return sendFile(req, res, PUB + '/lib.html');
  if (a === 'list') return json(res, (await getLibrary()).map(({ id, title, detail }) => ({ id, title, detail })));
  if (a === 'thumb') { const f = library.get(b), t = f && await thumb(f); return t ? send(res, 200, t, 'image/jpeg') : send(res, 404); }
  if (['phone.css', 'lib.js', 'font.woff2'].includes(a)) return sendFile(req, res, STATIC[a]);
  send(res, 404);
}
function status() {
  if (!session) return { active: false };
  const v = session.viewer;
  const { ip, ...shown } = v || {};
  return { active: true, url: session.url, qr: session.qr, phone: session.phone,
    items: session.items.map(i => ({ id: i.file.id, title: i.file.title, detail: i.file.detail, state: i.state, progress: i.progress, error: i.error, converting: i.plan.transcode })),
    viewer: v && { ...shown, connected: Date.now() - v.seen < 12000 } };
}

/* ---------- control page (this laptop only) ---------- */
const admin = http.createServer(async (req, res) => {
  try {
    if (![`127.0.0.1:${ADMIN}`, `localhost:${ADMIN}`].includes(req.headers.host)) return send(res, 403);
    const p = new URL(req.url, 'http://x').pathname;
    if (req.method === 'POST') {
      if (req.headers['x-scan-to-play'] !== '1') return send(res, 403);
      if (p === '/api/browse') return json(res, await browse());
      if (p === '/api/stop') { await stop(); return json(res, status()); }
      if (p === '/api/lib/off') return json(res, await libOff());
      if (p === '/api/lib/on') { try { return json(res, await libOn((await readBody(req)).phone)); } catch (e) { return json(res, { error: e.message }, 400); } }
      if (p === '/api/ticket') {
        try { return json(res, await createTicket(await readBody(req))); } catch (e) { return json(res, { error: e.message }, 400); }
      }
      return send(res, 404);
    }
    if (p === '/') return sendFile(req, res, PUB + '/index.html');
    if (p === '/api/library') {
      let recent = []; try { recent = JSON.parse(await fsp.readFile(RECENT, 'utf8')); } catch {}
      return json(res, { files: await getLibrary(), recent });
    }
    if (p === '/api/lib') return json(res, await libInfo());
    if (p === '/api/status') return json(res, status());
    if (p.startsWith('/thumb/')) { const f = library.get(p.slice(7)); const b = f && await thumb(f); return b ? send(res, 200, b, 'image/jpeg') : send(res, 404); }
    const s = Object.hasOwn(STATIC, p.slice(1)) && STATIC[p.slice(1)];
    return s ? sendFile(req, res, s) : send(res, 404);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500); }
});

/* ---------- phone pages ---------- */
async function playlist(res, item, name) {
  start(item); // jumps the queue when the phone asks for a later video
  const run = item.run, file = path.join(item.dir, name);
  for (let n = 0; n < 100; n++) {
    if (item.run !== run || item.state === 'failed') break;
    const v0 = await fsp.readFile(path.join(item.dir, 'v0.m3u8'), 'utf8').catch(() => '');
    if ((v0.match(/#EXTINF/g) || []).length >= 2 || item.state === 'done') {
      let t = await fsp.readFile(file, 'utf8').catch(() => '');
      if (t) {
        if (name === 'master.m3u8') item.plan.audio.forEach((a, i) => { t = t.replace(`NAME="audio_${i + 1}"`, `NAME="${trackName(a, i).replace(/["\r\n]/g, '')}"`); });
        t = t.replace(/(#EXT-X-VERSION:\d+\r?\n)/, '$1#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n');
        return send(res, 200, t, TYPES['.m3u8']);
      }
    }
    await sleep(200);
  }
  send(res, item.state === 'failed' ? 500 : 503);
}
const phone = http.createServer(async (req, res) => {
  try {
    const [, token, a = '', b, c] = new URL(req.url, 'http://x').pathname.split('/');
    if (lib && token === lib.key) return await libRequest(req, res, a, b);
    if (!session || token !== session.token) return send(res, 404, '<!doctype html><meta name="viewport" content="width=device-width"><title>Ticket ended</title><body style="font:20px system-ui;padding:32px;background:#240f2c;color:#ffe3ea"><p>This ticket has ended. Make a new one on the laptop, then scan it.', 'text/html; charset=utf-8');
    const s = session;
    if (req.method === 'POST') {
      const d = await readBody(req).catch(() => ({})), item = s.items[d.i];
      if (!item) return send(res, 400);
      if (a === 'beat') { s.viewer = { i: +d.i, time: +d.time || 0, paused: !!d.paused, seen: Date.now(), ip: req.socket.remoteAddress }; return json(res, {}); }
      if (a === 'convert') { // phone could not decode the original: convert to plain H.264
        if (item.plan.transcode) return json(res, { ok: false });
        item.plan = { ...item.plan, transcode: true, fmp4: false };
        await halt(item); item.state = 'waiting'; start(item);
        return json(res, { ok: true });
      }
      return send(res, 404);
    }
    if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405);
    if (!a) return sendFile(req, res, PUB + '/phone.html');
    if (a === 'info') return json(res, { kind: s.phone.kind, items: s.items.map(i => ({ id: i.file.id, title: i.file.title, detail: i.file.detail, state: i.state, progress: i.progress, duration: i.plan.duration,
      audio: i.plan.audio.map(trackName), subs: i.plan.subs.map(trackName) })) });
    if (a === 'm') {
      const item = s.items[b];
      if (!item || !/^(master\.m3u8|v\d+\.m3u8|s\d+_\d+\.(ts|m4s)|init_\d+\.mp4|sub\d+\.vtt)$/.test(c || '')) return send(res, 404);
      if (c.endsWith('.m3u8')) return playlist(res, item, c);
      if (!item.dir || (c.endsWith('.vtt') && item.state !== 'done')) return send(res, 404);
      return sendFile(req, res, path.join(item.dir, c));
    }
    if (['phone.css', 'phone.js', 'hls.js', 'font.woff2'].includes(a)) return sendFile(req, res, STATIC[a]);
    send(res, 404);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500); }
});

/* ---------- start ---------- */
const HOME = `http://127.0.0.1:${ADMIN}/`;
function openWindow() {
  if (process.argv.includes('--no-open')) return;
  const edge = ['ProgramFiles(x86)', 'ProgramFiles'].map(k => path.join(process.env[k] || '', 'Microsoft/Edge/Application/msedge.exe')).find(p => fs.existsSync(p));
  const c = edge ? spawn(edge, [`--app=${HOME}`, '--window-size=1240,860'], { detached: true, stdio: 'ignore' }) : spawn('explorer.exe', [HOME], { detached: true, stdio: 'ignore' });
  c.on('error', () => {}); c.unref();
}
function begin(options = {}) {
  host = options;
  if (host.dataDir) RECENT = path.join(host.dataDir, 'recent-phones.json');
  if (host.binDir) { FFMPEG = path.join(host.binDir, 'ffmpeg.exe'); FFPROBE = path.join(host.binDir, 'ffprobe.exe'); }
  try { lib = JSON.parse(fs.readFileSync(libFile(), 'utf8')); } catch {}
  return new Promise((ok, no) => {
    admin.once('error', no); phone.once('error', no);
    admin.listen(ADMIN, '127.0.0.1', async () => {
      await rm(CACHE); // left over from a previous run
      phone.listen(LAN, process.env.LAN_HOST || '0.0.0.0', () => ok(HOME));
    });
  });
}
module.exports = { begin, stop, status, HOME, libraryOn: () => !!lib };

if (require.main === module) {
  begin().then(() => { console.log(`Scan to Play is running at ${HOME}\nClose this window to stop it.`); openWindow(); }, e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log('Already running.'); openWindow(); setTimeout(() => process.exit(0), 500);
  });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { await stop(); process.exit(0); });
}
