#!/usr/bin/env node
// Installer, background service manager, launcher, and diagnostics for agy-theme-pure.
import { accessSync, constants as fsConstants } from 'node:fs';
import { copyFile, mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

import {installRoot, appDir, legacyDir, preferencesPath, migratePreferences, installFromSource, withInstallLock} from './deployment.mjs';
import {locales, readCatalog} from './i18n.mjs';
import {normalizePreference, systemDefaultLocale} from './preferences.mjs';
import {
  detectAntigravityApp,
  devToolsPortFile,
  findCscExe,
  inspectWindowsShortcuts,
  isNodeProcessAlive,
  isSupportedPlatform,
  isWindows,
  launchAntigravityApp,
  logFilePath,
  patchWindowsShortcuts,
  runNpmSync,
  samePath,
  startWindowsDetachedHidden
} from './platform.mjs';

export const VERIFIED_APP_VERSIONS = ['2.35.2', '2.36.0'];
export const VERIFIED_APP_VERSION = VERIFIED_APP_VERSIONS.at(-1);
export const SERVICE_LABEL = 'com.agy-theme-pure.agent';
export const WINDOWS_RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const WINDOWS_RUN_VALUE = 'AgyThemePure';

const projectDir = dirname(fileURLToPath(import.meta.url));
const themeEntry = join(projectDir, 'theme.mjs');
const preferenceDir = installRoot;
const preferenceFile = preferencesPath;
const pidFile = join(preferenceDir, 'runner.pid');
const supervisorScript = join(installRoot, 'supervisor.mjs');
const supervisorPidFile = join(installRoot, 'supervisor.pid');
const stopSignalFile = join(installRoot, 'stop.signal');
const vbsPath = join(installRoot, 'start-hidden.vbs');
const launchAgentsDir = join(homedir(), 'Library', 'LaunchAgents');
const plistPath = join(launchAgentsDir, `${SERVICE_LABEL}.plist`);
const logFile = logFilePath(installRoot);
const portFile = devToolsPortFile();

export function parseNodeVersion(version = process.versions.node) {
  const [major = 0, minor = 0, patch = 0] = String(version).replace(/^v/, '').split('.').map(Number);
  return { major, minor, patch };
}

export function isSupportedNodeVersion(version = process.versions.node) {
  const { major, minor } = parseNodeVersion(version);
  return major > 20 || (major === 20 && minor >= 19);
}

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderLaunchAgentPlist({
  label = SERVICE_LABEL,
  nodePath = process.execPath,
  scriptPath = join(appDir, 'theme.mjs'),
  workingDirectory = appDir,
  logPath = logFile
} = {}) {
  const args = [nodePath, scriptPath, '--managed', '--no-launch', '--no-watch']
    .map(item => `    <string>${escapeXml(item)}</string>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    args,
    '  </array>',
    '  <key>WorkingDirectory</key>',
    `  <string>${escapeXml(workingDirectory)}</string>`,
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>StandardOutPath</key>',
    `  <string>${escapeXml(logPath)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${escapeXml(logPath)}</string>`,
    '</dict>',
    '</plist>',
    ''
  ].join('\n');
}

export function renderHiddenVbs({
  nodePath = process.execPath,
  supervisorPath = supervisorScript
} = {}) {
  const esc = value => String(value).replace(/"/g, '""');
  const cmd = `""${esc(nodePath)}"" ""${esc(supervisorPath)}""`;
  return `CreateObject("WScript.Shell").Run "${cmd}", 0, False\r\n`;
}

function fileExists(targetPath) {
  try {
    accessSync(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function isProcessAlive(pid) {
  return isNodeProcessAlive(pid);
}

async function readActivePid(file = pidFile) {
  try {
    const pid = Number((await readFile(file, 'utf8')).trim());
    return isProcessAlive(pid) ? pid : null;
  } catch {
    return null;
  }
}

function guiDomain() {
  if (typeof process.getuid !== 'function') return null;
  return `gui/${process.getuid()}`;
}

function isLaunchAgentLoaded() {
  if (isWindows) return false;
  const domain = guiDomain();
  if (!domain) return false;
  const result = spawnSync('/bin/launchctl', ['print', `${domain}/${SERVICE_LABEL}`], { stdio: 'ignore' });
  return result.status === 0;
}

function isWindowsAutoStartRegistered() {
  if (!isWindows) return false;
  const result = spawnSync('reg', ['query', WINDOWS_RUN_KEY, '/v', WINDOWS_RUN_VALUE], {
    stdio: 'ignore',
    windowsHide: true
  });
  return result.status === 0;
}

async function stopWindowsService() {
  const supPid = await readActivePid(supervisorPidFile);
  const runPid = await readActivePid(pidFile);
  if (supPid || runPid) {
    await mkdir(installRoot, { recursive: true });
    await writeFile(stopSignalFile, String(Date.now()));
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const sAlive = await readActivePid(supervisorPidFile);
      const rAlive = await readActivePid(pidFile);
      if (!sAlive && !rAlive) break;
      await delay(150);
    }
    for (const file of [supervisorPidFile, pidFile]) {
      const pid = await readActivePid(file);
      if (pid) {
        try { process.kill(pid); } catch { /* ignore */ }
      }
    }
    await delay(200);
  }
  await rm(stopSignalFile, { force: true }).catch(() => {});
  for (const file of [supervisorPidFile, pidFile]) {
    const pid = await readActivePid(file);
    if (!pid) await rm(file, { force: true }).catch(() => {});
  }
}

async function readLogTail(maxChars = 1200) {
  try {
    const content = await readFile(logFile, 'utf8');
    return content.slice(-maxChars).trim();
  } catch {
    return '';
  }
}

async function startWindowsService() {
  const launchedPid = startWindowsDetachedHidden(`wscript.exe "${vbsPath}"`);
  if (!launchedPid) {
    const child = spawn('wscript.exe', [vbsPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
  }

  const deadline = Date.now() + 8000;
  let supPid = null;
  let runPid = null;
  while (Date.now() < deadline) {
    supPid = await readActivePid(supervisorPidFile);
    runPid = await readActivePid(pidFile);
    if (supPid && runPid) return { supPid, runPid };
    await delay(200);
  }
  const tail = await readLogTail();
  throw Error(`Windows 后台服务未能按预期启动${tail ? `，最近日志：\n${tail}` : '。'}`);
}

async function probeDebugPages() {
  try {
    const port = Number((await readFile(portFile, 'utf8')).split(/\r?\n/)[0]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, reason: '调试端口文件无效' };
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(1500),
      redirect: 'error'
    });
    if (!response.ok) return { ok: false, port, reason: `HTTP ${response.status}` };
    const targets = (await response.json()).filter(page => {
      if (page.type !== 'page' || !page.webSocketDebuggerUrl) return false;
      try {
        const origin = new URL(page.url);
        const ws = new URL(page.webSocketDebuggerUrl);
        return origin.protocol === 'https:' && origin.hostname === '127.0.0.1' &&
          ws.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(ws.hostname) && +ws.port === port;
      } catch {
        return false;
      }
    });
    return { ok: true, port, count: targets.length };
  } catch (error) {
    return { ok: false, reason: error.code === 'ENOENT' ? '未检测到调试端口（应用未以调试模式启动）' : (error.code ?? error.message) };
  }
}

function ensurePlatformAndNode() {
  if (!isSupportedPlatform) {
    throw Error('当前版本仅适配 macOS 与 Windows 版 Antigravity。');
  }
  if (!isSupportedNodeVersion()) {
    throw Error(`需要 Node.js 20.19 或更高版本，当前版本为 v${process.versions.node}。`);
  }
}

function ensureDependencies() {
  const wsPkg = join(projectDir, 'node_modules', 'ws', 'package.json');
  if (fileExists(wsPkg)) return;
  console.log('未检测到依赖 ws，正在运行 npm ci…');
  const install = runNpmSync(['ci'], { cwd: projectDir, stdio: 'inherit' });
  if (install.status !== 0) {
    throw Error('依赖安装失败，请手动执行 npm ci 后重试。');
  }
}

async function cmdInstallWindows(flags) {
  const supPid = await readActivePid(supervisorPidFile);
  const existingPid = await readActivePid(pidFile);
  if (existingPid && !supPid) {
    throw Error(`检测到前台实例正在运行（PID ${existingPid}），请先按 Ctrl+C 停止前台进程后再安装后台服务。`);
  }

  await stopWindowsService();
  await migratePreferences();
  await installFromSource(projectDir);
  await copyFile(join(appDir, 'supervisor.mjs'), supervisorScript);
  await writeFile(vbsPath, renderHiddenVbs({ nodePath: process.execPath, supervisorPath: supervisorScript }), 'utf8');

  const reg = spawnSync(
    'reg',
    ['add', WINDOWS_RUN_KEY, '/v', WINDOWS_RUN_VALUE, '/t', 'REG_SZ', '/d', `wscript.exe "${vbsPath}"`, '/f'],
    { encoding: 'utf8', windowsHide: true }
  );
  if (reg.status !== 0) {
    throw Error(`写入开机自启注册表失败：${(reg.stderr || reg.stdout || '').trim() || '未知错误'}`);
  }

  const patchedShortcuts = patchWindowsShortcuts(true);
  const { supPid: startedSup, runPid: startedRun } = await startWindowsService();
  console.log(`已安装并启动 Windows 后台监听服务（守护 PID ${startedSup}，加载器 PID ${startedRun}）。`);
  console.log(`安装目录：${appDir}`);
  console.log(`启动脚本：${vbsPath}`);
  console.log(`开机自启：${WINDOWS_RUN_KEY}\\${WINDOWS_RUN_VALUE}`);
  console.log(`运行日志：${logFile}`);
  if (patchedShortcuts.length) {
    console.log(`已配置调试参数快捷方式（--remote-debugging-port=0）：`);
    for (const p of patchedShortcuts) console.log(`  - ${p}`);
  }

  if (flags.has('--launch')) {
    launchAntigravityApp();
    console.log('已通过调试模式启动 Antigravity。');
  } else {
    console.log('');
    console.log('如果当前已打开 Antigravity，请先完全退出后再重新从开始菜单或任务栏打开，主题会自动生效。也可以运行：');
    console.log('  node install.mjs launch');
  }
}

async function cmdInstall(flags) {
  ensurePlatformAndNode();
  ensureDependencies();
  if (isWindows) {
    await cmdInstallWindows(flags);
    return;
  }

  const domain = guiDomain();
  const existingPid = await readActivePid() || await readActivePid(join(legacyDir, 'runner.pid'));
  if (existingPid && !isLaunchAgentLoaded()) {
    throw Error(`检测到前台实例正在运行（PID ${existingPid}），请先按 Ctrl+C 停止前台进程后再安装后台服务。`);
  }

  await migratePreferences();
  await installFromSource(projectDir);
  await mkdir(launchAgentsDir, { recursive: true });
  await mkdir(dirname(logFile), { recursive: true });
  await writeFile(plistPath, renderLaunchAgentPlist(), { mode: 0o644 });

  const unloaded = spawnSync('/bin/launchctl', ['bootout', `${domain}/${SERVICE_LABEL}`], { stdio: 'ignore' });
  // bootout may return before launchd has released the previous service.
  let bootstrap;
  for (let attempt = 0; attempt < 12; attempt++) {
    bootstrap = spawnSync('/bin/launchctl', ['bootstrap', domain, plistPath], { encoding: 'utf8' });
    if (bootstrap.status !== 5 || unloaded.status !== 0) break;
    await delay(250);
  }
  if (bootstrap.status !== 0) {
    throw Error(`LaunchAgent 加载失败：${(bootstrap.stderr || bootstrap.stdout || '').trim() || '未知错误'}`);
  }

  console.log(`已安装并启动后台监听服务（${SERVICE_LABEL}）。`);
  console.log(`服务配置：${plistPath}`);
  console.log(`运行日志：${logFile}`);

  if (flags.has('--launch')) {
    launchAntigravityApp();
    console.log('已通过调试模式启动 Antigravity。');
  } else {
    console.log('');
    console.log('下次可直接从 Dock 打开 Antigravity，后台服务会在需要时自动重新打开一次并加载主题。也可以直接运行：');
    console.log('  node install.mjs launch');
    console.log('或：');
    console.log('  npm run launch');
  }
}

async function cmdUninstallWindows(flags) {
  const registered = isWindowsAutoStartRegistered();
  if (registered) {
    spawnSync('reg', ['delete', WINDOWS_RUN_KEY, '/v', WINDOWS_RUN_VALUE, '/f'], {
      stdio: 'ignore',
      windowsHide: true
    });
    console.log(`已移除开机自启注册表项：${WINDOWS_RUN_KEY}\\${WINDOWS_RUN_VALUE}`);
  }
  const restoredShortcuts = patchWindowsShortcuts(false);
  if (restoredShortcuts.length) {
    console.log('已恢复 Antigravity 快捷方式启动参数：');
    for (const p of restoredShortcuts) console.log(`  - ${p}`);
  }
  await stopWindowsService();
  await rm(vbsPath, { force: true });
  await rm(supervisorScript, { force: true });
  await rm(supervisorPidFile, { force: true });
  await rm(pidFile, { force: true });
  await rm(appDir, { recursive: true, force: true });
  console.log('已停止并移除 Windows 后台服务。');

  if (flags.has('--purge')) {
    await rm(preferencesPath, { force: true });
    await rm(join(legacyDir, 'language.json'), { force: true });
    await rm(join(installRoot, 'reopen-prompt.json'), { force: true });
    await rm(logFile, { force: true });
    await rm(logFile + '.1', { force: true });
    await rm(join(installRoot, 'cache'), { recursive: true, force: true });
    console.log(`已清理配置目录与日志：${preferenceDir}`);
  } else {
    console.log(`已保留插件偏好（${preferenceFile}），如需一并清理请运行：node install.mjs uninstall --purge`);
  }
}

async function cmdUninstall(flags) {
  ensurePlatformAndNode();
  if (isWindows) {
    await cmdUninstallWindows(flags);
    return;
  }

  const domain = guiDomain();
  const unloaded = spawnSync('/bin/launchctl', ['bootout', `${domain}/${SERVICE_LABEL}`], { stdio: 'ignore' });
  if (fileExists(plistPath)) {
    await unlink(plistPath);
    console.log(`已移除后台服务配置：${plistPath}`);
  } else if (unloaded.status === 0) {
    console.log(`已停止后台服务（${SERVICE_LABEL}）。`);
  } else {
    console.log('未检测到已安装的后台服务。');
  }

  await rm(appDir, {recursive: true, force: true});
  if (flags.has('--purge')) {
    await rm(preferencesPath, {force: true});
    await rm(join(legacyDir, 'language.json'), {force: true});
    await rm(join(installRoot, 'reopen-prompt.json'), {force: true});
    await rm(logFile, { force: true });
    console.log(`已清理配置目录与日志：${preferenceDir}`);
  } else {
    console.log(`已保留插件偏好（${preferenceFile}），如需一并清理请运行：node install.mjs uninstall --purge`);
  }
}

async function cmdLaunch() {
  ensurePlatformAndNode();
  const loaded = isWindows ? Boolean(await readActivePid(supervisorPidFile)) : isLaunchAgentLoaded();
  const pid = await readActivePid();
  launchAntigravityApp();
  console.log('已通过调试模式启动 Antigravity。');
  if (!loaded && !pid) {
    console.log('提示：当前未检测到运行中的主题加载器。你可以运行 `node install.mjs install` 安装后台服务，或运行 `npm start` 前台加载。');
  }
}

function cmdStart(rawArgs) {
  ensurePlatformAndNode();
  ensureDependencies();
  const child = spawn(process.execPath, [themeEntry, ...rawArgs], {
    cwd: projectDir,
    stdio: 'inherit'
  });
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
}

async function cmdStatus() {
  const pid = await readActivePid();
  const debug = await probeDebugPages();
  let locale;
  try {
    locale = normalizePreference(JSON.parse(await readFile(preferenceFile, 'utf8')))?.locale;
  } catch { /* default */ }
  locale ??= systemDefaultLocale() + '（系统默认）';

  if (isWindows) {
    const vbsInstalled = fileExists(vbsPath);
    const autoStart = isWindowsAutoStartRegistered();
    const supPid = await readActivePid(supervisorPidFile);
    const shortcuts = inspectWindowsShortcuts();
    const debugShortcuts = shortcuts.filter(s => s.debug).length;
    console.log(`后台启动脚本：${vbsInstalled ? `已安装 (${vbsPath})` : '未安装'}`);
    console.log(`开机自启注册：${autoStart ? `已注册 (${WINDOWS_RUN_KEY}\\${WINDOWS_RUN_VALUE})` : '未注册'}`);
    if (shortcuts.length) console.log(`快捷方式参数：${debugShortcuts}/${shortcuts.length} 已配置 --remote-debugging-port=0`);
    console.log(`守护进程状态：${supPid ? `运行中 (PID ${supPid})` : '未运行'}`);
    console.log(`加载器进程：  ${pid ? `运行中 (PID ${pid})` : '未运行'}`);
  } else {
    const plistInstalled = fileExists(plistPath);
    const loaded = isLaunchAgentLoaded();
    console.log(`后台服务文件：${plistInstalled ? `已安装 (${plistPath})` : '未安装'}`);
    console.log(`后台服务状态：${loaded ? '运行中' : '未运行'}`);
    console.log(`加载器进程：  ${pid ? `运行中 (PID ${pid})` : '未运行'}`);
  }
  console.log(`界面语言偏好：${locale}`);
  console.log(`调试端口连接：${debug.ok ? `已就绪 (127.0.0.1:${debug.port}，${debug.count} 个工作台窗口)` : debug.reason}`);
}

async function cmdDoctor() {
  let hasError = false;
  const ok = msg => console.log(`✓ ${msg}`);
  const warn = msg => console.log(`⚠ ${msg}`);
  const fail = msg => { hasError = true; console.log(`✗ ${msg}`); };

  if (process.platform === 'darwin') ok(`操作系统：macOS (${process.arch})`);
  else if (process.platform === 'win32') ok(`操作系统：Windows (${process.arch})`);
  else fail(`操作系统不受支持：${process.platform}（当前仅适配 macOS 与 Windows）`);

  if (isSupportedNodeVersion()) ok(`Node.js：v${process.versions.node}`);
  else fail(`Node.js 版本过低：v${process.versions.node}（需要 >= 20.19）`);

  const wsPkg = join(projectDir, 'node_modules', 'ws', 'package.json');
  if (fileExists(wsPkg)) {
    const wsMeta = JSON.parse(await readFile(wsPkg, 'utf8'));
    ok(`依赖 ws：v${wsMeta.version}`);
  } else {
    fail('依赖 ws 尚未安装，请运行 npm ci');
  }

  const requiredFiles = [
    'deployment.mjs', 'file-actions.mjs', 'win-file-helper.cs', 'platform.mjs', 'supervisor.mjs', 'updater.mjs', 'theme.mjs', 'reopen.mjs',
    'workbench-resource.mjs', 'sidebar.css', 'planning-orb.png', 'sidebar.js', 'language.js',
    'settings.js', 'preferences.mjs', 'palettes.json', 'i18n.mjs',
    ...(isWindows ? ['audio-meter.cs'] : []),
    ...locales.map(locale => locale + '.json')
  ];
  const missing = requiredFiles.filter(file => !fileExists(join(projectDir, file)));
  if (missing.length === 0) {
    try {
      for (const locale of locales) {
        const {host, plugin} = await readCatalog(locale);
        if (!host?.ui || !Object.keys(plugin ?? {}).length) throw Error(locale);
      }
      ok(`主题与词典文件完整（${locales.join('、')}）`);
    } catch (error) {
      fail(`界面词典解析失败：${error.message}`);
    }
  } else {
    fail(`缺少核心文件：${missing.join(', ')}`);
  }

  if (isWindows) {
    const hasSqlite = await import('node:sqlite').then(m => Boolean(m?.DatabaseSync)).catch(() => false);
    if (hasSqlite) ok('SQLite 支持：内置 node:sqlite 可用');
    else warn('未检测到内置 node:sqlite，会话缓存统计将尝试调用 sqlite3');

    const csc = findCscExe();
    if (csc) ok(`音频可视化编译器：${csc}`);
    else warn('未检测到 .NET Framework csc.exe，音频可视化功能将不可用');
  }

  const app = detectAntigravityApp();
  if (!app) {
    warn(isWindows ? '未检测到 Antigravity.exe' : '未在 /Applications 或 ~/Applications 检测到 Antigravity.app');
  } else if (VERIFIED_APP_VERSIONS.includes(app.version)) {
    ok(`Antigravity：v${app.version}（已验证版本，${app.appPath}）`);
  } else if (app.version) {
    warn(`Antigravity：v${app.version}（已验证版本为 ${VERIFIED_APP_VERSIONS.join(' / ')}，如遇样式或补丁异常欢迎提 Issue）`);
  } else {
    ok(`Antigravity：已安装于 ${app.appPath}`);
  }

  const pid = await readActivePid();
  if (isWindows) {
    const supPid = await readActivePid(supervisorPidFile);
    const autoStart = isWindowsAutoStartRegistered();
    if (supPid && pid) ok(`后台服务运行正常（守护 PID ${supPid}，加载器 PID ${pid}）`);
    else if (pid) ok(`前台加载器运行中（PID ${pid}）`);
    else if (fileExists(vbsPath)) warn('后台服务已安装但未运行，可重新执行 node install.mjs install');
    else warn('主题加载器未运行（可运行 npm start 或 node install.mjs install）');
    if (autoStart) ok(`开机自启已注册（${WINDOWS_RUN_KEY}\\${WINDOWS_RUN_VALUE}）`);
    const shortcuts = inspectWindowsShortcuts();
    if (shortcuts.length) {
      const configured = shortcuts.filter(s => s.debug).length;
      if (configured === shortcuts.length) ok(`Antigravity 快捷方式已配置调试参数（${configured}/${shortcuts.length}）`);
      else warn(`Antigravity 快捷方式仅 ${configured}/${shortcuts.length} 个配置了 --remote-debugging-port=0，可重新执行 node install.mjs install`);
    }
  } else {
    const loaded = isLaunchAgentLoaded();
    if (loaded && pid) ok(`后台服务运行正常（PID ${pid}）`);
    else if (pid) ok(`前台加载器运行中（PID ${pid}）`);
    else if (fileExists(plistPath)) warn('后台服务已安装但未运行，可重新执行 node install.mjs install');
    else warn('主题加载器未运行（可运行 npm start 或 node install.mjs install）');
  }

  const debug = await probeDebugPages();
  if (debug.ok) {
    ok(`本机调试连接正常（127.0.0.1:${debug.port}，发现 ${debug.count} 个工作台窗口）`);
  } else {
    warn(`调试连接：${debug.reason}`);
  }

  if (fileExists(preferenceFile)) {
    try {
      const saved = JSON.parse(await readFile(preferenceFile, 'utf8'));
      ok(`插件偏好文件正常（${saved.locale}）`);
    } catch (error) {
      if (error.code === 'EPERM' || error.code === 'EACCES') {
        warn(`无权限读取插件偏好文件：${preferenceFile}（${error.code}）`);
      } else {
        warn(`插件偏好文件损坏：${preferenceFile}`);
      }
    }
  } else {
    ok('插件偏好文件尚未生成（首次更改插件设置时自动创建）');
  }

  if (hasError) process.exitCode = 1;
}

function printHelp() {
  console.log([
    'agy-theme-pure 管理工具（macOS / Windows Antigravity 明暗主题与多语言界面）',
    '',
    '用法：node install.mjs <命令> [选项]',
    '',
    '命令：',
    '  install [--launch]   安装并启动后台监听服务（macOS LaunchAgent / Windows 后台守护），可选立即打开应用',
    '  uninstall [--purge]  停止并移除后台监听服务（加 --purge 一并清理插件偏好和日志）',
    '  launch               以调试模式启动 Antigravity（配合后台服务使用）',
    '  start                前台运行并监听文件热更新（等同 npm start，按 Ctrl+C 还原）',
    '  status               查看后台服务、进程与工作台连接状态',
    '  doctor               一键检查 Node、依赖、Antigravity 版本与调试连接',
    '  help                 显示本帮助信息'
  ].join('\n'));
}

async function main() {
  const [command = 'help', ...rest] = process.argv.slice(2);
  const flags = new Set(rest);
  switch (command) {
    case 'install': await withInstallLock(() => cmdInstall(flags)); break;
    case 'uninstall': await withInstallLock(() => cmdUninstall(flags)); break;
    case 'launch': await cmdLaunch(); break;
    case 'start': cmdStart(rest); break;
    case 'status': await cmdStatus(); break;
    case 'doctor': await cmdDoctor(); break;
    case 'help':
    case '--help':
    case '-h':
      printHelp();
      break;
    default:
      console.error(`未知命令：${command}\n`);
      printHelp();
      process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url));
if (isDirectRun) {
  main().catch(error => {
    console.error(`错误：${error.message}`);
    process.exit(1);
  });
}
