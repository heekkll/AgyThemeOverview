// Cross-platform OS, path, Antigravity detection, and process helpers.
import { accessSync, constants as fsConstants } from 'node:fs';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const isWindows = process.platform === 'win32';
export const isMac = process.platform === 'darwin';
export const isSupportedPlatform = isMac || isWindows;

function fileExists(targetPath) {
  try {
    accessSync(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export function samePath(a, b) {
  if (!a || !b) return false;
  const ra = resolve(a);
  const rb = resolve(b);
  return isWindows ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function antigravityProfileDir() {
  if (isWindows) {
    return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Antigravity');
  }
  return join(homedir(), 'Library', 'Application Support', 'Antigravity');
}

export function devToolsPortFile() {
  return join(antigravityProfileDir(), 'DevToolsActivePort');
}

// These routes share the 2.40 workbench. Switching tabs changes the URL but
// keeps the same document and CDP target. Exclude unrelated local previews.
function isHttpWorkbenchPath(path) {
  return path === '/' || /^\/(?:feeds|history|settings|settings-standalone|chatski-connect)\/?$/.test(path) ||
    /^\/(?:c|battle)\/[^/]+\/?$/.test(path) || /^\/forked\/[^/]+\/[^/]+\/?$/.test(path) ||
    /^\/view\/[^/]+(?:\/|$)/.test(path) || /^\/(?:sidecars|customizations|plugins)(?:\/|$)/.test(path);
}

export function isWorkbenchPage(page, port) {
  if (page?.type !== 'page' || !page.webSocketDebuggerUrl) return false;
  try {
    const origin = new URL(page.url);
    const ws = new URL(page.webSocketDebuggerUrl);
    const httpWorkbench = origin.protocol === 'http:' && Number(origin.port) > 0 && isHttpWorkbenchPath(origin.pathname);
    return (origin.protocol === 'https:' || httpWorkbench) && origin.hostname === '127.0.0.1' &&
      !origin.username && !origin.password && !ws.username && !ws.password &&
      ws.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(ws.hostname) && Number(ws.port) === port;
  } catch {
    return false;
  }
}

export function legacyPreferenceDir() {
  if (isWindows) {
    return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'agy-theme-pure');
  }
  return join(homedir(), 'Library', 'Application Support', 'agy-theme-pure');
}

export function logFilePath(installRoot) {
  if (isWindows) {
    return join(installRoot, 'agy-theme-pure.log');
  }
  return join(homedir(), 'Library', 'Logs', 'agy-theme-pure.log');
}

export function audioCacheDir(installRoot) {
  if (isWindows) {
    return join(installRoot, 'cache', 'audio');
  }
  return join(homedir(), 'Library', 'Caches', 'agy-theme-pure', 'audio');
}

function readWindowsShortcutTarget(lnkPath) {
  if (!fileExists(lnkPath)) return null;
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:AGY_LNK); $s.TargetPath'
    ],
    {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      env: { ...process.env, AGY_LNK: lnkPath }
    }
  );
  if (result.status !== 0) return null;
  const target = (result.stdout || '').trim();
  return target && fileExists(target) ? target : null;
}

function readWindowsExeVersion(exePath) {
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '(Get-Item -LiteralPath $env:AGY_EXE).VersionInfo.FileVersion'
    ],
    {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      env: { ...process.env, AGY_EXE: exePath }
    }
  );
  if (result.status !== 0) return null;
  const raw = (result.stdout || '').trim();
  if (!raw) return null;
  // Normalize 4-part FileVersion like "2.36.0.0" if needed, keeping "2.36.0" intact.
  const parts = raw.split('.');
  if (parts.length === 4 && parts[3] === '0') return parts.slice(0, 3).join('.');
  return raw;
}

export function detectAntigravityApp() {
  if (isWindows) {
    const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'];
    const candidates = [
      join(localAppData, 'Programs', 'Antigravity', 'Antigravity.exe'),
      join(programFiles, 'Antigravity', 'Antigravity.exe'),
      programFilesX86 ? join(programFilesX86, 'Antigravity', 'Antigravity.exe') : null
    ].filter(Boolean);

    let appPath = candidates.find(fileExists) || null;
    if (!appPath) {
      const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
      const shortcut = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Antigravity.lnk');
      appPath = readWindowsShortcutTarget(shortcut);
    }
    if (!appPath) return null;
    const version = readWindowsExeVersion(appPath);
    return { appPath, version };
  }

  const candidates = [
    '/Applications/Antigravity.app',
    join(homedir(), 'Applications', 'Antigravity.app')
  ];
  for (const appPath of candidates) {
    const infoPlist = join(appPath, 'Contents', 'Info.plist');
    if (!fileExists(infoPlist)) continue;
    let version = null;
    const plutil = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', infoPlist], {
      encoding: 'utf8'
    });
    if (plutil.status === 0) version = plutil.stdout.trim() || null;
    return { appPath, version };
  }
  return null;
}

