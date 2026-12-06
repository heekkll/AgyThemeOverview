#!/usr/bin/env node
// Load the workbench theme and its local display-language preference.
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import WebSocket from 'ws';
import {fileURLToPath} from 'node:url';
import {appDir, installRoot, migratePreferences, preferencesPath} from './deployment.mjs';
import {ensureWinFileHelper, executeFileAction, getFileMenuCapabilities} from './file-actions.mjs';
import {devToolsPortFile, isNodeProcessAlive, isSupportedPlatform, launchAntigravityApp, samePath} from './platform.mjs';
import {applyRelease, automaticUpdateChecks, checkRelease} from './updater.mjs';
import {createSessionUsageReader} from './session-usage.mjs';
import {createAudioMeter} from './audio-meter.mjs';
import { normalizePreference, systemDefaultLocale } from './preferences.mjs';
import {locales, formatMessage} from './i18n.mjs';
import initialPalettes from './palettes.json' with {type: 'json'};
import { themeWorkbenchResource } from './workbench-resource.mjs';
import { createReopenGuard } from './reopen.mjs';

const args = new Set(process.argv.slice(2));
if (args.has('--help') || args.has('-h')) {
  console.log([
    '用法：node theme.mjs [选项]',
    '',
    '选项：',
    '  --no-launch   不自动打开 Antigravity，仅等待并连接已开启调试端口的窗口',
    '  --no-watch    仅在启动时读取主题与词典文件，不持续轮询磁盘变更',
    '  -h, --help    显示帮助信息'
  ].join('\n'));
  process.exit(0);
}
const autoLaunch = !args.has('--no-launch');
const watchFiles = !args.has('--no-watch');

const portFile = devToolsPortFile();
const sessions = new Map();
const readSessionUsage = createSessionUsageReader();
let stopping = false;
let latestBands = null;
const audioMeter = createAudioMeter(bands => {
  latestBands = bands;
  for (const session of sessions.values()) if (session.audioWanted) session.sendAudio(bands);
});
const managed = args.has('--managed') && samePath(fileURLToPath(import.meta.url), join(appDir, 'theme.mjs'));
let updateState = {status: 'idle', revision: 0, managed};
let candidate;
function setUpdate(status, fields = {}) {
  updateState = {status, revision: updateState.revision + 1, managed, ...fields};
}

let checking = false;
let manualCheck = false;
const scheduleUpdates = automaticUpdateChecks(() => { void handleUpdate('check', true); });
async function handleUpdate(action, automatic = false) {
  if (['installing', 'restarting'].includes(updateState.status) || stopping) return;
  try {
    if (action === 'check') {
      if (!automatic) {
        manualCheck = true;
        setUpdate('checking');
      }
      if (checking) return;
      checking = true;
      try {
        const {pluginVersion} = await readAssets();
        const result = await checkRelease(pluginVersion);
        if (stopping || ['installing', 'restarting'].includes(updateState.status)) return;
        if (!manualCheck && !preference.autoCheckUpdates) return;
        candidate = result.status === 'available' ? result : undefined;
        const status = manualCheck || candidate ? result.status : 'idle';
        setUpdate(status, {version: result.version, notes: result.notes});
      } catch (error) {
        // A transient background failure must not discard an already verified release.
        if (manualCheck) throw error;
      } finally {
        checking = false;
        manualCheck = false;
      }
    } else if (managed && candidate && action === 'apply:' + candidate.version) {
      const {version} = candidate;
      setUpdate('installing', {version});
      await applyRelease(installRoot, candidate);
      setUpdate('restarting', {version});
      // KeepAlive / supervisor starts the updated entry point after this runner releases its lock.
      stop();
    }
  } catch (error) {
    candidate = undefined;
    setUpdate('error', {errorId: error.messageId, errorValues: error.messageValues, detail: error.cause?.code || error.message});
  }
}

