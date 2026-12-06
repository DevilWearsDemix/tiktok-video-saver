const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
let win, store, dataDir, folder, history = [], queue = [], busy = false, child;
const tool = path.join(__dirname, '..', 'bin', 'yt-dlp.exe');
function save() {
  fs.writeFileSync(store + '.tmp', JSON.stringify({ folder, history }, null, 2));
  fs.renameSync(store + '.tmp', store);
}
function state() {
  return { folder, queue, history: history.map(h => ({ ...h, exists: fs.existsSync(h.file), media: pathToFileURL(h.file).href, cover: h.cover && fs.existsSync(h.cover) ? pathToFileURL(h.cover).href : null })) };
}
function emit() { if (win && !win.isDestroyed()) win.webContents.send('state', state()); }
function run(args, progress) {
  return new Promise((resolve, reject) => {
    let output = '', errors = '';
    child = spawn(tool, args, { windowsHide: true });
    const timer = setTimeout(() => child?.kill(), 300000);
    child.stdout.on('data', data => { output += data; if (output.length > 2000000) output = output.slice(-2000000); progress?.(data.toString()); });
    child.stderr.on('data', data => { errors = (errors + data).slice(-6000); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); child = null; code === 0 ? resolve(output) : reject(new Error(errors.trim() || `Загрузка прервана (код ${code})`)); });
  });
}
async function processQueue() {
  if (busy) return;
  busy = true;
  while (queue.some(q => q.status === 'waiting')) {
    const item = queue.find(q => q.status === 'waiting');
    item.status = 'loading'; item.message = 'Получаем видео…'; emit();
    try {
      const target = path.join(dataDir, item.id);
      fs.mkdirSync(folder, { recursive: true });
      const output = await run(['--ignore-config', '--no-playlist', '--no-warnings', '--socket-timeout', '30', '--retries', '2', '--newline', '--progress', '--no-simulate', '-f', 'best[ext=mp4][vcodec=h264][format_id!=download]/best[format_id!=download]', '--write-thumbnail', '--write-info-json', '-o', target + '.%(ext)s', '--print', 'after_move:filepath', '--', item.url], chunk => {
        const lines = chunk.split(/[\r\n]/).filter(l => l.includes('[download]'));
        if (lines.length) { item.message = lines.at(-1); emit(); }
      });
      const stagedFile = output.split(/\r?\n/).map(s => s.trim()).find(s => s.startsWith(target) && fs.existsSync(s));
      if (!stagedFile) throw new Error('Файл не найден после загрузки.');
      const file = path.join(folder, item.id + path.extname(stagedFile));
      fs.copyFileSync(stagedFile, file, fs.constants.COPYFILE_EXCL);
      fs.unlinkSync(stagedFile);
      let info = {};
      try { info = JSON.parse(fs.readFileSync(target + '.info.json', 'utf8')); } catch {}
      const coverName = fs.readdirSync(dataDir).find(name => name.startsWith(item.id + '.') && /\.(jpg|jpeg|webp|png|image)$/i.test(name));
      // Keep covers in app storage so deleting the video does not erase its history thumbnail.
      let cover = null;
      if (coverName) {
        cover = path.join(path.dirname(store), item.id + path.extname(coverName));
        cover = path.join(dataDir, coverName);
      }
      history.unshift({ id: item.id, url: item.url, title: info.title || 'TikTok', date: new Date().toISOString(), file, cover });
      save(); item.status = 'done'; item.message = 'Скачано';
    } catch (error) { item.status = 'error'; item.message = error.message; }
    emit();
  }
  busy = false;
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.whenReady().then(() => {
    dataDir = path.join(app.isPackaged ? path.dirname(app.getPath('exe')) : path.join(__dirname, '..'), 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    store = path.join(dataDir, 'history.json');
    const legacyStore = path.join(app.getPath('userData'), 'history.json');
    if (!fs.existsSync(store) && fs.existsSync(legacyStore)) {
      const legacy = JSON.parse(fs.readFileSync(legacyStore, 'utf8'));
      for (const entry of legacy.history || []) {
        if (entry.cover && fs.existsSync(entry.cover)) {
          const destination = path.join(dataDir, entry.id + path.extname(entry.cover));
          fs.copyFileSync(entry.cover, destination); entry.cover = destination;
        }
      }
      fs.writeFileSync(store, JSON.stringify({ folder: app.getPath('downloads'), history: legacy.history || [] }));
    }
    folder = app.getPath('downloads');
    if (fs.existsSync(store)) {
      try { const data = JSON.parse(fs.readFileSync(store, 'utf8')); history = data.history || []; folder = data.folder || folder; }
      catch { dialog.showErrorBox('История повреждена', 'Приложение не будет перезаписывать повреждённую историю.'); app.quit(); return; }
    }
    ipcMain.handle('state', () => state());
    ipcMain.handle('enqueue', (_, text) => {
      const urls = [...new Set(String(text).split(/[;\r\n]+/).map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean))];
      if (!urls.length || urls.length > 100) throw new Error('Вставь от 1 до 100 ссылок.');
      for (const value of urls) {
        const url = new URL(value);
        if (url.protocol !== 'https:' || !['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com'].includes(url.hostname)) throw new Error('Нужны HTTPS-ссылки TikTok.');
      }
      for (const url of urls) queue.push({ id: crypto.randomUUID(), url, status: 'waiting', message: 'В очереди' });
      emit(); void processQueue();
      return true;
    });
    ipcMain.handle('remove-history', (_, id) => {
      const previous = history;
      history = history.filter(entry => entry.id !== id);
      try { save(); } catch (error) { history = previous; throw error; }
      emit(); return true;
    });
    ipcMain.handle('reveal', (_, id) => {
      const entry = history.find(h => h.id === id);
      if (!entry || !fs.existsSync(entry.file)) { emit(); return false; }
      shell.showItemInFolder(entry.file); return true;
    });
    ipcMain.handle('folder', async () => {
      if (busy) return folder;
      const result = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
      if (!result.canceled) { folder = result.filePaths[0]; save(); emit(); }
      return folder;
    });
    win = new BrowserWindow({ width: 1050, height: 800, minWidth: 700, minHeight: 600, backgroundColor: '#111111', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    const localPage = pathToFileURL(path.join(__dirname, 'app.html')).href;
    const allowFullscreen = (contents, permission) =>
      contents === win.webContents && permission === 'fullscreen' && contents.getURL() === localPage;
    win.webContents.session.setPermissionRequestHandler((contents, permission, callback) => callback(allowFullscreen(contents, permission)));
    win.webContents.session.setPermissionCheckHandler((contents, permission) => allowFullscreen(contents, permission));
    win.on('focus', emit);
    win.on('close', event => { if (busy && dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Продолжить загрузку', 'Закрыть'], message: 'Загрузка ещё идёт. Закрыть приложение и прервать её?' }) === 0) event.preventDefault(); });
    win.loadFile(path.join(__dirname, 'app.html'));
  });
  app.on('window-all-closed', () => { child?.kill(); app.quit(); });
}
