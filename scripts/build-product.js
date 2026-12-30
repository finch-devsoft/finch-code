#!/usr/bin/env node
/**
 * Build a Finch IDE product (or all products) using electron-builder.
 *
 * Usage:
 *   node scripts/build-product.js <slug|--all> [--os linux|mac|win] [--arch x64|arm64] [--targets deb,tar.gz,...] [--dir]
 *
 * Examples:
 *   node scripts/build-product.js finch-pyde --os linux --arch arm64 --targets deb,tar.gz
 *   node scripts/build-product.js --all --os linux --arch x64
 *   node scripts/build-product.js finch-code --dir
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PRODUCTS_DIR = path.join(ROOT, 'products');
const BRANDKITS_DIR = path.join(ROOT, 'brandkits');
const DIST_ROOT = path.join(ROOT, 'dist');
const BUILD_DIR = path.join(ROOT, '.build');

function die(msg) {
  console.error(`[build-product] ERROR: ${msg}`);
  process.exit(1);
}

function loadYaml(filePath) {
  // Resolve js-yaml from this repo's node_modules (electron-builder depends on it).
  let yaml;
  const attempts = [
    () => require('js-yaml'),
    () => require(path.join(ROOT, 'node_modules', 'js-yaml')),
    () => require(path.join(ROOT, 'node_modules', 'electron-builder', 'node_modules', 'js-yaml')),
  ];
  for (const attempt of attempts) {
    try { yaml = attempt(); break; } catch (_) {}
  }
  if (!yaml) die(`Cannot find js-yaml. Run npm install in ${ROOT} first.`);
  return yaml.load(fs.readFileSync(filePath, 'utf8'));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listProductSlugs() {
  return fs.readdirSync(PRODUCTS_DIR)
    .filter(f => f.endsWith('.json') && f !== 'catalog.json' && f !== 'language-map.json')
    .map(f => f.replace(/\.json$/, ''))
    .sort();
}

function parseArgs(argv) {
  const opts = { slugs: [], os: null, arch: null, targets: null, dir: false, publish: 'never' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') { opts.all = true; continue; }
    if (a === '--dir') { opts.dir = true; continue; }
    if (a === '--os') { opts.os = argv[++i]; continue; }
    if (a === '--arch') { opts.arch = argv[++i]; continue; }
    if (a === '--targets') { opts.targets = argv[++i]; continue; }
    if (a === '--publish') { opts.publish = argv[++i]; continue; }
    if (a === '--help' || a === '-h') {
      console.log(fs.readFileSync(__filename, 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1]);
      process.exit(0);
    }
    if (a.startsWith('-')) die(`Unknown arg: ${a}`);
    opts.slugs.push(a);
  }
  if (opts.all) opts.slugs = listProductSlugs();
  if (opts.slugs.length === 0) die('Provide a product slug or --all. Example: node scripts/build-product.js finch-pyde --os linux --arch arm64');
  return opts;
}

function hostOs() {
  if (process.platform === 'darwin') return 'mac';
  if (process.platform === 'win32') return 'win';
  return 'linux';
}

function hostArch() {
  if (process.arch === 'arm64') return 'arm64';
  return 'x64';
}

function defaultTargets(osName) {
  if (osName === 'linux') return ['AppImage', 'tar.gz', 'deb'];
  if (osName === 'mac') return ['dmg', 'zip'];
  if (osName === 'win') return ['nsis', 'zip'];
  return [];
}

function ensureBrandkit(slug) {
  const icon = path.join(BRANDKITS_DIR, slug, 'icon-512.png');
  if (!fs.existsSync(icon)) {
    die(`Missing brandkit icon: ${icon}`);
  }
}

function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

function buildConfig(product, base) {
  const slug = product.slug;
  const isFlagship = slug === 'finch-code';
  const productName = isFlagship ? 'Finch Code' : (product.productName || product.name);
  const icon512 = `brandkits/${slug}/icon-512.png`;
  // IMPORTANT: do NOT set top-level executableName (overrides mac .app / win .exe names).
  // Linux executableName is set under linux.
  const cfg = deepClone(base);

  cfg.appId = `dev.finch.${product.appIdSuffix}`;
  cfg.productName = productName;
  cfg.directories = { ...(base.directories || {}), output: `dist/${slug}`, buildResources: 'assets' };
  cfg.files = [
    'src/**/*',
    'ui/**/*',
    'assets/**/*',
    'products/**/*',
    'package.json',
    'LICENSE.md',
    'scripts/finch-docker.sh',
    'docker.sh',
    'docker/ide.Dockerfile'
  ];

  // extraResources: product.json is resolved by src/main.js from process.resourcesPath/product.json
  // (see src/main.js resolveProduct()). Also include icon and docker helper scripts.
  cfg.extraResources = [
    { from: `products/${slug}.json`, to: 'product.json' },
    { from: `brandkits/${slug}/icon.png`, to: 'product-icon.png' },
    { from: 'docker.sh', to: 'docker.sh' },
    { from: 'scripts/finch-docker.sh', to: 'finch-docker.sh' }
  ];

  cfg.extraMetadata = {
    ...(base.extraMetadata || {}),
    main: 'src/main.js',
    name: `finch-${product.appIdSuffix}`,
    productName: productName
  };

  // Linux
  cfg.linux = {
    ...(base.linux || {}),
    executableName: product.executableName,
    icon: icon512,
    // Keep ${version}/${arch}/${ext} literals for electron-builder macro expansion.
    artifactName: `${slug}-\${version}-linux-\${arch}.\${ext}`,
    synopsis: product.tagline || base.linux?.synopsis || productName,
    description: product.summary || base.linux?.description || productName,
    desktop: {
      Name: product.name,
      Comment: product.tagline || `${product.name} by Finch Developer Software`,
      Categories: 'Development;IDE;TextEditor;',
      StartupWMClass: product.executableName
    }
  };

  // deb is a top-level electron-builder config key (not linux.deb).
  cfg.deb = {
    ...(base.deb || {}),
    packageName: product.aptPackage
  };

  // Mac
  cfg.mac = {
    ...(base.mac || {}),
    icon: icon512,
    artifactName: `${slug}-\${version}-mac-\${arch}.\${ext}`,
    minimumSystemVersion: base.mac?.minimumSystemVersion || '12.0.0'
  };
  // dmg icon (electron-builder converts png; keeping explicit is harmless)
  cfg.dmg = {
    ...(base.dmg || {}),
    icon: icon512,
    artifactName: `${slug}-\${version}-mac-\${arch}.\${ext}`
  };

  // Windows
  cfg.win = {
    ...(base.win || {}),
    icon: icon512,
    artifactName: `${slug}-\${version}-win-\${arch}.\${ext}`
  };
  cfg.nsis = {
    ...(base.nsis || {}),
    shortcutName: product.name,
    artifactName: `${slug}-\${version}-win-\${arch}.\${ext}`
  };

  // Never auto-publish from local CLI builds.
  cfg.publish = null;

  return cfg;
}

