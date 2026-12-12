import {pluginError} from './i18n.mjs';
// Installed code and user settings have separate lifetimes.
import {constants} from 'node:fs';
import {copyFile, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, unlink, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {isNodeProcessAlive, isWindows, legacyPreferenceDir, samePath} from './platform.mjs';

export const runFile = promisify(execFile);
export const installRoot = join(homedir(), '.gemini', 'antigravity', 'agy-theme-pure');
export const appDir = join(installRoot, 'app');
export const preferencesPath = join(installRoot, 'preferences.json');
export const legacyDir = legacyPreferenceDir();

function isProcessAlive(pid) {
  return isNodeProcessAlive(pid);
}

async function retryOnWinBusy(fn, attempts = 5) {
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      if (!isWindows || i === attempts - 1 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        throw error;
      }
      await delay(150);
    }
  }
}

export async function migratePreferences(root = installRoot, legacy = legacyDir) {
  await mkdir(root, {recursive: true, mode: 0o700});
  try {
    await copyFile(join(legacy, 'language.json'), join(root, 'preferences.json'), constants.COPYFILE_EXCL);
  } catch (error) {
    if (!['ENOENT', 'EEXIST'].includes(error.code)) throw error;
  }
}

// Acquire the install lock atomically and detect stale owners across platforms.
export async function withInstallLock(operation, root = installRoot) {
  await mkdir(root, {recursive: true, mode: 0o700});
  const path = join(root, '.install.lock');
  if (!isWindows) {
    try {
      await runFile('/usr/bin/shlock', ['-p', String(process.pid), '-f', path]);
    } catch (error) {
      throw pluginError('update.error.installLocked', undefined, {cause: error});
    }
  } else {
    let locked = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await writeFile(path, String(process.pid), {flag: 'wx', mode: 0o600});
        locked = true;
        break;
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw pluginError('update.error.installLocked', undefined, {cause: error});
        }
        const existing = Number((await readFile(path, 'utf8').catch(() => '')).trim());
        if (existing && existing !== process.pid && isProcessAlive(existing)) {
          throw pluginError('update.error.installLocked', undefined, {cause: error});
        }
        await unlink(path).catch(() => {});
      }
    }
    if (!locked) throw pluginError('update.error.installLocked');
  }
  try { return await operation(); }
  finally { await rm(path, {force: true}); }
}

export async function stageAndReplace(root, version, populate) {
  const stage = await mkdtemp(join(root, '.install-'));
  try {
    const next = join(stage, 'app');
    await mkdir(next);
    await populate(next, stage);
    const pkg = JSON.parse(await readFile(join(next, 'package.json'), 'utf8'));
    if (pkg.name !== 'agy-theme-pure' || pkg.version !== version) throw pluginError('update.error.versionMismatch');
    if (Array.isArray(pkg.os) && !pkg.os.includes(process.platform)) throw pluginError('update.error.unsupportedPlatform');
    for (const name of ['install.mjs', 'theme.mjs', 'platform.mjs', 'file-actions.mjs', 'win-file-helper.cs', 'supervisor.mjs', 'sidebar.js', 'sidebar.css', 'planning-orb.png', 'settings.js', 'language.js', 'i18n.mjs', 'en.json', 'zh-CN.json', 'zh-TW.json', 'ja.json', 'ko.json', 'node_modules/ws/package.json']) {
      if (!(await stat(join(next, name))).isFile()) throw pluginError('update.error.missingFile', {name});
    }
    // Load the runtime imports and verify the entry point before replacing anything.
    await runFile(process.execPath, [join(next, 'theme.mjs'), '--help'], {cwd: next, timeout: 8000});
    const target = join(root, 'app');
    try {
      await retryOnWinBusy(() => rm(target, {recursive: true, force: true}));
      await retryOnWinBusy(() => rename(next, target));
    } catch (error) {
      if (!isWindows || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      // On Windows, an open Explorer tab or terminal CWD can lock the `app` directory handle
      // itself even when every file inside it is replaceable. Sync the directory contents in place.
      const keep = new Set(await readdir(next));
      for (const entry of await readdir(target).catch(() => [])) {
        if (!keep.has(entry)) {
          await retryOnWinBusy(() => rm(join(target, entry), {recursive: true, force: true}));
        }
      }
      await retryOnWinBusy(() => cp(next, target, {recursive: true, force: true}));
    }
  } finally {
    await rm(stage, {recursive: true, force: true}).catch(() => {});
  }
}

export async function installFromSource(source, root = installRoot) {
  if (samePath(source, join(root, 'app'))) return;
  const pkg = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  await stageAndReplace(root, pkg.version, async next => {
    for (const file of ['package.json', 'LICENSE', ...pkg.files]) {
      try { await copyFile(join(source, file), join(next, file)); }
      catch (error) {
        // Source checkouts build the optional native meter on first use.
        const optional = file === 'audio-meter' || file === 'audio-meter.exe';
        if (!optional || error.code !== 'ENOENT') throw error;
      }
    }
    await mkdir(join(next, 'node_modules'));
    for (const name of pkg.bundleDependencies) {
      await cp(join(source, 'node_modules', name), join(next, 'node_modules', name), {recursive: true, dereference: true});
    }
  });
}
