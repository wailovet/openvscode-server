import { spawn, ChildProcess } from 'child_process';
import { Tray, Menu, nativeImage, app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { EventEmitter } from 'events';

const PORT_FILE = '.server-port';
const DEFAULT_PORT = 9888;

function getAppDir(): string {
  if (app.isPackaged) {
    return path.dirname(process.execPath);
  }
  return path.resolve(__dirname, '..');
}

function getServerDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'server');
  }
  return path.resolve(getAppDir(), '..');
}

function getPortFilePath(): string {
  return path.join(getAppDir(), PORT_FILE);
}

export class ServerManager extends EventEmitter {
  private serverDir: string;
  private serverProcess: ChildProcess | null = null;
  private tray: Tray | null = null;
  private serverPort: number | null = null;
  private mode: 'server' | 'client';

  constructor(mode: 'server' | 'client') {
    super();
    this.serverDir = getServerDir();
    this.mode = mode;
  }

  async start(): Promise<void> {
    if (this.mode === 'server') {
      await this.startServer();
    }
  }

  private async startServer(): Promise<void> {
    if (this.serverProcess) return;

    const serverEntry = path.join(this.serverDir, 'out', 'server-main.js');
    if (!fs.existsSync(serverEntry)) {
      throw new Error(
        `Server entry not found: ${serverEntry}\n` +
        (app.isPackaged
          ? 'The server resources are missing from the package. Rebuild with build-desktop.js.'
          : 'Run "npm run compile" in the project root first.')
      );
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      VSCODE_DEV: app.isPackaged ? undefined : '1',
      VSCODE_SERVER_PORT: String(DEFAULT_PORT),
    };
    if (env.VSCODE_DEV === undefined) delete env.VSCODE_DEV;

    return new Promise((resolve, reject) => {
      const nodeCmd = process.platform === 'win32' ? 'node.exe' : 'node';
      const serverArgs = ['--experimental-require-module', serverEntry, '--without-connection-token'];
      const proc = spawn(nodeCmd, serverArgs, {
        env,
        cwd: this.serverDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });

      let started = false;

      proc.stdout?.on('data', (data: Buffer) => {
        const output = data.toString().trim();
        if (output) console.log('[server]', output);

        const match = output.match(/Extension host agent listening on (\d+)/);
        if (match && !started) {
          started = true;
          this.serverPort = parseInt(match[1], 10);
          this.writePortFile();
          this.updateTrayMenu();
          this.emit('started', this.serverPort);
          resolve();
        }
      });

      proc.stderr?.on('data', (data: Buffer) => {
        const text = data.toString().trim();
        if (text) console.error('[server:err]', text);
      });

      proc.on('error', (err) => {
        this.emit('error', err);
        if (!started) reject(err);
      });

      proc.on('exit', (code) => {
        this.serverProcess = null;
        this.serverPort = null;
        this.updateTrayMenu();
        this.emit('exit', code ?? -1);
      });

      this.serverProcess = proc;

      setTimeout(() => {
        if (!started) reject(new Error('Server start timeout (30s)'));
      }, 30000);
    });
  }

  stop(): void {
    if (this.serverProcess) {
      this.serverProcess.kill('SIGTERM');
      this.serverProcess = null;
      this.serverPort = null;
      this.updateTrayMenu();
    }
  }

  restart(): void {
    this.stop();
    setTimeout(() => {
      this.start().catch(err => console.error('[server] Restart failed:', err));
    }, 1000);
  }

  getServerUrl(): string | null {
    if (this.mode === 'client') {
      return this.readPortFromFile();
    }
    return this.serverPort ? `http://localhost:${this.serverPort}` : null;
  }

  getStatus(): 'stopped' | 'starting' | 'running' {
    if (this.serverProcess && this.serverPort) return 'running';
    if (this.serverProcess) return 'starting';
    return 'stopped';
  }

  createTray(): void {
    let trayIcon: any;
    const iconPath = path.join(getAppDir(), 'resources', 'icon.png');
    if (fs.existsSync(iconPath)) {
      trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    } else {
      trayIcon = nativeImage.createEmpty();
    }
    this.tray = new Tray(trayIcon);
    this.tray.setToolTip('OpenVSCode Server');

    if (process.platform === 'darwin') {
      this.tray.setIgnoreDoubleClickEvents(true);
    }

    this.tray.on('double-click', () => {
      this.openClientWindow();
    });

    this.updateTrayMenu();
  }

  private openClientWindow(): void {
    const url = this.getServerUrl();
    if (!url) return;
    const electronExe = process.execPath;
    const appDir = getAppDir();
    const child = spawn(electronExe, [appDir], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '' },
      detached: true,
      stdio: 'ignore',
      shell: false,
    });
    child.unref();
  }

  private updateTrayMenu(): void {
    if (!this.tray) return;

    const status = this.getStatus();
    const statusLabels: Record<string, string> = {
      stopped: '● Stopped',
      starting: '◌ Starting...',
      running: '● Running',
    };

    const menu = Menu.buildFromTemplate([
      {
        label: `Server: ${statusLabels[status]}`,
        enabled: false,
      },
      { type: 'separator' },
      {
        label: '打开客户端',
        enabled: status === 'running',
        click: () => this.openClientWindow(),
      },
      {
        label: '在浏览器中打开',
        enabled: status === 'running',
        click: () => {
          const url = this.getServerUrl();
          if (url) {
            const { execSync } = require('child_process');
            const cmd = process.platform === 'win32' ? 'start' : process.platform === 'darwin' ? 'open' : 'xdg-open';
            try { execSync(`${cmd} ${url}`); } catch { /* ignore */ }
          }
        },
      },
      { type: 'separator' },
      {
        label: status === 'running' ? '重启服务' : '启动服务',
        enabled: status !== 'starting',
        click: () => {
          if (status === 'running') this.restart();
          else this.start().catch(err => console.error('[server] Start failed:', err));
        },
      },
      {
        label: '停止服务',
        enabled: status === 'running',
        click: () => this.stop(),
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  private writePortFile(): void {
    if (!this.serverPort) return;
    try {
      fs.writeFileSync(
        path.join(getAppDir(), PORT_FILE),
        String(this.serverPort),
        'utf-8'
      );
    } catch (err) {
      console.error('[server] Failed to write port file:', err);
    }
  }

  private readPortFromFile(): string | null {
    try {
      const port = fs.readFileSync(path.join(getAppDir(), PORT_FILE), 'utf-8').trim();
      const portNum = parseInt(port, 10);
      if (isNaN(portNum)) return null;
      return `http://localhost:${portNum}`;
    } catch {
      return null;
    }
  }
}