function runBuilder(configPath, osName, arch, targets, dirMode, publishMode) {
  const builderCli = path.join(ROOT, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
  if (!fs.existsSync(builderCli)) {
    die(`electron-builder CLI not found at ${builderCli}. Run npm install.`);
  }

  const args = [builderCli, '--config', configPath];
  // os flag
  const osFlag = osName === 'mac' ? 'mac' : osName === 'win' ? 'win' : 'linux';
  args.push(`--${osFlag}`);

  if (dirMode) {
    args.push('--dir');
  } else {
    // Targets must follow the platform flag in electron-builder CLI.
    for (const t of targets) args.push(t);
  }

  // arch flag
  if (arch) args.push(`--${arch}`);

  // Never publish by default.
  args.push('--publish', publishMode || 'never');

  console.log(`[build-product] Running: ${process.execPath} ${args.map(a => JSON.stringify(a)).join(' ')}`);

  const env = { ...process.env };
  // Avoid accidental code signing / publishing.
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;

  const res = spawnSync(process.execPath, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env,
  });
  if (res.error) die(`Failed to spawn electron-builder: ${res.error.message}`);
  if (res.status !== 0) {
    // Return failure so caller can attempt fallbacks (e.g. arm64 deb via dpkg-deb).
    return { ok: false, status: res.status };
  }
  return { ok: true, status: 0 };
}

