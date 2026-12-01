const { app, BrowserWindow, ipcMain, Menu, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_URL = 'https://arenalob.com';

const configFile = () => path.join(app.getPath('userData'), 'config.json');
function loadConfig() { try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch { return {}; } }
function saveConfig(cfg) { fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2)); }

let win;

function printSilent(webContents, opts = {}) {
  const cfg = loadConfig();
  const deviceName = opts.printer || cfg.printer || undefined;
  return new Promise((resolve) => {
    webContents.print({
      silent: true, printBackground: true, deviceName,
      margins: { marginType: 'none' }, copies: opts.copies || 1,
      ...(opts.pageSize ? { pageSize: opts.pageSize } : {}),
    }, (success, failureReason) => resolve({ success, failureReason }));
  });
}

ipcMain.handle('print:current', (e, opts) => printSilent(e.sender, opts));
ipcMain.handle('print:html', async (_e, html, opts = {}) => {
  const printWin = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    return await printSilent(printWin.webContents, opts);
  } finally { printWin.close(); }
});
ipcMain.handle('printers:list', (e) => e.sender.getPrintersAsync());
ipcMain.handle('printers:get', () => loadConfig().printer || null);
ipcMain.handle('printers:set', (_e, name) => { const c = loadConfig(); c.printer = name; saveConfig(c); buildMenu(); return true; });

async function buildMenu() {
  const printers = win ? await win.webContents.getPrintersAsync() : [];
  const current = loadConfig().printer;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Impressora', submenu: [
      { label: 'Padrão do Windows', type: 'radio', checked: !current,
        click: () => { const c = loadConfig(); delete c.printer; saveConfig(c); buildMenu(); } },
      { type: 'separator' },
      ...printers.map((p) => ({ label: p.displayName || p.name, type: 'radio', checked: current === p.name,
        click: () => { const c = loadConfig(); c.printer = p.name; saveConfig(c); buildMenu(); } })),
      { type: 'separator' },
      { label: 'Atualizar lista', click: () => buildMenu() },
      { label: 'Imprimir teste', click: async () => {
        const r = await printSilent(win.webContents);
        if (!r.success) dialog.showErrorBox('Falha na impressão', String(r.failureReason)); } },
    ] },
    { label: 'Exibir', submenu: [
      { role: 'reload', label: 'Recarregar' }, { role: 'togglefullscreen', label: 'Tela cheia' },
      { role: 'zoomIn', label: 'Aumentar zoom' }, { role: 'zoomOut', label: 'Diminuir zoom' },
      { role: 'resetZoom', label: 'Zoom normal' }, { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' },
    ] },
  ]));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, title: 'Arena LOB', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.maximize();
  win.loadURL(APP_URL + '/entrar');
  win.webContents.on('did-finish-load', () => {
    win.webContents.executeJavaScript('window.print = () => window.electronAPI && window.electronAPI.printCurrent();');
  });
  win.webContents.on('did-fail-load', (_e, code, _d, _u, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    win.loadFile(path.join(__dirname, 'offline.html'));
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(APP_URL)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  buildMenu();
}

ipcMain.handle('app:retry', () => win.loadURL(APP_URL + '/entrar'));

if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
