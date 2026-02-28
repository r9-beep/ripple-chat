const { app, BrowserWindow, ipcMain, shell, dialog, Notification, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let mainWindow;
let backendProcess = null;

function getServerEntry() {
  return path.join(__dirname, 'server', 'server.js');
}

function startBackend() {
  const entry = getServerEntry();
  const cwd = path.dirname(entry);

  backendProcess = spawn(process.execPath, [entry], {
    cwd,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      PORT: '3443',
      HTTP_PORT: '3080'
    }
  });

  backendProcess.on('error', () => {});
}

function stopBackend() {
  if (backendProcess && !backendProcess.killed) {
    try { backendProcess.kill(); } catch {}
  }
  backendProcess = null;
}

// Trust our own self-signed cert for localhost only
app.commandLine.appendSwitch('ignore-certificate-errors-spki-list', '');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {}
  return {};
}
function saveConfig(data) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2));
}

function waitForServer(url, attempts = 0) {
  const { net } = require('electron');
  return new Promise((resolve) => {
    const try_ = () => {
      const req = net.request({ url, method: 'GET' });
      req.on('response', () => resolve());
      req.on('error', () => {
        if (attempts > 40) resolve(); // give up after 20s, let window show error
        else setTimeout(() => waitForServer(url, attempts + 1).then(resolve), 500);
      });
      req.end();
    };
    try_();
  });
}

function createWindow() {
  // Trust localhost self-signed cert inside Electron
  session.defaultSession.setCertificateVerifyProc((req, callback) => {
    if (req.hostname === 'localhost') callback(0);
    else callback(-3);
  });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: '#0a0b0f',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false
    },
    icon: fs.existsSync(path.join(__dirname, 'icon.ico'))
      ? path.join(__dirname, 'icon.ico') : undefined
  });

  // Load our secure frontend served by the HTTPS server
  mainWindow.loadURL('https://localhost:3443');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(async () => {
  startBackend();
  // Wait for server to be ready before showing window
  await waitForServer('https://localhost:3443');
  createWindow();
});

app.on('window-all-closed', () => {
  stopBackend();
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => { if (!mainWindow) createWindow(); });
app.on('before-quit', stopBackend);

// IPC handlers
ipcMain.handle('config:load', () => loadConfig());
ipcMain.handle('config:save', (_, data) => { saveConfig(data); return true; });
ipcMain.handle('window:minimize', () => mainWindow?.minimize());
ipcMain.handle('window:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.handle('window:close', () => mainWindow?.close());
ipcMain.handle('notification:show', (_, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title, body }).show();
});
ipcMain.handle('link:open', (_, url) => shell.openExternal(url));
ipcMain.handle('file:pick', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'All Files', extensions: ['*'] },
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] },
    ]
  });
  if (result.canceled || !result.filePaths.length) return null;
  const filePath = result.filePaths[0];
  const buffer = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const imageExts = ['.jpg','.jpeg','.png','.gif','.webp','.svg'];
  const videoExts = ['.mp4','.webm','.ogg','.mov'];
  const audioExts = ['.mp3','.wav','.flac'];
  let type = 'application/octet-stream';
  if (imageExts.includes(ext)) type = 'image/' + ext.slice(1).replace('jpg','jpeg');
  else if (videoExts.includes(ext)) type = 'video/' + ext.slice(1);
  else if (audioExts.includes(ext)) type = 'audio/' + ext.slice(1);
  return { name: path.basename(filePath), type, data: buffer.toString('base64') };
});
