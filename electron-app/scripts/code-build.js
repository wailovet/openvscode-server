#!/usr/bin/env node
const path = require('path');
const fs = require('fs');
const { spawn, execSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(APP_DIR, '..');

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`exit ${code}`)));
    child.on('error', reject);
  });
}

async function ensureDeps() {
  if (fs.existsSync(path.join(APP_DIR, 'node_modules'))) return;
  console.log('[build] Installing dependencies...');
  await run('npm.cmd', ['install', '--ignore-scripts'], { cwd: APP_DIR });
  const installScript = path.join(APP_DIR, 'node_modules', 'electron', 'install.js');
  if (fs.existsSync(installScript)) {
    execSync('node install.js', { cwd: path.dirname(installScript), stdio: 'inherit' });
  }
  const src = path.join(APP_DIR, 'node_modules', 'electron');
  const dst = path.join(APP_DIR, 'electron-pkg');
  if (fs.existsSync(src) && !fs.existsSync(dst)) {
    fs.renameSync(src, dst);
    console.log('[build] Moved electron pkg -> electron-pkg/');
  }
}

function ensureServerCompiled() {
  if (!fs.existsSync(path.join(ROOT_DIR, 'out', 'server-main.js'))) {
    console.error('[build] Root project not compiled. Run: npm run gulp compile-client');
    process.exit(1);
  }
}

function generateTypeStubs() {
  const script = path.join(APP_DIR, 'scripts', 'gen-types.cjs');
  if (fs.existsSync(script)) {
    execSync(process.execPath + ' ' + script, { stdio: 'inherit' });
  }
}

function fixNativeStubs() {
  const stubs = {
    '@vscode/spdlog': `
      const EE = require('events');
      class DL extends EE { constructor(){super()} info(){} warn(){} error(){} trace(){} debug(){} critical(){} flush(){} drop(){} setName(n){} setPattern(p){} setLevel(l){} }
      exports.version='0'; exports.setLevel=()=>{}; exports.setFlushOn=()=>{}; exports.Logger=DL;
      exports.createRotatingLogger=async()=>new DL(); exports.createAsyncRotatingLogger=async()=>new DL();`,
    '@vscode/deviceid': `
      const {randomUUID}=require('crypto');
      exports.getDeviceId=async()=>randomUUID();`,
    '@vscode/windows-registry': `
      exports.HKEY={HKEY_LOCAL_MACHINE:1,HKEY_CURRENT_USER:2};
      exports.getRegistryValue=()=>undefined;
      exports.GetStringRegKey=()=>''; exports.GetDWORDRegKey=()=>0;`,
    '@vscode/windows-process-tree': `
      exports.getProcessTree=(r,c)=>c(1,[]); exports.getProcessList=c=>c(1,[]); exports.getProcessTreeAsync=async()=>[];`,
    '@vscode/windows-mutex': `
      exports.Mutex=class{constructor(n){this.name=n}isActive(){return false}acquire(){}release(){}}`,
    '@vscode/native-watchdog': `
      exports.Watchdog=class{constructor(t){this.t=t}start(){}stop(){}}`,
    '@vscode/policy-watcher': `
      const EE=require('events');
      exports.PolicyWatcher=class extends EE{constructor(u){super();this.uri=u}start(){}stop(){}dispose(){}}`,
  };
  for (const [pkg, code] of Object.entries(stubs)) {
    const fp = path.join(ROOT_DIR, 'node_modules', pkg, 'index.js');
    if (fs.existsSync(path.dirname(fp))) {
      fs.writeFileSync(fp, code.trim());
    }
  }
  console.log('[build] Native stubs generated');
}

function fixVsda() {
  const vsdaDir = path.join(ROOT_DIR, 'node_modules', 'vsda');
  const webDir = path.join(vsdaDir, 'rust', 'web');
  fs.mkdirSync(webDir, { recursive: true });
  fs.writeFileSync(path.join(webDir, 'vsda_bg.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  fs.writeFileSync(path.join(webDir, 'vsda.js'), `define("vsda",["require","exports"],function(r,e){"use strict";e.validator=class{create(){}validate(i){return"valid"}};e.signer=class{sign(i){return"signed:"+i}}});`);
  fs.writeFileSync(path.join(vsdaDir, 'index.js'), `class V{create(){}validate(i){return"valid"}}class S{sign(i){return"signed:"+i}}exports.validator=V;exports.signer=S;`);
  console.log('[build] VSDA stubs generated');
}

async function main() {
  const args = process.argv.slice(2);
  const doPackage = args.includes('--package');

  console.log('[build] OpenVSCode Server Desktop Build\n');

  ensureServerCompiled();
  await ensureDeps();
  generateTypeStubs();
  fixNativeStubs();
  fixVsda();

  console.log('[build] Compiling TypeScript...');
  const tsc = path.join(APP_DIR, 'node_modules', '.bin', 'tsc');
  await run(fs.existsSync(tsc) ? tsc : 'npx.cmd', ['-p', 'tsconfig.json', ...(args.includes('--watch') ? ['--watch'] : [])], { cwd: APP_DIR });
  console.log('[build] Compilation done -> electron-app/out/');

  if (doPackage) {
    console.log('[build] Packaging with electron-builder...');
    await run('npx.cmd', ['electron-builder'], { cwd: APP_DIR });
    console.log('[build] Package created in electron-app/dist/');
  }
}

main().catch(err => { console.error(err.message); process.exit(1); });
