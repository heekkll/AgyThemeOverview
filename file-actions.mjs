// Execute local OS file actions requested by the renderer's file-link context menu.
import { accessSync, constants as fsConstants } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { isWindows } from './platform.mjs';

const MAX_COPY_BYTES = 5 * 1024 * 1024;
const ALLOWED_ACTIONS = new Set([
  'open',
  'openInVscode',
  'openInNotepad',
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
    // Reject http:, https:, mailto:, etc.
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

let cachedVsCode;
export function findVsCodeExe() {
  if (cachedVsCode !== undefined) return cachedVsCode;
  if (isWindows) {
    const where = spawnSync('where.exe', ['code'], { encoding: 'utf8', timeout: 3000, windowsHide: true });
    if (where.status === 0) {
      for (const hit of (where.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
        const exe = resolve(dirname(hit), '..', 'Code.exe');
        if (fileExists(exe)) {
          cachedVsCode = exe;
          return cachedVsCode;
        }
      }
    }
    const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const candidates = [
      join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      join(programFiles, 'Microsoft VS Code', 'Code.exe')
    ];
    cachedVsCode = candidates.find(fileExists) || null;
    return cachedVsCode;
  }

  const macCandidates = [
    '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
    join(homedir(), 'Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code')
  ];
  cachedVsCode = macCandidates.find(fileExists) || null;
  return cachedVsCode;
}

function copyTextToClipboard(text) {
  if (isWindows) {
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

function openSaveAsDialogWindows(sourcePath) {
  const ext = extname(sourcePath);
  const filter = ext ? `${ext.slice(1).toUpperCase()} (*${ext})|*${ext}|All files (*.*)|*.*` : 'All files (*.*)|*.*';
  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
    '$dlg = New-Object System.Windows.Forms.SaveFileDialog',
    '$dlg.InitialDirectory = $env:AGY_SRC_DIR',
    '$dlg.FileName = $env:AGY_SRC_NAME',
    '$dlg.Filter = $env:AGY_SRC_FILTER',
    'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.FileName) {',
    '  Copy-Item -LiteralPath $env:AGY_SRC_PATH -Destination $dlg.FileName -Force',
    '}',
    '$owner.Dispose()'
  ].join('; ');
  const child = spawn('powershell.exe', ['-STA', '-NoProfile', '-NonInteractive', '-Command', psScript], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      AGY_SRC_PATH: sourcePath,
      AGY_SRC_DIR: dirname(sourcePath),
      AGY_SRC_NAME: basename(sourcePath),
      AGY_SRC_FILTER: filter
    }
  });
  child.unref();
}

export async function executeFileAction(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const { action, href, path: rawPath } = payload;
  if (!ALLOWED_ACTIONS.has(action)) return false;

  const target = parseFileTarget(href || rawPath);
  if (!target) return false;
  const filePath = target.path;

  if (action === 'copyPath') {
    copyTextToClipboard(filePath);
    return true;
  }

  let info;
  try {
    info = await stat(filePath);
  } catch {
    return false;
  }

  if (action === 'copyContent') {
    if (!info.isFile() || info.size > MAX_COPY_BYTES) return false;
    const text = await readFile(filePath, 'utf8');
    copyTextToClipboard(text);
    return true;
  }

  if (action === 'open') {
    if (isWindows) {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:AGY_FILE'],
        { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, AGY_FILE: filePath } }
      );
      child.unref();
    } else {
      spawn('/usr/bin/open', [filePath], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  }

  if (action === 'openInVscode') {
    const codeExe = findVsCodeExe();
    if (!codeExe) return false;
    const args = target.line ? ['--goto', `${filePath}:${target.line}`] : [filePath];
    spawn(codeExe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    return true;
  }

  if (action === 'openInNotepad') {
    if (!isWindows) return false;
    spawn('notepad.exe', [filePath], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    return true;
  }

  if (action === 'openWith') {
    if (isWindows) {
      spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', filePath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      }).unref();
    } else {
      spawn('/usr/bin/open', ['-R', filePath], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  }

  if (action === 'saveAs') {
    if (!info.isFile()) return false;
    if (isWindows) {
      openSaveAsDialogWindows(filePath);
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
      if (info.isDirectory()) {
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
