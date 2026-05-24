#!/usr/bin/env node
const path = require('path');
const fs = require('fs');
const { spawn, execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const APP_DIR = path.resolve(__dirname, '..');

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`exit ${code}`)));
    child.on('error', reject);
  });
}

async function main() {
  console.log('[build] OpenVSCode Server Desktop Build\n');

  // 1. Compile root project (VSCode Server)
  if (!fs.existsSync(path.join(ROOT_DIR, 'out', 'server-main.js'))) {
    console.log('[build] Compiling VSCode Server...');
    await run('npm.cmd', ['run', 'gulp', 'compile-client'], { cwd: ROOT_DIR });
  } else {
    console.log('[build] VSCode Server already compiled.');
  }

  // 2. Install electron-app dependencies
  if (!fs.existsSync(path.join(APP_DIR, 'node_modules'))) {
    console.log('[build] Installing dependencies...');
    await run('npm.cmd', ['install', '--ignore-scripts'], { cwd: APP_DIR });
    const installScript = path.join(APP_DIR, 'node_modules', 'electron', 'install.js');
    if (fs.existsSync(installScript)) {
      execSync('node install.js', { cwd: path.dirname(installScript), stdio: 'inherit' });
    }
    // Move electron out of node_modules
    const src = path.join(APP_DIR, 'node_modules', 'electron');
    const dst = path.join(APP_DIR, 'electron-pkg');
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.renameSync(src, dst);
      console.log('[build] Moved electron pkg -> electron-pkg/');
    }
    // Extract electron-job-addon native binary
    const jobAddonPkg = path.join(APP_DIR, 'node_modules', 'electron-job-addon');
    const buildDir = path.join(jobAddonPkg, 'build', 'Release');
    if (fs.existsSync(jobAddonPkg) && !fs.existsSync(path.join(buildDir, 'job_addon.node'))) {
      const prebuilds = path.join(jobAddonPkg, 'prebuilds');
      const targs = fs.readdirSync(prebuilds).filter(function(f) { return f.endsWith('.tar.gz'); });
      if (targs.length > 0) {
        const fs2 = require('fs'), p2 = require('path'), zlib = require('zlib'), tar = require('tar-stream');
        fs2.mkdirSync(buildDir, { recursive: true });
        const extract = tar.extract();
        extract.on('entry', function(header, stream, next) {
          if (header.name.endsWith('.node')) {
            stream.pipe(fs2.createWriteStream(p2.join(buildDir, p2.basename(header.name)))).on('finish', next);
          } else { stream.on('end', next); stream.resume(); }
        });
        fs2.createReadStream(p2.join(prebuilds, targs[0])).pipe(zlib.createGunzip()).pipe(extract);
      }
    }
  }

  // 3. Generate type stubs
  const typesScript = path.join(APP_DIR, 'scripts', 'gen-types.cjs');
  if (fs.existsSync(typesScript)) {
    execSync(process.execPath + ' "' + typesScript + '"', { stdio: 'inherit' });
  }

  // 4. Fix native stubs
  for (const script of ['fix-native-stubs.cjs', 'fix-vsda.cjs']) {
    const fp = path.join(APP_DIR, 'scripts', script);
    if (fs.existsSync(fp)) {
      execSync(process.execPath + ' "' + fp + '"', { stdio: 'inherit' });
    }
  }

  // 5. Compile electron-app
  console.log('[build] Compiling TypeScript...');
  const tsc = path.join(APP_DIR, 'node_modules', '.bin', 'tsc');
  await run(fs.existsSync(tsc) ? tsc : 'npx.cmd', ['-p', 'tsconfig.json'], { cwd: APP_DIR });
  console.log('[build] Compilation done -> electron-app/out/');

  // 6. Package (always)
  console.log('[build] Packaging with electron-builder...');
  await run('npx.cmd', ['electron-builder'], { cwd: APP_DIR });
  console.log('[build] Package created in electron-app/dist/');
}

main().catch(err => { console.error(err.message); process.exit(1); });