export function launchAntigravityApp(appPath) {
  if (isWindows) {
    const exe = appPath || detectAntigravityApp()?.appPath;
    if (!exe || !fileExists(exe)) {
      throw Error('无法找到 Antigravity.exe，请确认已安装 Antigravity。');
    }
    const child = spawn(exe, ['--remote-debugging-port=0'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return;
  }

  const open = spawnSync('/usr/bin/open', ['-a', appPath || 'Antigravity', '--args', '--remote-debugging-port=0']);
  if (open.status !== 0) {
    throw Error('无法打开 Antigravity，请确认已将其安装在 /Applications/Antigravity.app。');
  }
}

export function isNodeProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch (error) {
    alive = error.code === 'EPERM';
  }
  if (!alive || !isWindows) return alive;
  const check = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    timeout: 4000,
    windowsHide: true
  });
  if (check.status !== 0) return alive;
  return /^"node\.exe","\d+"/im.test(check.stdout || '');
}

export function startWindowsDetachedHidden(commandLine) {
  const psScript =
    "$cfg = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -Property @{ ShowWindow = [uint16]0 } -ClientOnly; " +
    "$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:AGY_CMD; ProcessStartupInformation = $cfg }; " +
    "if ($res.ReturnValue -eq 0) { $res.ProcessId } else { exit 1 }";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
    timeout: 8000,
    windowsHide: true,
    env: { ...process.env, AGY_CMD: commandLine }
  });
  if (result.status === 0) {
    const pid = Number((result.stdout || '').trim());
    if (Number.isInteger(pid) && pid > 0) return pid;
  }
  return null;
}

export function windowsAntigravityShortcutPaths() {
  if (!isWindows) return [];
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  const candidates = [
    join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Antigravity.lnk'),
    join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar', 'Antigravity.lnk'),
    join(homedir(), 'Desktop', 'Antigravity.lnk')
  ];
  return candidates.filter(fileExists);
}

export function patchWindowsShortcuts(enable) {
  if (!isWindows) return [];
  const shortcuts = windowsAntigravityShortcutPaths();
  if (shortcuts.length === 0) return [];
  const psScript = [
    '$ws = New-Object -ComObject WScript.Shell',
    '$enable = $env:AGY_ENABLE -eq "1"',
    '$paths = $env:AGY_SHORTCUTS -split "`n" | Where-Object { $_ -and (Test-Path -LiteralPath $_) }',
    '$changed = @()',
    'foreach ($p in $paths) {',
    '  try {',
    '    $s = $ws.CreateShortcut($p)',
    '    if ($s.TargetPath -notmatch "Antigravity\\.exe$") { continue }',
    '    $args = [string]$s.Arguments',
    '    if ($enable) {',
    '      if ($args -notmatch "(?:^|\\s)--remote-debugging-(?:port|pipe)(?:=|\\s|$)") {',
    '        $s.Arguments = ($args.Trim() + " --remote-debugging-port=0").Trim()',
    '        $s.Save()',
    '        $changed += $p',
    '      }',
    '    } else {',
    '      $next = ($args -replace "(?:^|\\s)--remote-debugging-port=0(?=\\s|$)", "").Trim()',
    '      if ($next -ne $args.Trim()) {',
    '        $s.Arguments = $next',
    '        $s.Save()',
    '        $changed += $p',
    '      }',
    '    }',
    '  } catch {}',
    '}',
    '$changed -join "`n"'
  ].join('; ');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
    timeout: 8000,
    windowsHide: true,
    env: {
      ...process.env,
      AGY_ENABLE: enable ? '1' : '0',
      AGY_SHORTCUTS: shortcuts.join('\n')
    }
  });
  if (res.status !== 0) return [];
  return (res.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

export function inspectWindowsShortcuts() {
  if (!isWindows) return [];
  const shortcuts = windowsAntigravityShortcutPaths();
  if (shortcuts.length === 0) return [];
  const psScript = [
    '$ws = New-Object -ComObject WScript.Shell',
    '$paths = $env:AGY_SHORTCUTS -split "`n" | Where-Object { $_ -and (Test-Path -LiteralPath $_) }',
    '$out = @()',
    'foreach ($p in $paths) {',
    '  try {',
    '    $s = $ws.CreateShortcut($p)',
    '    if ($s.TargetPath -match "Antigravity\\.exe$") {',
    '      $hasFlag = [string]$s.Arguments -match "(?:^|\\s)--remote-debugging-(?:port|pipe)(?:=|\\s|$)"',
    '      $out += [pscustomobject]@{ path = $p; debug = [bool]$hasFlag }',
    '    }',
    '  } catch {}',
    '}',
    '@($out) | ConvertTo-Json -Compress'
  ].join('; ');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
    timeout: 8000,
    windowsHide: true,
    env: { ...process.env, AGY_SHORTCUTS: shortcuts.join('\n') }
  });
  if (res.status !== 0 || !res.stdout?.trim()) return [];
  try {
    const parsed = JSON.parse(res.stdout.trim());
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

export function findCscExe() {
  if (!isWindows) return null;
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    join(systemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    join(systemRoot, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ];
  return candidates.find(fileExists) || null;
}

export function runNpmSync(args, options = {}) {
  if (isWindows) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return spawnSync(comspec, ['/d', '/s', '/c', 'npm', ...args], {
      windowsHide: true,
      ...options
    });
  }
  return spawnSync('npm', args, options);
}

export async function runNpmAsync(args, options = {}) {
  if (isWindows) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return execFileAsync(comspec, ['/d', '/s', '/c', 'npm', ...args], {
      windowsHide: true,
      ...options
    });
  }
  return execFileAsync('npm', args, options);
}
