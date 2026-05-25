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

  // 4. Bundle custom extensions into package
  const customExtDir = path.join(APP_DIR, 'extensions');
  const pkgExtDir = path.join(ROOT_DIR, 'out', 'bundled-extensions');
  if (fs.existsSync(customExtDir)) {
    const entries = fs.readdirSync(customExtDir).filter(function(f) { return f !== '.gitkeep' && f !== '.gitignore'; });
    if (entries.length > 0) {
      fs.mkdirSync(pkgExtDir, { recursive: true });
      for (const entry of entries) {
        const src = path.join(customExtDir, entry);
        const dst = path.join(pkgExtDir, entry);
        if (!fs.existsSync(dst)) {
          if (fs.statSync(src).isDirectory()) {
            require('child_process').execSync('xcopy "' + src + '" "' + dst + '" /E /I /Y >nul 2>nul', { shell: true });
          } else {
            fs.copyFileSync(src, dst);
          }
          console.log('[build] Bundled extension:', entry);
        }
      }
      // Also copy to ROOT extensions for dev mode
      if (fs.existsSync(path.join(ROOT_DIR, 'extensions'))) {
        for (const entry of entries) {
          const dst = path.join(ROOT_DIR, 'extensions', entry);
          if (!fs.existsSync(dst)) {
            const src = path.join(customExtDir, entry);
            if (fs.statSync(src).isDirectory()) {
              require('child_process').execSync('xcopy "' + src + '" "' + dst + '" /E /I /Y >nul 2>nul', { shell: true });
            } else {
              fs.copyFileSync(src, dst);
            }
          }
        }
      }
    }
  }

  // 5. Copy compiled VS Code built-in extensions to out/extensions/
  var builtExtSrc = path.join(ROOT_DIR, '.build', 'web', 'extensions');
  var builtExtDst = path.join(ROOT_DIR, 'out', 'extensions');
  if (fs.existsSync(builtExtSrc) && !fs.existsSync(builtExtDst)) {
    console.log('[build] Copying built-in extensions from .build/web/extensions/...');
    fs.mkdirSync(builtExtDst, { recursive: true });
    require('child_process').execSync('xcopy "' + builtExtSrc + '" "' + builtExtDst + '" /E /I /Y >nul 2>nul', { shell: true });
    console.log('[build] Copied built-in extensions to out/extensions/');
  }

  // 6. Configure product.json and product.overrides.json (keep gallery fields, only disable serviceUrl)
  var productJsonPath = path.join(ROOT_DIR, 'product.json');
  var outProductJson = path.join(ROOT_DIR, 'out', 'product.json');
  if (fs.existsSync(productJsonPath)) {
    var pj = JSON.parse(fs.readFileSync(productJsonPath, 'utf-8'));
    if (pj.extensionsGallery) {
      pj.extensionsGallery.serviceUrl = '';
      pj.extensionsGallery.controlUrl = '';
      pj.extensionsGallery.recommendationsUrl = '';
      pj.extensionsGallery.nlsBaseUrl = '';
      pj.extensionsGallery.publisherUrl = '';
    } else {
      pj.extensionsGallery = { serviceUrl: '' };
    }
    fs.writeFileSync(outProductJson, JSON.stringify(pj, null, '\t'), 'utf-8');
    console.log('[build] Configured out/product.json (gallery disabled, fields preserved)');
  }
  // Create product.overrides.json for server-side (loaded at runtime when VSCODE_DEV=1)
  var overridesPath = path.join(ROOT_DIR, 'product.overrides.json');
  var overrides = {};
  if (fs.existsSync(overridesPath)) {
    try { overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf-8')); } catch (e) {}
  }
  overrides.extensionsGallery = {
    serviceUrl: '',
    itemUrl: 'https://open-vsx.org/vscode/item',
    resourceUrlTemplate: 'https://open-vsx.org/vscode/unpkg/{publisher}/{name}/{version}/{path}',
    extensionUrlTemplate: 'https://open-vsx.org/vscode/gallery/{publisher}/{name}/latest',
    controlUrl: '',
    recommendationsUrl: '',
    nlsBaseUrl: '',
    publisherUrl: ''
  };
  fs.writeFileSync(overridesPath, JSON.stringify(overrides, null, '\t'), 'utf-8');
  console.log('[build] Created product.overrides.json (gallery disabled, resource URLs preserved)');

  // 7. Fix native stubs
  for (const script of ['fix-native-stubs.cjs', 'fix-vsda.cjs']) {
    const fp = path.join(APP_DIR, 'scripts', script);
    if (fs.existsSync(fp)) {
      execSync(process.execPath + ' "' + fp + '"', { stdio: 'inherit' });
    }
  }

  // 8. Compile electron-app
  console.log('[build] Compiling TypeScript...');
  const tsc = path.join(APP_DIR, 'node_modules', '.bin', 'tsc');
  await run(fs.existsSync(tsc) ? tsc : 'npx.cmd', ['-p', 'tsconfig.json'], { cwd: APP_DIR });
  console.log('[build] Compilation done -> electron-app/out/');

  // 9. Generate app icon
  const iconScript = path.join(APP_DIR, 'scripts', 'gen-icon.cjs');
  if (fs.existsSync(iconScript)) {
    execSync(process.execPath + ' "' + iconScript + '"', { stdio: 'inherit' });
  }

  // 10. Package (always)
  console.log('[build] Packaging with electron-builder...');
  const env = { ...process.env, ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/', ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/', NODE_TLS_REJECT_UNAUTHORIZED: '0' };
  await run('npx.cmd', ['electron-builder'], { cwd: APP_DIR, env });
  console.log('[build] Package created in electron-app/dist/');
}

main().catch(err => { console.error(err.message); process.exit(1); });
