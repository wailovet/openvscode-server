import { spawn, execSync, ChildProcess } from 'child_process';
import { Tray, Menu, nativeImage, app, BrowserWindow } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { EventEmitter } from 'events';
import { loadConfig, AppConfig } from './config';
import * as os from 'os';
import { appEvents } from './events';

const DEFAULT_PORT = 55280;
const MAX_RESTARTS = 3;

// ── Logger ──────────────────────────────────────────────
function getLogPath(): string {
  const dir = path.join(os.homedir(), '.openvscode');
  return path.join(dir, 'server.log');
}

function ensureLogDir(): void {
  const dir = path.join(os.homedir(), '.openvscode');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function log(prefix: string, msg: string) {
  const line = `[${new Date().toISOString()}] [${prefix}] ${msg}`;
  console.log(line);
  try {
    const logPath = getLogPath();
    ensureLogDir();
    fs.appendFileSync(logPath, line + '\n', 'utf-8');
  } catch {}
}

// ── Windows Job Object ──────────────────────────────────
let windowsJob: any = null;
function ensureJob(): void {
  if (windowsJob || process.platform !== 'win32') return;
  try {
    const { Job } = require('electron-job-addon');
    const job = new Job();
    job.create('OVSCodeServer_Job_' + Date.now());
    job.setKillOnJobClose(true);
    windowsJob = job;
    log('job', 'Windows Job Object created');
  } catch (err) {
    log('job', 'Job Object not available: ' + (err as any).message);
  }
}

function getAppDir(): string {
  if (app.isPackaged) return path.dirname(process.execPath);
  return path.resolve(__dirname, '..');
}

function getServerDir(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'server');
  return path.resolve(getAppDir(), '..');
}

