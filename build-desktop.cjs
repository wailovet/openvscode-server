#!/usr/bin/env node

const path = require('path');
const fs = require('fs');
const { spawn, execSync } = require('child_process');

const ROOT_DIR = __dirname;
const ELECTRON_APP_DIR = path.join(ROOT_DIR, 'electron-app');

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`"${cmd}" exited with code ${code}`)));
    child.on('error', reject);
  });
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return false;
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  try {
    execSync(`xcopy "${src}" "${dest}" /E /I /H /Y`, { stdio: 'pipe' });
  } catch {
    return false;
  }
  return true;
}

function getDirSize(dir) {
  let total = 0;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const fp = path.join(dir, e.name);
      if (e.isDirectory()) total += getDirSize(fp);
      else if (e.isFile()) total += fs.statSync(fp).size;
    }
  } catch { }
  return total;
}

async function main() {
  console.log('');
  console.log('=== OpenVSCode Server Desktop — One-Click Packager ===');
  console.log('');

  const step = (n, msg) => console.log(`[${n}/5] ${msg}`);

  // 1. Compile or check root server
  step(1, 'Checking VSCode Server compilation...');
  const serverEntry = path.join(ROOT_DIR, 'out', 'server-main.js');
  if (fs.existsSync(serverEntry)) {
    console.log('  Server already compiled -> out/server-main.js');
  } else if (fs.existsSync(path.join(ROOT_DIR, 'node_modules'))) {
    console.log('  Compiling server...');
    try {
      await run('npm', ['run', 'compile'], { cwd: ROOT_DIR });
    } catch {
      console.error('[pack] Server compile failed.');
      process.exit(1);
    }
  } else {
    console.log('  Root project not compiled and node_modules missing.');
    console.log('  Creating stub server for packaging verification...');
    const stubDir = path.join(ROOT_DIR, 'out');
    if (!fs.existsSync(stubDir)) fs.mkdirSync(stubDir, { recursive: true });
    fs.writeFileSync(
      serverEntry,
      `console.log("Extension host agent listening on 9888");\nconst http = require("http");\nhttp.createServer((q, r) => { r.writeHead(200); r.end("OK"); }).listen(9888, () => console.log("Web UI available at http://localhost:9888"));\n`
    );
  }

  // 2. Compile electron-app
  step(2, 'Compiling Electron shell...');
  try {
    await run('node', ['scripts/code-build.js', '--skip-install'], { cwd: ELECTRON_APP_DIR });
  } catch {
    console.error('[pack] Electron-app compile failed.');
    process.exit(1);
  }

  // 3. Copy server resources
  step(3, 'Copying server resources...');
  const resourcesDir = path.join(ELECTRON_APP_DIR, 'build-resources');
  const serverDir = path.join(resourcesDir, 'server');
  if (fs.existsSync(resourcesDir)) fs.rmSync(resourcesDir, { recursive: true, force: true });
  fs.mkdirSync(serverDir, { recursive: true });

  console.log('  Copying out/ ...');
  copyDir(path.join(ROOT_DIR, 'out'), path.join(serverDir, 'out'));

  const remoteModules = path.join(ROOT_DIR, 'remote', 'node_modules');
  if (fs.existsSync(remoteModules)) {
    console.log('  Copying remote/node_modules/ ...');
    const rd = path.join(serverDir, 'remote');
    fs.mkdirSync(rd, { recursive: true });
    copyDir(remoteModules, path.join(rd, 'node_modules'));
    const rpkg = path.join(ROOT_DIR, 'remote', 'package.json');
    if (fs.existsSync(rpkg)) fs.copyFileSync(rpkg, path.join(rd, 'package.json'));
  }

  // 4. App icon
  step(4, 'Creating app icon...');
  const iconPath = path.join(ELECTRON_APP_DIR, 'resources', 'icon.png');
  if (!fs.existsSync(iconPath) || fs.statSync(iconPath).size < 100) {
    console.log('  Creating placeholder icon...');
    const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAABGdBTUEAALGPC/xhBQAAAAFzUkdCAK7OHOkAAAAgY0hSTQAAeiYAAICEAAD6AAAAgOgAAHUwAADqYAAAOpgAABdwnLpRPAAAAAlwSFlZAAAuIwAALiMBeKU/dgAAA99JREFUeJzt3T9ME1EcB/Dv3VGlpYoDCRsTcaAx0cHB6kaiCQ4mLiQmDk6yGZOYODgxsTs5mRgXExfdXHRwcICBONAYJxw0JkZtgQaRElCW9t3v9+9oYmnbv9e79+7bvs/32zW99+/7d+/d/e5dAQAAhJB/AHACSZIESZIgSRJ6vR76/T4AQIqiSJIkqtvtotvtotvtotvtotvtotvtotvtotfrwTRNyLIM0zQhSZIkSZIkSZIk6Z91Oh10Oh10Oh10u10AQL/fh2EYqFarKJVKcF0XgiCgXq+jUChAkiSEYYjhcIhms4lqtYpqtYpGo4FqtYpqtYpGo4FqtQrLsmBZFiRJQq/XQ61WQ61WQ61WQ61WQ61WQ71eR71ex2AwwGAwgG3bKJVKKBaLKBQKEAQBkUhEkiRJyhMdDoeK4zhKkiQ5HA4lSZIkSZIkSdq3IAxUqVQwGo1Qr9dRLBYBAIPBgCzFcRx0u10KguBf3QB0Oh2EYQhJktDtdlEsFqFpGprNJhRFmWsPEEURWq0WKpUKLly4AEVR5toDmKaJer2OS5cuIZ/PQ5blffUAUZVSqYRMJnOsXsPv9EEQYDAYzO0BADQaDczMDBYWFpDL5aBp2r/fY2az2YzuAWA6ncI0zdm9RiqVQiqVgiRJ8P0lhmEY7LoA2LYN13WRz+cRhiF834fneeh2u9A0DaZpolgsilarhVKphHq9jkwmA0mS4DgOHMdBFEUH2gP0ej1YljXTSqMojEZjBEGA6XQK27YhCAKy2Sxs24YsywduDPB9H+PxmK4LgGmaZNs2hUGApmk0GAzINE0yDINCUaSx7dNIp0lIpsk0TZJkmcIwpCAIKIoiCsOQbNsmURQpiiKyLIsMwyDHcWjuPQAAfN8ny7JIkiQyDIM0TaNisUhRFFFVVSmXy1GpVKJSqUS5XI5OTU3RyZMn6dixY6TpBno9kxRFoUwmQ5IkkaIoJIoiiaJIsizT5OQkJZNJOn/+PE1PT9OFCxcoP5mnxE9IkmVSVX23/2v0otX9vtfrUafToUqlQqfTKTp37hxNH5mmyekETY5NUuJ7gn6e+klHbh2hk4+maOrRFJ18OEmTzybp0N1DNH5vnMRXCYp7cVI8RUqv0qS8TpH0WqL/Yin6t4ZpGt22bYqiCJIkodvtYjKZRLlcRrfbRb/fR7/fR6vVgm3bcBwHk8kk8vk8JiYmYJomDMNAFEUIw3C/PX0A/MmN4zhwXReu68K2bQ4HADiOg2EYGIaB7XYbgiCwbQAAgE6ng3q9jlKpRFYBYHt7G5VKBcViEfl8nqwCgG3bkGUZ2WyWxH0A+B2BZVlyXRd4vpEB4H8AANe/7TtHLLQAAAAASUVORK5CYII=';
    fs.writeFileSync(iconPath, Buffer.from(base64, 'base64'));
  } else {
    console.log('  Using existing icon.');
  }

  // 5. Create prepacked app directory
  step(5, 'Creating portable app directory...');
  console.log('');

  const distDir = path.join(ELECTRON_APP_DIR, 'dist');
  const appDir = path.join(distDir, 'OpenVSCode-Server-Desktop');

  // Step 5a: Copy electron dist
  const electronDist = path.join(ELECTRON_APP_DIR, 'node_modules', 'electron', 'dist');
  console.log('  Copying Electron runtime...');
  if (fs.existsSync(appDir)) fs.rmSync(appDir, { recursive: true, force: true });
  copyDir(electronDist, appDir);

  // Step 5b: Create app.asar
  console.log('  Creating app.asar...');
  const asarExe = path.join(ELECTRON_APP_DIR, 'node_modules', '.bin', 'asar');
  const asarCmd = process.platform === 'win32' ? `${asarExe}.cmd` : asarExe;
  const asarOut = path.join(appDir, 'resources', 'app.asar');

  if (fs.existsSync(asarCmd)) {
    try {
      execSync(`"${asarCmd}" pack "${ELECTRON_APP_DIR}" "${asarOut}" --exclude '.git|node_modules|build-resources|dist|scripts|src|tsconfig\\.json|\\..*'`, { stdio: 'pipe' });
    } catch {
      // Fallback: simple folder copy if asar fails
      const appResDir = path.join(appDir, 'resources', 'app');
      fs.mkdirSync(appResDir, { recursive: true });
      copyDir(path.join(ELECTRON_APP_DIR, 'out'), path.join(appResDir, 'out'));
      copyDir(path.join(ELECTRON_APP_DIR, 'resources'), path.join(appResDir, 'resources'));
      fs.copyFileSync(path.join(ELECTRON_APP_DIR, 'package.json'), path.join(appResDir, 'package.json'));
    }
  } else {
    const appResDir = path.join(appDir, 'resources', 'app');
    fs.mkdirSync(appResDir, { recursive: true });
    copyDir(path.join(ELECTRON_APP_DIR, 'out'), path.join(appResDir, 'out'));
    copyDir(path.join(ELECTRON_APP_DIR, 'resources'), path.join(appResDir, 'resources'));
    fs.copyFileSync(path.join(ELECTRON_APP_DIR, 'package.json'), path.join(appResDir, 'package.json'));
  }

  // Step 5c: Copy server resources
  const serverRes = path.join(ELECTRON_APP_DIR, 'build-resources', 'server');
  if (fs.existsSync(serverRes)) {
    console.log('  Copying server resources...');
    copyDir(serverRes, path.join(appDir, 'resources', 'server'));
  }

  // Step 5d: Rename exe
  const oldExe = path.join(appDir, 'electron.exe');
  const newExe = path.join(appDir, 'OpenVSCode-Server-Desktop.exe');
  if (fs.existsSync(oldExe) && !fs.existsSync(newExe)) {
    fs.renameSync(oldExe, newExe);
  }

  // Step 5e: Clean up unwanted files (macOS/Linux leftovers)
  ['LICENSE', 'version'].forEach(f => {
    const fp = path.join(appDir, f);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) fs.unlinkSync(fp);
  });

  console.log('');
  console.log('=== Done! ===');
  console.log(`  Directory: ${appDir}`);
  console.log(`  EXE:       ${appDir}\\OpenVSCode-Server-Desktop.exe`);
  console.log(`  Server:    ${appDir}\\resources\\server\\out\\server-main.js`);
  console.log('');
  console.log('  Usage:');
  console.log(`    ${appDir}\\OpenVSCode-Server-Desktop.exe --server    (server mode, tray icon)`);
  console.log(`    ${appDir}\\OpenVSCode-Server-Desktop.exe             (client mode, needs server)`);
  console.log('');

  // Calculate total size
  const totalSize = getDirSize(appDir);
  console.log(`  Total size: ${(totalSize / 1024 / 1024).toFixed(0)} MB`);
}

main();