async function pages() {
  const port = Number((await readFile(portFile, 'utf8')).split(/\r?\n/)[0]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('调试端口无效');
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(1800), redirect: 'error'
  });
  if (!response.ok) throw Error('调试端口尚未就绪');
  return (await response.json()).filter(page => {
    if (page.type !== 'page' || !page.webSocketDebuggerUrl) return false;
    const origin = new URL(page.url);
    const ws = new URL(page.webSocketDebuggerUrl);
    return origin.protocol === 'https:' && origin.hostname === '127.0.0.1' &&
      ws.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(ws.hostname) && +ws.port === port;
  });
}

async function renderer(page) {
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const workbenchResource = new URL('/main.js', page.url).href;
  let workbenchResourceSeen = false;
  let next = 0;
  let mainContext;
  let frameId;
  function close() { socket.close(); }
  socket.addEventListener('close', () => {
    for (const reject of pending.values()) reject(Error('窗口已关闭'));
    pending.clear();
  });
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    const event = msg.params;
    if (msg.method === 'Fetch.requestPaused') {
      workbenchResourceSeen = true;
      themeWorkbenchResource(command, event, workbenchResource, warning => console.warn(warning), preference.palette, palettes)
        .catch(error => report('工作台默认配色和菜单翻译加载失败：' + error.message));
    }
    if (msg.method === 'Runtime.executionContextCreated' && event.context.auxData?.isDefault &&
        event.context.auxData.frameId === frameId && event.context.origin === new URL(page.url).origin)
      mainContext = event.context.id;
    if (msg.method === 'Runtime.executionContextsCleared' ||
        (msg.method === 'Runtime.executionContextDestroyed' && event.executionContextId === mainContext))
      mainContext = undefined;
    if (msg.method === 'Runtime.bindingCalled' && event.executionContextId === mainContext &&
        event.name === '__agyPureSaveLanguage' && event.payload.length < 4096) {
      try {
        remember(JSON.parse(event.payload)).catch(error => report('插件偏好暂未写入：' + error.message));
      } catch { /* ignore non-preference payloads */ }
    }
    if (msg.method === 'Runtime.bindingCalled' && mainContext != null && event.executionContextId === mainContext &&
        event.name === '__agyPureUpdate' && typeof event.payload === 'string' && event.payload.length < 80) {
      void handleUpdate(event.payload);
    }
    if (msg.method === 'Runtime.bindingCalled' && mainContext != null && event.executionContextId === mainContext &&
        event.name === '__agyPureFileAction' && typeof event.payload === 'string' && event.payload.length < 4096) {
      try {
        void executeFileAction(JSON.parse(event.payload)).catch(error => report('文件操作失败：' + error.message));
      } catch { /* ignore malformed payloads */ }
    }
    pending.get(msg.id)?.(msg.error ? Error(msg.error.message) : null, msg.result);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(Error('连接超时')); close(); }, 3000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('连接失败')); }, { once: true });
  });
  function command(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => done(Error(method + ' 响应超时')), method.startsWith('Fetch.') ? 15000 : 4000);
      function done(error, value) {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(error); else resolve(value);
      }
      pending.set(id, done);
      try { socket.send(JSON.stringify({ id, method, params })); } catch (error) { done(error); }
    });
  }
  async function evaluate(expression) {
    const reply = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.text);
    return reply.result.value;
  }
  try {
    await command('Fetch.enable', {patterns:[{urlPattern:workbenchResource, resourceType:'Script', requestStage:'Response'}]});
    frameId = (await command('Page.getFrameTree', {})).frameTree.frame.id;
    await command('Runtime.enable', {});
    await command('Runtime.addBinding', {name: '__agyPureSaveLanguage'});
    await command('Runtime.addBinding', {name: '__agyPureUpdate'});
    await command('Runtime.addBinding', {name: '__agyPureFileAction'});
  } catch (error) {
    close();
    throw error;
  }
  let sendingAudio = false;
  let pendingBands;
  async function sendAudio(bands) {
    pendingBands = bands;
    if (sendingAudio) return;
    sendingAudio = true;
    try {
      while (pendingBands !== undefined && socket.readyState === WebSocket.OPEN) {
        const frame = pendingBands;
        pendingBands = undefined;
        await evaluate(`globalThis.__agyPureSidebar?.audioFrame?.(${JSON.stringify(frame)})`);
      }
    } catch { /* the window may navigate or close between frames */ }
    finally { sendingAudio = false; }
  }
  let readingUsage = false;
  async function refreshUsage(request) {
    if (!request?.id || readingUsage) return;
    const {id, answerStep} = request;
    readingUsage = true;
    try {
      const counts = await readSessionUsage(id, answerStep);
      if (socket.readyState === WebSocket.OPEN)
        await evaluate(`globalThis.__agyPureSidebar?.setCacheUsage?.(${JSON.stringify(id)}, ${JSON.stringify(counts)})`);
    } catch { /* the card or its window may have closed during the read */ }
    finally { readingUsage = false; }
  }
  return { socket, close, evaluate, sendAudio, refreshUsage, audioWanted: false,
    async reloadNewWindow() {
      if (!workbenchResourceSeen) await command('Page.reload', {ignoreCache:true});
    }
  };
}