function findBun(config: AppConfig): string | null {
  if (config.bunPath && fs.existsSync(config.bunPath)) return config.bunPath;
  const candidates = [
    path.join(getAppDir(), 'bun.exe'),
    path.join(path.dirname(process.execPath), 'bun.exe'),
    path.join(getServerDir(), 'bun.exe'),
    'D:\\bun.exe',  // 用户指定的位置
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  // Fallback: try PATH
  try {
    const found = execSync('where bun.exe 2>nul', { encoding: 'utf-8' as BufferEncoding, shell: true as any }).trim().split('\n')[0];
    if (found && fs.existsSync(found.trim())) return found.trim();
  } catch { }
  return null;
}

export class ServerManager extends EventEmitter {
  private serverDir: string;
  private serverProcess: ChildProcess | null = null;
  private tray: Tray | null = null;
  private serverPort: number | null = null;
  private restartCount = 0;
  private stopping = false;

  constructor() {
    super();
    this.serverDir = getServerDir();
  }

  async start(): Promise<void> {
    if (this.serverProcess || this.stopping) return;

    const config = loadConfig();
    const port = config.port || DEFAULT_PORT;

    const serverEntry = path.join(this.serverDir, 'out', 'server-main.js');
    if (!fs.existsSync(serverEntry)) {
      throw new Error(
        `Server entry not found: ${serverEntry}\n` +
        (app.isPackaged ? 'Server resources missing from the package.' : 'Run "npm run gulp compile-client" first.')
      );
    }

    const bunPath = findBun(config);
    if (!bunPath) {
      const msg = 'bun.exe not found. Set the path in 设置 → Bun 路径.';
      log('server', msg);
      throw new Error(msg);
    }

    log('server', `Starting on port ${port} using ${bunPath}`);
    log('server', `serverDir: ${getServerDir()}`);
    log('server', `builtin-extensions path: ${path.join(getServerDir(), '..', 'extensions')}`);

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      VSCODE_DEV: '1',
      VSCODE_SERVER_PORT: String(port),
      BUN_TELEMETRY_OPTOUT: '1',
    };

    return new Promise((resolve, reject) => {
      ensureJob();
      const bundledExtDir = path.join(getServerDir(), 'extensions');
      let userExtDir = bundledExtDir;
      if (config.extensionsPath && fs.existsSync(config.extensionsPath)) {
        userExtDir = config.extensionsPath;
        log('server', `using user extensions dir: ${userExtDir}`);
        // Merge bundled extensions into user extensions dir (first-run only)
        if (fs.existsSync(bundledExtDir)) {
          var entries = fs.readdirSync(bundledExtDir).filter(function(f) { return f !== '.gitkeep'; });
          for (var i = 0; i < entries.length; i++) {
            var entry = entries[i];
            var dst = path.join(userExtDir, entry);
            if (!fs.existsSync(dst)) {
              var src = path.join(bundledExtDir, entry);
              try {
                if (fs.statSync(src).isDirectory()) {
                  require('child_process').execSync('xcopy "' + src + '" "' + dst + '" /E /I /Y >nul 2>nul', { shell: true });
                } else {
                  fs.copyFileSync(src, dst);
                }
                log('server', '  merged bundled extension: ' + entry);
              } catch (e) {
                log('server', '  failed to merge: ' + entry + ' - ' + (e as any).message);
              }
            }
          }
        }
      }
      log('server', `--extensions-dir = ${userExtDir}`);
      log('server', `exists = ${fs.existsSync(userExtDir)}`);
      if (fs.existsSync(userExtDir)) {
        const entries = fs.readdirSync(userExtDir).filter(function(f) { return f !== '.gitkeep'; });
        log('server', `extensions count = ${entries.length}`);
      }
      const serverArgs = [
        serverEntry, '--without-connection-token', '--user-data-dir', config.userDataDir,
        '--extensions-dir', userExtDir,
      ];
      const proc = spawn(bunPath, serverArgs, {
        env,
        cwd: this.serverDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });

      let started = false;

      proc.stdout?.on('data', (data: Buffer) => {
        const output = data.toString().trim();
        if (output) log('server', output);

        const match = output.match(/Extension host agent listening on (\d+)/);
        if (match && !started) {
          started = true;
          this.restartCount = 0;
          this.serverPort = parseInt(match[1], 10);
          this.updateTrayMenu();
          this.emit('started', this.serverPort);
          resolve();
        }
      });

      proc.stderr?.on('data', (data: Buffer) => {
        const text = data.toString().trim();
        if (text) log('server:err', text);
      });

      proc.on('error', (err) => {
        this.emit('error', err);
        if (!started) reject(err);
      });

      proc.on('exit', (code) => {
        this.serverProcess = null;
        if (!this.stopping && !started) {
          // Exited before emitting 'started' - treat as failure
          reject(new Error(`Server exited with code ${code} before ready`));
          return;
        }
        this.serverPort = null;
        this.updateTrayMenu();
        this.emit('exit', code ?? -1);

        if (!this.stopping && this.restartCount < MAX_RESTARTS) {
          this.restartCount++;
          log('server', `Auto-restart (${this.restartCount}/${MAX_RESTARTS})...`);
          this.start().catch(err => console.error('[server] Restart failed:', err));
        }
      });

      this.serverProcess = proc;

      // Assign to Windows Job Object for guaranteed cleanup
      if (windowsJob && proc.pid) {
        try { windowsJob.addProcessById(proc.pid); } catch { }
      }

      setTimeout(() => {
        if (!started) { proc.kill(); reject(new Error('Server start timeout (30s)')); }
      }, 30000);
    });
  }

  stop(): void {
    this.stopping = true;
    if (this.serverProcess) {
      // Windows: use taskkill to kill the whole process tree
      if (process.platform === 'win32') {
        try { execSync(`taskkill /pid ${this.serverProcess.pid} /t /f 2>nul`, { shell: true as any }); } catch { }
      } else {
        this.serverProcess.kill('SIGTERM');
      }
      this.serverProcess = null;
    }
    this.serverPort = null;
    this.updateTrayMenu();
  }

  restart(): void {
    this.stopping = false;
    this.restartCount = 0;
    if (this.serverProcess) {
      if (process.platform === 'win32') {
        try { execSync(`taskkill /pid ${this.serverProcess.pid} /t /f 2>nul`, { shell: true as any }); } catch { }
      } else {
        this.serverProcess.kill('SIGTERM');
      }
      this.serverProcess = null;
    }
    this.serverPort = null;
    setTimeout(() => {
      this.start().catch(err => console.error('[server] Restart failed:', err));
    }, 1000);
  }

  getServerUrl(): string | null {
    return this.serverPort ? `http://localhost:${this.serverPort}` : null;
  }

  getStatus(): 'stopped' | 'starting' | 'running' {
    if (this.serverProcess && this.serverPort) return 'running';
    if (this.serverProcess) return 'starting';
    return 'stopped';
  }

  createTray(): void {
    // icon.png is inside app.asar - resolve via __dirname
    const iconPath = path.resolve(__dirname, '..', 'resources', 'icon.png');
    const fallbackPath = path.join(getAppDir(), 'resources', 'icon.png');
    const usePath = fs.existsSync(iconPath) ? iconPath :
                    fs.existsSync(fallbackPath) ? fallbackPath : null;
    const trayIcon = usePath
      ? nativeImage.createFromPath(usePath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();
    this.tray = new Tray(trayIcon);
    this.tray.setToolTip('OpenVSCode Server');
    if (process.platform === 'darwin') this.tray.setIgnoreDoubleClickEvents(true);

    this.tray.on('double-click', () => {
      const wins = require('electron').BrowserWindow.getAllWindows();
      if (wins.length > 0) { wins[0].show(); wins[0].focus(); }
    });

    this.updateTrayMenu();
  }

  private updateTrayMenu(): void {
    if (!this.tray) return;
    const status = this.getStatus();
    const labels: Record<string, string> = {
      stopped: '● 已停止', starting: '◌ 启动中...', running: '● 运行中',
    };

    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: `服务端: ${labels[status]}`, enabled: false },
      { type: 'separator' },
      {
        label: '显示窗口',
        click: () => { const wins = require('electron').BrowserWindow.getAllWindows(); if (wins.length > 0) { wins[0].show(); wins[0].focus(); } },
      },
      {
        label: '在浏览器中打开', enabled: status === 'running',
        click: () => {
          const url = this.getServerUrl();
          if (!url) return;
          const cmd = process.platform === 'win32' ? 'start' : process.platform === 'darwin' ? 'open' : 'xdg-open';
          try { execSync(`${cmd} ${url}`, { shell: true as any }); } catch { }
        },
      },
      { type: 'separator' },
      {
        label: status === 'running' ? '重启服务' : '启动服务',
        enabled: status !== 'starting',
        click: () => { if (status === 'running') this.restart(); else this.start().catch((err: any) => console.error('[server]', err.message)); },
      },
      { label: '停止服务', enabled: status === 'running', click: () => this.stop() },
      { type: 'separator' },
      { label: '查看日志', click: () => { try { appEvents.emit('log:open'); } catch {} } },
      { label: '设置...', click: () => { try { appEvents.emit('config:open'); } catch {} } },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]));
  }
}
