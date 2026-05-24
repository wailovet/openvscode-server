const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

// @vscode/spdlog - logging
const spdlogDir = path.join(ROOT, 'node_modules', '@vscode', 'spdlog');
if (!fs.existsSync(spdlogDir)) {
  process.exit(0);
}
fs.writeFileSync(path.join(spdlogDir, 'index.js'), `
const EventEmitter = require('events');
class DummyLogger extends EventEmitter {
  constructor() { super(); this._name = ''; }
  info() {}
  warn() {}
  error() {}
  trace() {}
  debug() {}
  critical() {}
  flush() {}
  drop() {}
  setName(n) { this._name = n; }
  setPattern(p) {}
  setLevel(l) {}
  level() { return 0; }
  clearFormatters() {}
}
exports.version = '0.0.0';
exports.setLevel = () => {};
exports.setFlushOn = () => {};
exports.Logger = DummyLogger;
exports.createRotatingLogger = async () => new DummyLogger();
exports.createAsyncRotatingLogger = async () => new DummyLogger();
`.trim());

// @vscode/deviceid  
const deviceidDir = path.join(ROOT, 'node_modules', '@vscode', 'deviceid');
const deviceidDist = path.join(deviceidDir, 'dist');
if (fs.existsSync(deviceidDir)) {
  fs.mkdirSync(deviceidDist, { recursive: true });
  fs.writeFileSync(path.join(deviceidDist, 'devdeviceid.js'), `
const { randomUUID } = require('crypto');
exports.getDeviceId = async () => randomUUID();
`.trim());
  fs.writeFileSync(path.join(deviceidDist, 'storage.js'), `
const path = require('path');
const fs = require('fs');
class WindowsStorage {
  constructor(name) { this.name = name; }
  getItem(key) { return null; }
  setItem(key, value) {}
  removeItem(key) {}
  clear() {}
}
exports.WindowsStorage = WindowsStorage;
`.trim());
  fs.writeFileSync(path.join(deviceidDist, 'index.js'), `
const { getDeviceId } = require('./devdeviceid');
exports.getDeviceId = getDeviceId;
`.trim());
}

// @vscode/windows-registry
const registryDir = path.join(ROOT, 'node_modules', '@vscode', 'windows-registry');
const registryDist = path.join(registryDir, 'dist');
if (fs.existsSync(registryDir)) {
  fs.mkdirSync(registryDist, { recursive: true });
  fs.writeFileSync(path.join(registryDist, 'index.js'), `
exports.HKEY = { HKEY_LOCAL_MACHINE: 1, HKEY_CURRENT_USER: 2 };
exports.RegString = class RegString {};
exports.RegDWORD = class RegDWORD {};
exports.getRegistryValue = (hive, key, name) => undefined;
exports.getRegistryValues = (hive, key) => ({});
exports.GetStringRegKey = (hive, key, name) => '';
exports.GetDWORDRegKey = (hive, key, name) => 0;
`.trim());
}

// @vscode/windows-process-tree
const processTreeDir = path.join(ROOT, 'node_modules', '@vscode', 'windows-process-tree');
const processTreeDist = path.join(processTreeDir, 'dist');
if (fs.existsSync(processTreeDir)) {
  fs.mkdirSync(processTreeDist, { recursive: true });
  fs.writeFileSync(path.join(processTreeDist, 'index.js'), `
exports.getProcessTree = (rootPid, callback) => { callback(1, []); };
exports.getProcessList = (callback) => { callback(1, []); };
exports.getProcessTreeAsync = async (rootPid) => [];
`.trim());
}

// @vscode/windows-mutex
const mutexDir = path.join(ROOT, 'node_modules', '@vscode', 'windows-mutex');
if (fs.existsSync(mutexDir)) {
  fs.writeFileSync(path.join(mutexDir, 'index.js'), `
exports.Mutex = class Mutex {
  constructor(name) { this.name = name; this._locked = false; }
  isActive() { return this._locked; }
  acquire() { this._locked = true; }
  release() { this._locked = false; }
};
`.trim());
}

// @vscode/native-watchdog
const watchdogDir = path.join(ROOT, 'node_modules', '@vscode', 'native-watchdog');
if (fs.existsSync(watchdogDir)) {
  fs.writeFileSync(path.join(watchdogDir, 'index.js'), `
exports.Watchdog = class Watchdog {
  constructor(timeout) { this.timeout = timeout; }
  start() {}
  stop() {}
};
`.trim());
}

// @vscode/policy-watcher
const policyDir = path.join(ROOT, 'node_modules', '@vscode', 'policy-watcher');
if (fs.existsSync(policyDir)) {
  fs.writeFileSync(path.join(policyDir, 'index.js'), `
const EventEmitter = require('events');
exports.PolicyWatcher = class PolicyWatcher extends EventEmitter {
  constructor(uri) { super(); this.uri = uri; }
  start() {}
  stop() {}
  dispose() {}
};
`.trim());
}

// Individual module stubs above handle all @vscode modules.
// The bindings module itself is not patched — each named module
// now has its own index.js that no longer calls bindings().

console.log('[stubs] Native module stubs created');
