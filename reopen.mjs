import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isWindows, launchAntigravityApp } from './platform.mjs';

const coldStartMs = 12_000;
const quitTimeoutMs = 30_000;
const run = promisify(execFile);
const appPaths = ['/Applications/Antigravity.app', join(homedir(), 'Applications/Antigravity.app')];

export function selectWindowsMainProcess(processes) {
  if (!Array.isArray(processes)) return null;
  for (const proc of processes) {
    if (!proc) continue;
    const pid = Number(proc.ProcessId);
    const startedAt = Number(proc.StartedMs);
    const exe = String(proc.ExecutablePath || '');
    const cmd = String(proc.CommandLine || '');
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isFinite(startedAt)) continue;
    if (!/[\\/]Antigravity\.exe$/i.test(exe)) continue;
    if (/(?:^|\s)--type=/.test(cmd) || /(?:^|\s)--import=/.test(cmd) || /sidecar_sdk/i.test(cmd)) continue;
    const debug = /(?:^|\s)--remote-debugging-(?:port|pipe)(?:=|\s|$)/.test(cmd);
    return {
      pid: String(pid),
      startedAt,
      key: `${pid}/${startedAt}`,
      app: exe,
      debug
    };
  }
  return null;
}

const winPidCache = new Map();

async function runningWindowsHost() {
  let csv = '';
  try {
    ({ stdout: csv } = await run('tasklist', ['/FI', 'IMAGENAME eq Antigravity.exe', '/FO', 'CSV', '/NH'], {
      timeout: 5000,
      windowsHide: true
    }));
  } catch {
    return null;
  }

  const activePids = new Set();
  for (const line of csv.split(/\r?\n/)) {
    const match = /^"Antigravity\.exe","(\d+)"/i.exec(line.trim());
    if (match) activePids.add(match[1]);
  }
  for (const pid of winPidCache.keys()) {
    if (!activePids.has(pid)) winPidCache.delete(pid);
  }
  if (activePids.size === 0) return null;

  let hasUnseen = false;
  for (const pid of activePids) {
    const cached = winPidCache.get(pid);
    if (!cached) {
      hasUnseen = true;
      break;
    }
    if (cached.role === 'main') return cached.host;
  }
  if (!hasUnseen) return null;

  let jsonText = '';
  try {
    const psScript =
      "@(Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" | ForEach-Object { " +
      "[pscustomobject]@{ ProcessId = $_.ProcessId; ExecutablePath = $_.ExecutablePath; CommandLine = $_.CommandLine; " +
      "StartedMs = if ($_.CreationDate) { [int64]([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 } } " +
      "}) | ConvertTo-Json -Compress";
    ({ stdout: jsonText } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      timeout: 8000,
      windowsHide: true
    }));
  } catch {
    return null;
  }

  const trimmed = jsonText.trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const main = selectWindowsMainProcess(rows);
  for (const row of rows) {
    if (!row?.ProcessId) continue;
    const pid = String(row.ProcessId);
    if (main && pid === main.pid) winPidCache.set(pid, { role: 'main', host: main });
    else winPidCache.set(pid, { role: 'other' });
  }
  return main;
}

