// Execute local OS file actions requested by the renderer's file-link context menu.
import { accessSync, constants as fsConstants } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { installRoot } from './deployment.mjs';
import { detectAntigravityApp, findCscExe, isWindows } from './platform.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const helperSource = join(here, 'win-file-helper.cs');
const MAX_COPY_BYTES = 5 * 1024 * 1024;
const ALLOWED_ACTIONS = new Set([
  'open',
  'openInVscode',
  'openInNotepad',
  'openApp',
  'openWith',
  'saveAs',
  'copyPath',
  'copyContent',
  'reveal'
]);

function fileExists(targetPath) {
  try {
    accessSync(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export function parseFileTarget(raw) {
  if (typeof raw !== 'string') return null;
  const input = raw.trim();
  if (!input) return null;

  let line = null;
  let candidate = input;

  if (/^file:/i.test(candidate)) {
    let url;
    try {
      url = new URL(candidate);
    } catch {
      return null;
    }
    if (url.protocol !== 'file:') return null;
    const hashMatch = /^#L(\d+)(?:-L?\d+)?$/i.exec(url.hash || '');
    if (hashMatch) line = Number(hashMatch[1]);
    url.hash = '';
    url.search = '';
    try {
      candidate = fileURLToPath(url);
    } catch {
      return null;
    }
  } else if (/^vscode:\/\/file\//i.test(candidate)) {
    let url;
    try {
      url = new URL(candidate);
    } catch {
      return null;
    }
    const decoded = decodeURIComponent(url.pathname || '');
    candidate = isWindows ? decoded.replace(/^\/([a-zA-Z]:)/, '$1') : decoded;
    const colonLine = /:(\d+)(?::\d+)?$/.exec(candidate);
    if (colonLine) {
      line = Number(colonLine[1]);
      candidate = candidate.slice(0, -colonLine[0].length);
    }
  } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    return null;
  } else {
    const hashMatch = /#L(\d+)(?:-L?\d+)?$/i.exec(candidate);
    if (hashMatch) {
      line = Number(hashMatch[1]);
      candidate = candidate.slice(0, -hashMatch[0].length);
    }
    if (isWindows) {
      if (!/^[a-zA-Z]:[\\/]/.test(candidate) && !/^\\\\[^\\]+\\[^\\]+/.test(candidate)) return null;
    } else if (!candidate.startsWith('/')) {
      return null;
    }
  }

  const normalized = resolve(candidate);
  return {
    path: normalized,
    line: Number.isInteger(line) && line > 0 ? line : null
  };
}

function queryRegAppPath(exeName) {
  if (!isWindows) return null;
  for (const root of ['HKLM', 'HKCU']) {
    const res = spawnSync(
      'reg',
      ['query', `${root}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`, '/ve'],
      { encoding: 'utf8', timeout: 2500, windowsHide: true }
    );
    if (res.status !== 0) continue;
    const match = /REG_(?:SZ|EXPAND_SZ)\s+(.+)$/im.exec(res.stdout || '');
    if (!match) continue;
    const cleaned = match[1].trim().replace(/^"(.*)"$/, '$1');
    if (cleaned && fileExists(cleaned)) return cleaned;
  }
  return null;
}

function whereExe(name) {
  if (!isWindows) return [];
  const res = spawnSync('where.exe', [name], { encoding: 'utf8', timeout: 2500, windowsHide: true });
  if (res.status !== 0) return [];
  return (res.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

let cachedApps;
export function detectOpenWithApps() {
  if (cachedApps) return cachedApps;
  if (!isWindows) {
    const apps = [];
    const macVscode = [
      '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
      join(homedir(), 'Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code')
    ].find(fileExists);
    if (macVscode) apps.push({ id: 'vscode', label: 'VS Code', exe: macVscode });
    cachedApps = apps;
    return cachedApps;
  }

  const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';

  const findFirst = (...candidates) => candidates.flat().find(p => p && fileExists(p)) || null;

  const vscodeFromWhere = whereExe('code').map(hit => resolve(dirname(hit), '..', 'Code.exe'));
  const vscodeExe = findFirst(
    vscodeFromWhere,
    queryRegAppPath('Code.exe'),
    join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    join(programFiles, 'Microsoft VS Code', 'Code.exe')
  );

  const vsExe = findFirst(
    queryRegAppPath('devenv.exe'),
    ['2022', '2019'].flatMap(year =>
      ['Community', 'Professional', 'Enterprise', 'Preview'].map(ed =>
        join(programFiles, 'Microsoft Visual Studio', year, ed, 'Common7', 'IDE', 'devenv.exe')
      )
    )
  );

  const sublimeExe = findFirst(
    whereExe('sublime_text.exe'),
    queryRegAppPath('sublime_text.exe'),
    join(programFiles, 'Sublime Text', 'sublime_text.exe'),
    join(programFiles, 'Sublime Text 3', 'sublime_text.exe')
  );

  const cursorFromWhere = whereExe('cursor').map(hit => resolve(dirname(hit), '..', '..', 'Cursor.exe'));
  const cursorExe = findFirst(
    cursorFromWhere,
    queryRegAppPath('Cursor.exe'),
    join(localAppData, 'Programs', 'cursor', 'Cursor.exe')
  );

  const notepadppExe = findFirst(
    queryRegAppPath('notepad++.exe'),
    join(programFiles, 'Notepad++', 'notepad++.exe'),
    join(programFilesX86, 'Notepad++', 'notepad++.exe')
  );

  const typoraExe = findFirst(
    queryRegAppPath('Typora.exe'),
    join(programFiles, 'Typora', 'Typora.exe'),
    join(localAppData, 'Programs', 'Typora', 'Typora.exe')
  );

  const antigravityExe = detectAntigravityApp()?.appPath || null;

  const notepadExe = findFirst(join(systemRoot, 'System32', 'notepad.exe'));
  const wtExe = findFirst(
    whereExe('wt.exe'),
    join(localAppData, 'Microsoft', 'WindowsApps', 'wt.exe')
  );
  const pwshExe = findFirst(
    whereExe('pwsh.exe'),
    join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  );
  const gitBashExe = findFirst(
    join(programFiles, 'Git', 'git-bash.exe'),
    join(programFilesX86, 'Git', 'git-bash.exe'),
    join(localAppData, 'Programs', 'Git', 'git-bash.exe')
  );
  const wslExe = findFirst(join(systemRoot, 'System32', 'wsl.exe'));

  const apps = [];
  if (vscodeExe) apps.push({ id: 'vscode', label: 'VS Code', exe: vscodeExe });
  if (vsExe) apps.push({ id: 'visualstudio', label: 'Visual Studio', exe: vsExe });
  if (sublimeExe) apps.push({ id: 'sublime', label: 'Sublime Text', exe: sublimeExe });
  if (cursorExe) apps.push({ id: 'cursor', label: 'Cursor', exe: cursorExe });
  if (notepadppExe) apps.push({ id: 'notepadpp', label: 'Notepad++', exe: notepadppExe });
  if (typoraExe) apps.push({ id: 'typora', label: 'Typora', exe: typoraExe });
  if (antigravityExe) apps.push({ id: 'antigravity', label: 'Antigravity', exe: antigravityExe });
  if (notepadExe) apps.push({ id: 'notepad', label: null, exe: notepadExe });
  if (wtExe || pwshExe) apps.push({ id: 'terminal', label: null, exe: wtExe || pwshExe, wt: Boolean(wtExe) });
  if (gitBashExe) apps.push({ id: 'gitbash', label: 'Git Bash', exe: gitBashExe });
  if (wslExe) apps.push({ id: 'wsl', label: 'WSL', exe: wslExe, wtExe });

  cachedApps = apps;
  return cachedApps;
}

export function findVsCodeExe() {
  return detectOpenWithApps().find(app => app.id === 'vscode')?.exe || null;
}

export function getFileMenuCapabilities() {
  const apps = detectOpenWithApps();
  return {
    hasVsCode: apps.some(app => app.id === 'vscode'),
    openWithApps: apps.map(({ id, label }) => ({ id, label }))
  };
}

let helperBuildPromise;
export async function ensureWinFileHelper() {
  if (!isWindows) return null;
  if (helperBuildPromise) return helperBuildPromise;
  helperBuildPromise = (async () => {
    const csc = findCscExe();
    if (!csc || !fileExists(helperSource)) return null;
    const key = createHash('sha256').update(await readFile(helperSource)).update(process.arch).digest('hex').slice(0, 16);
    const dir = join(installRoot, 'cache', 'file-helper');
    const binary = join(dir, `win-file-helper-${key}.exe`);
    if (fileExists(binary)) return binary;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const temp = join(dir, `win-file-helper-${key}.${process.pid}.tmp.exe`);
    try {
      await run(
        csc,
        [
          '/nologo',
          '/optimize+',
          '/target:winexe',
          '/r:System.Windows.Forms.dll',
          '/r:System.Drawing.dll',
          `/out:${temp}`,
          helperSource
        ],
        { windowsHide: true, timeout: 15000 }
      );
      await rename(temp, binary);
      return binary;
    } catch {
      await rm(temp, { force: true }).catch(() => {});
      return null;
    }
  })();
  const result = await helperBuildPromise;
  if (!result) helperBuildPromise = undefined;
  return result;
}

function runWinHelperDetached(helperExe, args) {
  const child = spawn(helperExe, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  child.unref();
}

async function copyTextToClipboard(text) {
  if (isWindows) {
    const helper = await ensureWinFileHelper();
    if (helper) {
      const child = spawn(helper, ['copy-text'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
      child.stdin.end(text, 'utf8');
      return;
    }
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '[Console]::InputEncoding = [System.Text.Encoding]::UTF8',
      '$t = [Console]::In.ReadToEnd()',
      'if ($t.Length -gt 0) { [System.Windows.Forms.Clipboard]::SetText($t) }'
    ].join('; ');
    const child = spawn('powershell.exe', ['-STA', '-NoProfile', '-NonInteractive', '-Command', psScript], {
      stdio: ['pipe', 'ignore', 'ignore'],
      windowsHide: true
    });
    child.stdin.end(text, 'utf8');
    return;
  }
  const child = spawn('/usr/bin/pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.end(text, 'utf8');
}

function buildAppLaunch(app, filePath, line, isDir) {
  const targetDir = isDir ? filePath : dirname(filePath);
  switch (app.id) {
    case 'vscode':
    case 'cursor':
      return { exe: app.exe, args: line && !isDir ? ['--goto', `${filePath}:${line}`] : [filePath] };
    case 'sublime':
      return { exe: app.exe, args: line && !isDir ? [`${filePath}:${line}`] : [filePath] };
    case 'notepadpp':
      return { exe: app.exe, args: line && !isDir ? [`-n${line}`, filePath] : [filePath] };
    case 'visualstudio':
      return { exe: app.exe, args: ['/Edit', filePath] };
    case 'terminal':
      if (app.wt) return { exe: app.exe, args: ['-d', targetDir] };
      return { exe: app.exe, args: ['-NoExit', '-Command', `Set-Location -LiteralPath '${targetDir.replace(/'/g, "''")}'`] };
    case 'gitbash':
      return { exe: app.exe, args: [`--cd=${targetDir}`] };
    case 'wsl':
      if (app.wtExe) return { exe: app.wtExe, args: ['wsl.exe', '--cd', targetDir] };
      return { exe: app.exe, args: ['--cd', targetDir] };
    default:
      return { exe: app.exe, args: [filePath] };
  }
}

async function launchAppWithFocus(exe, args) {
  if (isWindows) {
    const helper = await ensureWinFileHelper();
    if (helper) {
      runWinHelperDetached(helper, ['launch', exe, ...args]);
      return;
    }
  }
  spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
}

export async function executeFileAction(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const { action, appId, href, path: rawPath } = payload;
  if (!ALLOWED_ACTIONS.has(action)) return false;

  const target = parseFileTarget(href || rawPath);
  if (!target) return false;
  const filePath = target.path;

  if (action === 'copyPath') {
    await copyTextToClipboard(filePath);
    return true;
  }

  let info;
  try {
    info = await stat(filePath);
  } catch {
    return false;
  }
  const isDir = info.isDirectory();

  if (action === 'copyContent') {
    if (!info.isFile() || info.size > MAX_COPY_BYTES) return false;
    const text = await readFile(filePath, 'utf8');
    await copyTextToClipboard(text);
    return true;
  }

  if (action === 'open') {
    if (isWindows) {
      const helper = await ensureWinFileHelper();
      if (helper) {
        runWinHelperDetached(helper, ['open', filePath]);
      } else {
        const child = spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:AGY_FILE'],
          { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, AGY_FILE: filePath } }
        );
        child.unref();
      }
    } else {
      spawn('/usr/bin/open', [filePath], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  }

  if (action === 'openInVscode') {
    const app = detectOpenWithApps().find(a => a.id === 'vscode');
    if (!app) return false;
    const { exe, args } = buildAppLaunch(app, filePath, target.line, isDir);
    await launchAppWithFocus(exe, args);
    return true;
  }

  if (action === 'openInNotepad') {
    const app = detectOpenWithApps().find(a => a.id === 'notepad');
    if (!app) return false;
    await launchAppWithFocus(app.exe, [filePath]);
    return true;
  }

  if (action === 'openApp') {
    if (typeof appId !== 'string') return false;
    const app = detectOpenWithApps().find(a => a.id === appId);
    if (!app) return false;
    const { exe, args } = buildAppLaunch(app, filePath, target.line, isDir);
    await launchAppWithFocus(exe, args);
    return true;
  }

  if (action === 'openWith') {
    if (isWindows) {
      const helper = await ensureWinFileHelper();
      if (helper) {
        runWinHelperDetached(helper, ['open-with', filePath]);
      } else {
        spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', filePath], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        }).unref();
      }
    } else {
      spawn('/usr/bin/open', ['-R', filePath], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  }

  if (action === 'saveAs') {
    if (!info.isFile()) return false;
    if (isWindows) {
      const helper = await ensureWinFileHelper();
      if (helper) {
        runWinHelperDetached(helper, ['save-as', filePath]);
      } else {
        const psScript = [
          'Add-Type -AssemblyName System.Windows.Forms',
          '$dlg = New-Object System.Windows.Forms.SaveFileDialog',
          '$dlg.InitialDirectory = $env:AGY_SRC_DIR',
          '$dlg.FileName = $env:AGY_SRC_NAME',
          'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.FileName) { Copy-Item -LiteralPath $env:AGY_SRC_PATH -Destination $dlg.FileName -Force }'
        ].join('; ');
        spawn('powershell.exe', ['-STA', '-NoProfile', '-NonInteractive', '-Command', psScript], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          env: { ...process.env, AGY_SRC_PATH: filePath, AGY_SRC_DIR: dirname(filePath), AGY_SRC_NAME: basename(filePath) }
        }).unref();
      }
    } else {
      const script = 'on run argv\nset src to POSIX file (item 1 of argv)\nset dst to choose file name default name (item 2 of argv)\ndo shell script "cp -f " & quoted form of (item 1 of argv) & " " & quoted form of POSIX path of dst\nend run';
      spawn('/usr/bin/osascript', ['-e', script, filePath, basename(filePath)], {
        detached: true,
        stdio: 'ignore'
      }).unref();
    }
    return true;
  }

  if (action === 'reveal') {
    if (isWindows) {
      const helper = await ensureWinFileHelper();
      if (helper) {
        runWinHelperDetached(helper, ['reveal', filePath]);
      } else if (isDir) {
        spawn('explorer.exe', [filePath], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
      } else {
        const safe = filePath.replace(/"/g, '');
        spawn('explorer.exe', [`/select,"${safe}"`], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
          windowsVerbatimArguments: true
        }).unref();
      }
    } else {
      spawn('/usr/bin/open', ['-R', filePath], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  }

  return false;
}