const preferenceDir = installRoot;
const preferenceFile = preferencesPath;
await migratePreferences();
const pidFile = join(preferenceDir, 'runner.pid');
let palettes = initialPalettes;
let preference;
try {
  preference = normalizePreference(JSON.parse(await readFile(preferenceFile, 'utf8')));
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('插件偏好读取失败，暂用默认设置。');
}
preference ??= normalizePreference({locale: systemDefaultLocale(), time: 0});

function isProcessAlive(pid) {
  return isNodeProcessAlive(pid);
}

async function acquireLock() {
  await mkdir(preferenceDir, {recursive: true});
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(pidFile, String(process.pid), {flag: 'wx', mode: 0o600});
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const existing = Number((await readFile(pidFile, 'utf8').catch(() => '')).trim());
      if (existing && existing !== process.pid && isProcessAlive(existing)) {
        throw Error(`已有另一个 agy-theme-pure 实例正在运行（PID ${existing}）。如已安装后台服务，请先运行 node install.mjs uninstall，或直接运行 node install.mjs launch 打开 Antigravity。`);
      }
      await unlink(pidFile).catch(() => {});
    }
  }
  throw Error('无法获取运行锁，请稍后重试。');
}

async function releaseLock() {
  try {
    const current = Number((await readFile(pidFile, 'utf8')).trim());
    if (current === process.pid) await unlink(pidFile);
  } catch { /* ignore */ }
}

// Serialize simultaneous selections and keep the last completed preference across launches.
let saving = Promise.resolve();
function remember(value) {
  const saved = normalizePreference(value, palettes);
  if (!saved || saved.time <= preference.time) return saving;
  const write = saving.then(async () => {
    if (saved.time <= preference.time) return;
    await mkdir(preferenceDir, {recursive: true});
    const temp = preferenceFile + '.' + process.pid + '.tmp';
    await writeFile(temp, JSON.stringify(saved), {mode: 0o600});
    await rename(temp, preferenceFile);
    preference = saved;
    if (!stopping) scheduleUpdates(saved.autoCheckUpdates);
  });
  saving = write.catch(() => {});
  return write;
}

