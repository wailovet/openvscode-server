import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import { ServerManager } from './server-manager';

let mainWindow: BrowserWindow | null = null;
let serverManager: ServerManager | null = null;
let isQuitting = false;

async function createWindow(serverUrl: string) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    title: 'OpenVSCode Server',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(serverUrl);

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startClientMode() {
  const mgr = new ServerManager('client');
  serverManager = mgr;

  const url = mgr.getServerUrl();
  if (!url) {
    console.error('[client] Server port file not found. Is the server running? (use --server)');
    app.quit();
    return;
  }

  createWindow(url);

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('activate', () => {
    if (mainWindow) mainWindow.show();
  });
}

async function startServerMode() {
  const mgr = new ServerManager('server');
  serverManager = mgr;

  mgr.on('started', (port) => {
    console.log(`[server] VSCode Server running on port ${port}`);
  });

  mgr.on('error', (error) => {
    console.error('[server] Error:', error.message);
  });

  mgr.on('exit', (code) => {
    console.log(`[server] Process exited with code ${code}`);
  });

  mgr.createTray();

  try {
    await mgr.start();
    console.log('[server] Server started, running in tray.');
  } catch (err) {
    console.error('[server] Failed to start:', err);
    app.quit();
  }
}

const args = process.argv.slice(2);
const isServerMode = args.includes('--server');

app.on('ready', () => {
  ipcMain.handle('server:getUrl', () => serverManager?.getServerUrl() ?? null);
  ipcMain.handle('server:getStatus', () => serverManager?.getStatus() ?? 'stopped');
  ipcMain.handle('server:restart', () => serverManager?.restart());

  if (isServerMode) {
    startServerMode();
  } else {
    startClientMode();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (serverManager) {
    serverManager.stop();
  }
});
