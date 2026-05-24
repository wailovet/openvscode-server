const fs = require('fs');
const path = require('path');

const typesDir = path.join(__dirname, '..', 'node_modules', '@types', 'electron');
fs.mkdirSync(typesDir, { recursive: true });

const dts = `declare module "electron" {
  import { EventEmitter } from "events";

  export class App extends EventEmitter {
    on(event: string | symbol, listener: (...args: any[]) => void): this;
    quit(): void;
    whenReady(): Promise<void>;
    isPackaged: boolean;
    getName(): string;
    getVersion(): string;
    name: string;
    exit(code?: number): never;
    requestSingleInstanceLock(): boolean;
    listenerCount(event: string | symbol): number;
    commandLine: { appendSwitch(s: string, v?: string): void };
    disableHardwareAcceleration(): void;
    enableSandbox(): void;
  }

  export class BrowserWindow extends EventEmitter {
    constructor(options?: any);
    loadURL(url: string): Promise<void>;
    show(): void;
    hide(): void;
    focus(): void;
    close(): void;
    minimize(): void;
    isMinimized(): boolean;
    restore(): void;
    on(event: string, listener: (...args: any[]) => void): this;
    webContents: any;
    static getAllWindows(): BrowserWindow[];
  }

  export class Tray extends EventEmitter {
    constructor(image: any);
    setToolTip(toolTip: string): void;
    setContextMenu(menu: Menu): void;
    setIgnoreDoubleClickEvents(ignore: boolean): void;
    on(event: string, listener: (...args: any[]) => void): this;
  }

  export class Menu {
    static buildFromTemplate(template: any[]): Menu;
  }

  export const nativeImage: {
    createEmpty(): any;
    createFromPath(path: string): any;
  };

  export const ipcMain: {
    handle(channel: string, listener: (event: any, ...args: any[]) => any): void;
    on(channel: string, listener: (event: any, ...args: any[]) => void): void;
  };

  export const app: App;
  export const nativeImage: {
    createEmpty(): any;
    createFromPath(path: string): any;
  };
  export const contextBridge: {
    exposeInMainWorld(key: string, api: any): void;
  };
  export const ipcRenderer: {
    invoke(channel: string, ...args: any[]): Promise<any>;
    on(channel: string, listener: (event: any, ...args: any[]) => void): void;
  };
  export const session: any;
  export const protocol: any;
  export const net: any;
}

declare namespace NodeJS {
  interface Process {
    resourcesPath: string;
    type: string;
  }
}
`;

fs.writeFileSync(path.join(typesDir, 'index.d.ts'), dts);
console.log('Generated electron type declarations');
