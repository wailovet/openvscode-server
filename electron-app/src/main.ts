import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import * as http from 'http';
import { ServerManager } from './server-manager';
import { loadConfig, saveConfig, AppConfig } from './config';
import { appEvents } from './events';

let mainWindow: BrowserWindow | null = null;
let configWindow: BrowserWindow | null = null;
let serverManager: ServerManager | null = null;
let isQuitting = false;

const isServerMode = process.argv.includes('--server');

// ── Config IPC ──────────────────────────────────────────
function setupConfigIPC() {
  ipcMain.handle('config:load', () => loadConfig());
  ipcMain.handle('config:save', (_event, config: AppConfig) => {
    saveConfig(config);
    if (serverManager && serverManager.getStatus() === 'running') {
      const currentUrl = serverManager.getServerUrl();
      if (currentUrl && !currentUrl.includes(':' + config.port)) {
        console.log('[config] Port changed, restart server to apply');
      }
    }
  });
  ipcMain.handle('log:read', () => {
    const logPath = path.join(require('os').homedir(), '.openvscode', 'server.log');
    try { return require('fs').readFileSync(logPath, 'utf-8'); } catch { return '(日志文件为空)'; }
  });
}

function openConfigWindow() {
  if (configWindow) { configWindow.focus(); return; }
  configWindow = new BrowserWindow({
    width: 680,
    height: 520,
    resizable: true,
    title: '管理',
    webPreferences: {
      preload: path.join(__dirname, 'config-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  configWindow.setMenuBarVisibility(false);
  configWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    '<!DOCTYPE html>' +
    '<html><head><meta charset="utf-8"><style>' +
    '*{box-sizing:border-box}' +
    'body{font-family:"Segoe UI",sans-serif;background:#252526;color:#ccc;margin:0;padding:0;font-size:13px}' +
    '.tabs{display:flex;background:#2d2d2d;border-bottom:1px solid #3c3c3c}' +
    '.tab{padding:8px 20px;cursor:pointer;color:#888;border-bottom:2px solid transparent}' +
    '.tab.active{color:#fff;border-bottom-color:#007acc;background:#333}' +
    '.panel{display:none;padding:20px}' +
    '.panel.active{display:block}' +
    'label{display:block;margin-bottom:4px;color:#aaa;font-size:12px}' +
    'input{width:100%;padding:7px;background:#3c3c3c;border:1px solid #555;border-radius:3px;color:#ccc;font-size:13px}' +
    'input:focus{outline:none;border-color:#007acc}' +
    '.actions{margin-top:16px;display:flex;gap:8px}' +
    'button{padding:6px 20px;border:none;border-radius:3px;cursor:pointer;font-size:12px}' +
    '#save{background:#007acc;color:#fff}' +
    '#save:hover{background:#005f9e}' +
    '#cancel{background:#3c3c3c;color:#ccc}' +
    '#cancel:hover{background:#555}' +
    '#s{margin-top:8px;font-size:12px;min-height:18px}' +
    '#log{font-family:Consolas,monospace;font-size:11px;background:#1e1e1e;padding:12px;border-radius:3px;height:340px;overflow-y:auto;white-space:pre-wrap;line-height:1.6;border:1px solid #333}' +
    '.lb{display:flex;gap:6px;margin-bottom:8px}' +
    '.lb button{background:#3c3c3c;color:#ccc}' +
    '.lb button:hover{background:#555}' +
    '</style></head><body>' +
    '<div class="tabs">' +
    '<div class="tab active" onclick="st(event,1)">设置</div>' +
    '<div class="tab" onclick="st(event,2)">日志</div>' +
    '</div>' +
    '<div id="p1" class="panel active">' +
    '<label>端口号</label>' +
    '<input id="port" type="number" min="1024" max="65535" placeholder="55280" style="margin-bottom:10px">' +
    '<label>运行路径 (Node.js / Bun)</label>' +
    '<input id="bun" type="text" placeholder="留空则自动查找 bun.exe" style="margin-bottom:10px">' +
    '<label>配置目录</label>' +
    '<input id="ud" type="text" placeholder="用户配置文件位置" style="margin-bottom:10px">' +
    '<label>扩展目录</label>' +
    '<input id="ep" type="text" placeholder="留空则使用默认扩展目录" style="margin-bottom:10px">' +
    '<div class="actions"><button id="save">保存</button><button id="cancel">关闭</button></div>' +
    '<div id="s"></div>' +
    '</div>' +
    '<div id="p2" class="panel">' +
    '<div class="lb"><button onclick="rl()">刷新</button><button onclick="document.getElementById(\'log\').textContent=\'\';document.getElementById(\'lf\').value=\'\'">清空</button></div>' +
    '<div class="lb"><input id="lf" type="text" placeholder="筛选关键字..." style="font-size:12px;padding:4px 8px" oninput="fl()"></div>' +
    '<div id="log">加载中...</div>' +
    '</div>' +
    '<script>' +
    'var L=null;var RD=null;' +
    'function fl(){var el=document.getElementById("log");var kw=document.getElementById("lf").value.toLowerCase().trim();' +
    'if(!kw||!RD){el.textContent=RD||"";return}' +
    'el.textContent=RD.split("\\n").filter(function(l){return l.toLowerCase().includes(kw)}).join("\\n")||"(无匹配)"}' +
    'function st(e,n){document.querySelectorAll(".tab").forEach(function(t){t.classList.remove("active")});' +
    'document.querySelectorAll(".panel").forEach(function(p){p.classList.remove("active")});' +
    'e.target.classList.add("active");document.getElementById("p"+n).classList.add("active");' +
    'if(n===2){rl();L=setInterval(rl,2000)}else{clearInterval(L)}}' +
    'document.getElementById("save").onclick=async function(){' +
    'var p=parseInt(document.getElementById("port").value,10);var b=document.getElementById("bun").value.trim();' +
    'var u=document.getElementById("ud").value.trim();' +
    'var e=document.getElementById("ep").value.trim();' +
    'var el=document.getElementById("s");' +
    'if(isNaN(p)||p<1||p>65535){el.textContent="\u7aef\u53e3\u53f7\u5fc5\u987b\u5728 1-65535 \u4e4b\u95f4";el.style.color="#f44747";return}' +
    'el.textContent="\u4fdd\u5b58\u4e2d...";el.style.color="#888";' +
    'try{await electronConfig.save({port:p,bunPath:b,userDataDir:u,extensionsPath:e});el.textContent="\u5df2\u4fdd\u5b58\u3002\u91cd\u542f\u670d\u52a1\u7aef\u540e\u751f\u6548\u3002";el.style.color="#4ec9b0"}' +
    'catch{el.textContent="\u4fdd\u5b58\u5931\u8d25";el.style.color="#f44747"}};' +
    'document.getElementById("cancel").onclick=function(){clearInterval(L);window.close()};' +
    'async function rl(){try{var t=await electronLog.read();RD=t;var el=document.getElementById("log");var kw=document.getElementById("lf").value.toLowerCase().trim();' +
    'if(kw){el.textContent=t.split("\\n").filter(function(l){return l.toLowerCase().includes(kw)}).join("\\n")||"(无匹配)"}' +
    'else if(t!==el.getAttribute("d")){el.textContent=t||"(\u65e5\u5fd7\u6587\u4ef6\u4e3a\u7a7a)";el.setAttribute("d",t);el.scrollTop=el.scrollHeight}}' +
    'catch{el.textContent="\u8bfb\u53d6\u65e5\u5fd7\u5931\u8d25"}}' +
    '(async function(){var c=await electronConfig.load();' +
    'document.getElementById("port").value=c.port;document.getElementById("bun").value=c.bunPath||"";' +
    'document.getElementById("ud").value=c.userDataDir||"";' +
    'document.getElementById("ep").value=c.extensionsPath||"";' +
    '})();' +
    '</script></body></html>'));
  configWindow.on('closed', () => { configWindow = null; });
}

async function waitForServer(url: string, maxWait = 60000): Promise<boolean> {
  for (let i = 0; i < maxWait / 500; i++) {
    try {
      await new Promise<void>((resolve, reject) => {
        const req = http.get(url, (res) => { res.resume(); resolve(); });
        req.on('error', reject);
        req.setTimeout(2000, () => { req.destroy(); reject(new Error('timeout')); });
      });
      return true;
    } catch {
      await new Promise(r => setTimeout(r, 500));
    }
  }
  return false;
}

// ── Single instance lock ──────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // Second instance → notify first instance and quit
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// ── Lifecycle ──────────────────────────────────────────
app.on('ready', async () => {
  ipcMain.handle('server:getUrl', () => serverManager?.getServerUrl() ?? null);
  ipcMain.handle('server:getStatus', () => serverManager?.getStatus() ?? 'stopped');
  ipcMain.handle('server:restart', () => serverManager?.restart());
  setupConfigIPC();

  // Listen for config:open event from tray
  appEvents.on('config:open', () => openConfigWindow());
  appEvents.on('log:open', () => openConfigWindow());

  if (isServerMode) {
    // --server: tray only, no window
    const mgr = new ServerManager();
    serverManager = mgr;
    mgr.createTray();
    try {
      await mgr.start();
      console.log('[server] Running in tray.');
    } catch (err: any) {
      console.error('[server]', err.message);
      app.quit();
    }
    return;
  }

  // Normal mode: window + server + tray
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    title: 'OpenVSCode Server',
    show: false,
    icon: path.join(__dirname, '..', 'resources', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Show loading page
  mainWindow.loadURL('data:text/html,' + encodeURIComponent(
    '<!DOCTYPE html><html><body style="display:flex;align-items:center;justify-content:center;height:100vh;margin:0;font-family:sans-serif;background:#1e1e1e;color:#ccc"><div>Starting server...</div></body></html>'
  ));
  mainWindow.show();

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  // Start server
  const mgr = new ServerManager();
  serverManager = mgr;
  mgr.createTray();

  mgr.on('started', (port) => {
    const url = `http://localhost:${port}`;
    console.log('[app] Server ready at', url);
    mainWindow?.loadURL(url);
  });
  mgr.on('error', (err) => console.error('[app] Server error:', err.message));
  mgr.on('exit', (code) => console.log('[app] Server exited:', code));

  try {
    await mgr.start();
  } catch (err: any) {
    console.error('[app] Failed to start server:', err.message);
  }
});

app.on('window-all-closed', () => {
  // Don't quit - hide to tray
});

app.on('before-quit', () => {
  isQuitting = true;
  serverManager?.stop();
});

app.on('activate', () => {
  if (mainWindow) mainWindow.show();
});

// ── Final cleanup (guaranteed even on crash) ──────────
process.on('exit', () => {
  if (serverManager) { serverManager.stop(); }
});