function fallbackDebWithDpkgDeb(product, arch, version) {
  // electron-builder's bundled fpm can fail on arm64 hosts (x86 fpm binary). Fallback to dpkg-deb.
  if (!spawnSync('dpkg-deb', ['--version'], { stdio: 'ignore' }).status === 0 && !fs.existsSync('/usr/bin/dpkg-deb')) {
    // continue; we'll check properly below
  }
  const hasDpkgDeb = spawnSync('which', ['dpkg-deb'], { stdio: 'ignore' }).status === 0;
  if (!hasDpkgDeb) {
    console.warn('[build-product] WARN: dpkg-deb not available for fallback .deb packaging.');
    return null;
  }
  const slug = product.slug;
  const productName = product.productName || product.name;
  const executable = product.executableName;
  const aptPackage = product.aptPackage;
  const unpacked = path.join(DIST_ROOT, slug, `linux-${arch}-unpacked`);
  if (!fs.existsSync(unpacked)) {
    console.warn(`[build-product] WARN: unpacked dir not found for dpkg-deb fallback: ${unpacked}`);
    return null;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `finch-deb-${slug}-`));
  try {
    const optDir = path.join(tmp, 'opt', productName);
    fs.mkdirSync(optDir, { recursive: true });
    // copy unpacked
    const cp = spawnSync('bash', ['-lc', `cp -a "${unpacked}/." "${optDir}/"`], { stdio: 'inherit' });
    if (cp.status !== 0) throw new Error('copy unpacked failed');
    fs.mkdirSync(path.join(tmp, 'usr', 'bin'), { recursive: true });
    fs.symlinkSync(`/opt/${productName}/${executable}`, path.join(tmp, 'usr', 'bin', executable));
    fs.mkdirSync(path.join(tmp, 'usr', 'share', 'applications'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'usr', 'share', 'applications', `${slug}.desktop`),
`[Desktop Entry]
Name=${productName}
Comment=${product.tagline || productName}
Exec=/opt/${productName}/${executable} %U
Terminal=false
Type=Application
Icon=${executable}
Categories=Development;IDE;TextEditor;
StartupWMClass=${executable}
`);
    fs.mkdirSync(path.join(tmp, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'brandkits', slug, 'icon-512.png'), path.join(tmp, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', `${executable}.png`));
    fs.mkdirSync(path.join(tmp, 'DEBIAN'), { recursive: true });
    const du = spawnSync('du', ['-sk', tmp], { encoding: 'utf8' });
    const installedSize = (du.stdout || '0').trim().split(/\s+/)[0] || '0';
    fs.writeFileSync(path.join(tmp, 'DEBIAN', 'control'),
`Package: ${aptPackage}
Version: ${version}
Section: devel
Priority: optional
Architecture: ${arch}
Maintainer: Finch Developer Software <support@finchcode.dev>
Installed-Size: ${installedSize}
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0
Recommends: libappindicator3-1
Homepage: https://finchcode.surge.sh
Description: ${productName} - ${product.tagline || ''}
 ${product.summary || productName}
`);
    fs.writeFileSync(path.join(tmp, 'DEBIAN', 'postinst'), '#!/bin/bash\nset -e\nif command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database -q /usr/share/applications || true; fi\nif command -v gtk-update-icon-cache >/dev/null 2>&1; then gtk-update-icon-cache -q /usr/share/icons/hicolor || true; fi\n');
    fs.writeFileSync(path.join(tmp, 'DEBIAN', 'postrm'), '#!/bin/bash\nset -e\nif command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database -q /usr/share/applications || true; fi\n');
    fs.chmodSync(path.join(tmp, 'DEBIAN', 'postinst'), 0o755);
    fs.chmodSync(path.join(tmp, 'DEBIAN', 'postrm'), 0o755);
    const outDeb = path.join(DIST_ROOT, `${slug}-${version}-linux-${arch}.deb`);
    const res = spawnSync('dpkg-deb', ['--build', '--root-owner-group', tmp, outDeb], { stdio: 'inherit' });
    if (res.status !== 0) throw new Error('dpkg-deb build failed');
    // copy to per-product dir too
    const per = path.join(DIST_ROOT, slug, path.basename(outDeb));
    try { fs.copyFileSync(outDeb, per); } catch (_) {}
    return outDeb;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }
}

function collectArtifacts(slug) {
  const dir = path.join(DIST_ROOT, slug);
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir);
  // Copy top-level distributable artifacts to dist/ for release upload convenience.
  // Include common installer formats; exclude blockmaps and metadata yml.
  const keepRe = new RegExp(`^${escapeRegExp(slug)}-.*\\.(deb|tar\\.gz|AppImage|dmg|exe|zip)$`);
  const copied = [];
  for (const f of files) {
    if (!keepRe.test(f)) continue;
    if (f.endsWith('.blockmap')) continue;
    const src = path.join(dir, f);
    const dst = path.join(DIST_ROOT, f);
    try {
      // Avoid copying if same path.
      if (path.resolve(src) !== path.resolve(dst)) {
        fs.copyFileSync(src, dst);
        copied.push(dst);
      }
    } catch (e) {
      console.warn(`[build-product] WARN: could not copy ${src} -> ${dst}: ${e.message}`);
    }
  }
  return copied;
}

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function summarize(slug) {
  const dir = path.join(DIST_ROOT, slug);
  const all = [];
  function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else all.push(p);
    }
  }
  walk(dir);
  // Also list copied top-level
  if (fs.existsSync(DIST_ROOT)) {
    for (const ent of fs.readdirSync(DIST_ROOT, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.startsWith(slug + '-')) all.push(path.join(DIST_ROOT, ent.name));
    }
  }
  const uniq = Array.from(new Set(all.map(p => path.resolve(p)))).sort();
  const artifacts = uniq.filter(p => /\.(deb|tar\.gz|AppImage|dmg|exe|zip)$/.test(p) && !p.endsWith('.blockmap'));
  console.log(`\n[build-product] Artifacts for ${slug}:`);
  if (artifacts.length === 0) {
    console.log('  (none found)');
  } else {
    for (const p of artifacts) {
      const st = fs.statSync(p);
      const mb = (st.size / (1024 * 1024)).toFixed(2);
      console.log(`  - ${p} (${mb} MB)`);
    }
  }
  return artifacts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const osName = opts.os || hostOs();
  const arch = opts.arch || hostArch();
  const targets = opts.targets ? opts.targets.split(',').map(s => s.trim()).filter(Boolean) : defaultTargets(osName);

  if (!['linux', 'mac', 'win'].includes(osName)) die(`Invalid --os ${osName} (use linux|mac|win)`);
  if (!['x64', 'arm64'].includes(arch)) die(`Invalid --arch ${arch} (use x64|arm64)`);

  const base = loadYaml(path.join(ROOT, 'electron-builder.yml'));
  const pkg = readJson(path.join(ROOT, 'package.json'));

  console.log(`[build-product] repo=${ROOT}`);
  console.log(`[build-product] os=${osName} arch=${arch} dir=${!!opts.dir} targets=${opts.dir ? '(dir)' : targets.join(',')}`);
  console.log(`[build-product] products=${opts.slugs.join(', ')}`);

  fs.mkdirSync(BUILD_DIR, { recursive: true });

  const allArtifacts = [];
  for (const slug of opts.slugs) {
    const productPath = path.join(PRODUCTS_DIR, `${slug}.json`);
    if (!fs.existsSync(productPath)) die(`Unknown product slug '${slug}' (missing ${productPath})`);
    const product = readJson(productPath);
    ensureBrandkit(slug);

    const config = buildConfig(product, base);
    // Ensure version is present (electron-builder reads from package.json but be explicit)
    config.extraMetadata = { ...(config.extraMetadata || {}), version: pkg.version };

    const outDir = path.join(BUILD_DIR, slug);
    fs.mkdirSync(outDir, { recursive: true });
    const configPath = path.join(outDir, 'electron-builder.json');
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

    console.log(`\n[build-product] ===== Building ${slug} (${product.name}) =====`);
    console.log(`[build-product] config: ${configPath}`);
    const res = runBuilder(configPath, osName, arch, targets, opts.dir, opts.publish);
    if (!res.ok) {
      // Common case: electron-builder's bundled x86 fpm fails on arm64 hosts when building .deb.
      // If tar.gz succeeded and deb was requested, build deb via dpkg-deb fallback.
      const wantsDeb = !opts.dir && osName === 'linux' && targets.includes('deb');
      const tarOk = fs.existsSync(path.join(DIST_ROOT, slug, `${slug}-${pkg.version}-linux-${arch}.tar.gz`));
      if (wantsDeb && tarOk) {
        console.warn('[build-product] WARN: electron-builder failed; attempting dpkg-deb fallback for .deb (tar.gz already built)...');
        try {
          const debPath = fallbackDebWithDpkgDeb(product, arch, pkg.version);
          if (debPath) console.log(`[build-product] dpkg-deb fallback produced: ${debPath}`);
          else process.exit(res.status || 1);
        } catch (e) {
          console.error(`[build-product] dpkg-deb fallback failed: ${e.message}`);
          process.exit(res.status || 1);
        }
      } else {
        process.exit(res.status || 1);
      }
    }

    if (!opts.dir) {
      collectArtifacts(slug);
    }
    const artifacts = summarize(slug);
    allArtifacts.push(...artifacts);
  }

  console.log(`\n[build-product] Done. ${allArtifacts.length} artifact(s) produced.`);
  if (allArtifacts.length > 0) {
    console.log('[build-product] Top-level dist/ copies (for release upload):');
    for (const p of allArtifacts.filter(p => path.dirname(p) === DIST_ROOT)) {
      console.log(`  - ${p}`);
    }
  }
}

main();
