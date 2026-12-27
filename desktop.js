// Scan to Play desktop app: window, tray icon, file picker and keep-awake around server.js.
const { app, BrowserWindow, Tray, Menu, dialog, powerSaveBlocker, nativeImage, Notification } = require('electron');
const path = require('path'), fs = require('fs');
if (process.env.STP_DATA) app.setPath('userData', process.env.STP_DATA); // lets a test copy run beside the real one
app.setAppUserModelId('local.scantoplay.app');
const server = require('./server');
const ICON = path.join(__dirname, 'icon.ico');
let win, tray, quitting = false, awake = null, menuKey = '';

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function createWindow() {
  win = new BrowserWindow({ width: 1240, height: 880, minWidth: 420, minHeight: 560, title: 'Scan to Play', icon: ICON, backgroundColor: '#31143b', autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(server.HOME)) e.preventDefault(); });
  win.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    const active = server.status().active;
    if (!active && !server.libraryOn()) return quit(); // nothing is being shared, so closing means quit
    win.hide();
    new Notification({ title: active ? 'Still sharing with your phone' : 'Your phone library is still on', body: 'Scan to Play is by the clock. Right-click its icon to quit.', icon: ICON }).show();
  });
  win.loadURL(server.HOME);
}
function refresh() { // tray menu and keep-awake follow what is being shared
  const s = server.status(), watching = s.viewer?.connected;
  const need = s.active && (watching || s.items.some(i => i.state === 'working'));
  if (need && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
  if (!need && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
  const text = !s.active ? (server.libraryOn() ? 'Phone library is on' : 'Not sharing') : watching ? 'Phone connected' : 'Waiting for your phone';
  if (text === menuKey) return;
  menuKey = text;
  tray.setToolTip(`Scan to Play: ${text}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: text, enabled: false }, { type: 'separator' },
    { label: 'Open Scan to Play', click: show },
    { label: 'Stop sharing', enabled: s.active, click: () => server.stop().then(refresh) },
    { type: 'separator' }, { label: 'Quit', click: () => quit() }
  ]));
}
async function quit() {
  if (quitting) return;
  quitting = true;
  await server.stop().catch(() => {}); // ends ffmpeg and clears the prepared video
  app.exit(0);
}

if (!app.requestSingleInstanceLock()) app.exit(0);
else {
  app.on('second-instance', show);
  app.on('before-quit', e => { if (!quitting) { e.preventDefault(); quit(); } });
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const bin = path.join(process.resourcesPath, 'bin');
    try {
      await server.begin({
        dataDir: app.getPath('userData'), binDir: fs.existsSync(path.join(bin, 'ffmpeg.exe')) ? bin : null,
        browse: async () => (await dialog.showOpenDialog(win, { title: 'Choose videos', properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Videos', extensions: ['mkv', 'mp4', 'm4v', 'mov', 'webm', 'avi', 'ts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg'] }] })).filePaths
      });
    } catch (e) {
      dialog.showErrorBox('Scan to Play could not start', e.code === 'EADDRINUSE'
        ? 'Another copy is already running. Close the minimized "Scan to Play" window in the taskbar, then open this again.' : e.message);
      return app.exit(1);
    }
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.on('click', show);
    createWindow(); refresh(); setInterval(refresh, 2000);
  });
}