let cachedAssets;
function paletteStyles(themes) {
  function rule(selector, colors) {
    const declarations = Object.entries(colors).map(([name, value]) =>
      `--agy-${name}: ${Array.isArray(value) ? 'light-dark(' + value.join(', ') + ')' : value};`);
    return `${selector} { ${declarations.join(' ')} }`;
  }
  return Object.entries(themes).map(([id, theme]) => {
    const root = `:root[data-agy-palette=${JSON.stringify(id)}]`;
    const rules = [rule(root, theme.colors)];
    if (theme.navigation) rules.push(rule(root + ' [data-testid="sidebar-split"] [role="navigation"]', theme.navigation));
    if (theme.selectedConversation) rules.push(rule(root + ' .agy-sidebar-row[data-selected="true"]', theme.selectedConversation));
    return rules.join('\n');
  }).join('\n');
}
const planningOrb = await readFile(new URL('planning-orb.png', import.meta.url), 'base64');
async function readAssets() {
  if (!watchFiles && cachedAssets) return cachedAssets;
  const assetNames = ['sidebar.css', 'sidebar.js', 'language.js', 'settings.js', 'package.json', 'palettes.json', ...locales.map(locale => locale + '.json')];
  const [stylesheet, sidebar, language, settings, manifest, paletteSource, ...translations] = await Promise.all(
    assetNames.map(file => readFile(new URL(file, import.meta.url), 'utf8')));
  const {version: pluginVersion} = JSON.parse(manifest);
  palettes = JSON.parse(paletteSource);
  const options = Object.fromEntries(Object.entries(palettes).map(([id, {label, colors}]) => [id, {label, canvas: colors.canvas}]));
  const css = paletteStyles(palettes) + '\n' + stylesheet + '\n:root[data-agy-pure-sidebar]{--agy-planning-orb:url("data:image/png;base64,' + planningOrb + '")}';
  const hash = createHash('sha256').update(css).update(sidebar).update(language).update(settings)
    .update(paletteSource).update(normalizePreference.toString()).update(formatMessage.toString()).update(pluginVersion);
  for (const translation of translations) hash.update(translation);
  const version = hash.digest('hex');
  if (cachedAssets?.version === version) return cachedAssets;
  const catalogs = Object.fromEntries(locales.map((locale, i) => [locale, JSON.parse(translations[i])]));
  cachedAssets = {css, sidebar, language, settings, catalogSource: JSON.stringify(catalogs), version, pluginVersion, options};
  return cachedAssets;
}

const fileMenuCapabilities = getFileMenuCapabilities();
void ensureWinFileHelper().catch(() => {});
async function bundle() {
  const { css, sidebar, language, settings, catalogSource, version, pluginVersion, options } = await readAssets();
  const source = `(()=>{if (!document.body || !document.querySelector('.agy-shell,.settings-modal-container')) return null;
    const version = ${JSON.stringify(version)};
    const catalogs = ${catalogSource};
    const formatMessage = ${formatMessage};
    const localize = (locale, id, values) => formatMessage(catalogs[locale]?.plugin[id] ?? catalogs.en.plugin[id], values);
    (${sidebar})(${JSON.stringify(css)}, version, localize, ${JSON.stringify(fileMenuCapabilities)});
    (${language})(catalogs, ${JSON.stringify(preference)}, version, (${normalizePreference}), (${settings}), ${JSON.stringify(pluginVersion)}, ${JSON.stringify(options)}, localize, formatMessage);
    return version;})()`;
  return {version, source};
}

const reopenGuard = managed
  ? createReopenGuard(preferenceDir, { onReopened: () => { launchedHere = true; } })
  : null;