async function runningMacHost() {
  let pids;
  try {
    ({ stdout: pids } = await run('/usr/bin/pgrep', ['-x', '-u', String(process.getuid()), 'Antigravity']));
  } catch (error) {
    if (error.code === 1) return null;
    throw error;
  }
  let rows;
  try {
    ({ stdout: rows } = await run('/bin/ps', ['-ww', '-p', pids.trim().split(/\s+/).join(','),
      '-o', 'pid=,lstart=,command='], { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC0' } }));
  } catch (error) {
    if (error.code === 1) return null; // Quit between pgrep and ps.
    throw error;
  }
  for (const line of rows.trim().split('\n')) {
    const match = /^\s*(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.+)$/.exec(line);
    if (!match) continue;
    const [, pid, started, command] = match;
    const app = appPaths.find(path => {
      const binary = path + '/Contents/MacOS/Antigravity';
      return command === binary || command.startsWith(binary + ' ');
    });
    if (app) return { pid, startedAt: Date.parse(started + ' GMT'), key: pid + '/' + started, app, debug: /\s--remote-debugging-(?:port|pipe)\b/.test(command) };
  }
  return null;
}

async function runningHost() {
  return isWindows ? runningWindowsHost() : runningMacHost();
}

async function requestQuit(host, signal) {
  if (isWindows) {
    const psScript = [
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public static class AgyWinClose {',
      '  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);',
      '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);',
      '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
      '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);',
      '  public static bool ClosePid(uint targetPid) {',
      '    bool sent = false;',
      '    EnumWindows(delegate(IntPtr h, IntPtr l) {',
      '      uint p; GetWindowThreadProcessId(h, out p);',
      '      if (p == targetPid && IsWindowVisible(h)) { if (PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero)) sent = true; }',
      '      return true;',
      '    }, IntPtr.Zero);',
      '    return sent;',
      '  }',
      '}',
      '"@ -ErrorAction SilentlyContinue',
      '$pidNum = [int]$env:AGY_PID',
      '$p = Get-Process -Id $pidNum -ErrorAction SilentlyContinue',
      'if (-not $p -or $p.ProcessName -ne "Antigravity") { "false"; exit 0 }',
      'for ($i = 0; $i -lt 16; $i++) {',
      '  if ($p.MainWindowHandle -ne 0 -and $p.CloseMainWindow()) { "true"; exit 0 }',
      '  if ([AgyWinClose]::ClosePid([uint32]$pidNum)) { "true"; exit 0 }',
      '  Start-Sleep -Milliseconds 250',
      '  $p = Get-Process -Id $pidNum -ErrorAction SilentlyContinue',
      '  if (-not $p) { "true"; exit 0 }',
      '}',
      '"false"'
    ].join('\n');
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      signal,
      timeout: 10000,
      windowsHide: true,
      env: { ...process.env, AGY_PID: String(host.pid) }
    });
    return stdout.trim().toLowerCase() === 'true';
  }

  const script = `ObjC.import('AppKit'); function run([pid, path]) {
    const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(pid));
    return Boolean(app && ObjC.unwrap(app.bundleIdentifier) === 'com.google.antigravity'
      && ObjC.unwrap(app.bundleURL.path) === path && app.terminate);
  }`;
  const { stdout } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, host.pid, host.app], { signal });
  return stdout.trim() === 'true';
}

function defaultOpenApp(path, signal) {
  if (isWindows) {
    launchAntigravityApp(path);
    return Promise.resolve();
  }
  return run('/usr/bin/open', ['-a', path, '--args', '--remote-debugging-port=0'], { signal });
}

function isColdStart(host, time) {
  const age = time - host?.startedAt;
  return host && !host.debug && age >= 0 && age < coldStartMs;
}

export async function reopenColdStart(host, { current = runningHost, quit = requestQuit,
  open = defaultOpenApp,
  wait = () => delay(500), now = Date.now, signal }) {
  const active = await current();
  if (active?.key !== host.key || !isColdStart(active, now()) || signal.aborted || !await quit(host, signal)) return false;
  // Respect Antigravity's native quit or save dialog.
  const deadline = now() + quitTimeoutMs;
  while (!signal.aborted && now() < deadline) {
    await wait();
    const remaining = await current();
    if (signal.aborted || now() >= deadline) return false;
    if (!remaining) {
      await open(host.app, signal);
      return true;
    }
    if (remaining.key !== host.key) return false;
  }
  return false;
}

export function createReopenGuard(directory, { current = runningHost, reopen = reopenColdStart,
  now = Date.now, onReopened } = {}) {
  // Reuse the legacy stamp so an in-app upgrade honors a previously dismissed prompt.
  const stamp = join(directory, 'reopen-prompt.json');
  const shutdown = new AbortController();
  let previous, nextCheck = 0;
  async function loadStamp() {
    if (previous !== undefined) return;
    try {
      const stored = JSON.parse(await readFile(stamp, 'utf8'));
      previous = typeof stored === 'string' ? { key: stored } : stored;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      previous = null;
    }
  }
  async function saveStamp(value) {
    await writeFile(stamp + '.tmp', JSON.stringify(value), { mode: 0o600 });
    await rename(stamp + '.tmp', stamp);
    previous = value;
  }
  return {
    async check() {
      if (shutdown.signal.aborted || now() < nextCheck) return;
      nextCheck = now() + 2000;
      const host = await current();
      if (!isColdStart(host, now())) return;
      await loadStamp();
      if (host.key === previous?.key || host.startedAt <= previous?.blockedUntil) return;
      // Cover the quit wait and the replacement launch even if it ignores the debug flag.
      await saveStamp({ key: host.key, blockedUntil: now() + quitTimeoutMs + coldStartMs });
      if (!shutdown.signal.aborted && await reopen(host, { current, now, signal: shutdown.signal })) onReopened?.();
    },
    async connected() {
      await loadStamp();
      if (previous?.blockedUntil) await saveStamp({ key: previous.key });
    },
    stop() { shutdown.abort(); }
  };
}
