import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';

export interface AppConfig {
  port: number;
  bunPath: string;
  userDataDir: string;
  extensionsPath: string;
}

function getDefaultUserDataDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'openvscode');
  }
  return path.join(os.homedir(), '.config', 'openvscode');
}

const DEFAULT_CONFIG: AppConfig = {
  port: 55280,
  bunPath: '',
  userDataDir: getDefaultUserDataDir(),
  extensionsPath: '',
};

function getConfigDir(): string {
  return path.join(os.homedir(), '.openvscode');
}

function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json');
}

export function loadConfig(): AppConfig {
  try {
    const configPath = getConfigPath();
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      return { ...DEFAULT_CONFIG, ...data };
    }
  } catch (err) {
    console.error('[config] Failed to load:', err);
  }
  // Write default config if not exists
  saveConfig(DEFAULT_CONFIG);
  return { ...DEFAULT_CONFIG };
}

export function saveConfig(config: AppConfig): void {
  try {
    const dir = getConfigDir();
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2), 'utf-8');
  } catch (err) {
    console.error('[config] Failed to save:', err);
  }
}