function stop() { stopping = true; scheduleUpdates(false); reopenGuard?.stop(); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('message', message => {
  if (message?.type === 'stop') stop();
});
if (!isSupportedPlatform) throw Error('当前版本仅适配 macOS 与 Windows 版 Antigravity');
await acquireLock();
let launchedHere = false;
if (autoLaunch) {
  try { await pages(); } catch {
    try {
      launchAntigravityApp();
      launchedHere = true;
    } catch (error) {
      await releaseLock();
      throw error;
    }
  }
}
let status = '';
function report(message) {
  if (message !== status) console.log(message);
  status = message;
}
try {
  scheduleUpdates(preference.autoCheckUpdates);
  while (!stopping) {
    try {
      const targets = await pages().catch(async error => {
        await reopenGuard?.check();
        throw error;
      });
      if (targets.length) await reopenGuard?.connected();
      const source = await bundle();
      const urls = new Set(targets.map(page => page.webSocketDebuggerUrl));
      for (const [url, session] of sessions) {
        if (!urls.has(url) || session.socket.readyState !== WebSocket.OPEN) {
          session.close();
          sessions.delete(url);
        }
      }
      let count = 0;
      for (const page of targets) {
        const url = page.webSocketDebuggerUrl;
        if (!sessions.has(url)) {
          const session = await renderer(page);
          sessions.set(url, session);
          if (launchedHere) {
            launchedHere = false;
            await session.reloadNewWindow();
          }
        }
        const session = sessions.get(url);
        const state = await session.evaluate(`(()=>{
          const lang = globalThis.__agyPureLanguage, theme = globalThis.__agyPureSidebar;
          return {version: lang?.version, preference: lang?.preference, updateRevision: lang?.updateRevision,
            wantsAudio: theme?.wantsAudio?.(), usageRequest: theme?.usageRequest?.(),
            sidebarReady: theme?.nav?.isConnected || !document.querySelector('[data-testid="sidebar-split"] [role=navigation]')};
        })()`);
        await remember(state.preference);
        if (state.version !== source.version || !state.sidebarReady) {
          if (!await session.evaluate(source.source)) continue;
        } else if (state.preference?.time < preference.time || (state.preference?.time === preference.time &&
          (['locale', 'palette', 'font', 'sidebarStyle', 'smoothing', 'composerGlow', 'showContextUsage', 'showGeminiQuota', 'audioVisualizer', 'autoCheckUpdates'].some(key => state.preference[key] !== preference[key]) ||
           JSON.stringify(state.preference.pinnedProjects) !== JSON.stringify(preference.pinnedProjects)))) {
          await session.evaluate(`globalThis.__agyPureLanguage.sync(${JSON.stringify(preference)})`);
        }
        if (state.updateRevision !== updateState.revision || state.version !== source.version || !state.sidebarReady) {
          await session.evaluate(`globalThis.__agyPureLanguage?.setUpdateState(${JSON.stringify(updateState)})`);
        }
        const wantsAudio = Boolean(state.wantsAudio && preference.audioVisualizer);
        if (session.audioWanted !== wantsAudio || state.version !== source.version) {
          session.audioWanted = wantsAudio;
          void session.sendAudio(wantsAudio ? latestBands : null);
        }
        if (session.audioStatus !== audioMeter.status || state.version !== source.version) {
          session.audioStatus = audioMeter.status;
          await session.evaluate(`globalThis.__agyPureLanguage?.setAudioStatus?.(${JSON.stringify(session.audioStatus)})`);
        }
        void session.refreshUsage(state.usageRequest);
        count++;
      }
      audioMeter.sync(preference.audioVisualizer, [...sessions.values()].some(s => s.audioWanted));
      report(count
        ? `已加载工作台主题和语言设置（${count} 个窗口）${watchFiles ? '，正在监听文件变化。' : '。'}`
        : '等待 Antigravity 工作台打开…');
    } catch (error) {
      audioMeter.sync(preference.audioVisualizer, false);
      report(`等待 Antigravity 的本机调试连接（${error.code ?? error.message}）。`);
    }
    if (!stopping) await delay(1000);
  }
} finally {
  reopenGuard?.stop();
  scheduleUpdates(false);
  audioMeter.sync(false, false);
  await Promise.allSettled([...sessions.values()].map(async session => {
    try { await session.evaluate('globalThis.__agyPureLanguage?.remove(); globalThis.__agyPureSidebar?.remove()'); }
    finally { session.close(); }
  }));
  await saving;
  await releaseLock();
}
