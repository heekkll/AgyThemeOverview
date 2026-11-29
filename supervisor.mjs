#!/usr/bin/env node
// Windows KeepAlive supervisor for agy-theme-pure. Runs outside app/ so app/ can be replaced during updates.
import { closeSync, openSync, statSync } from 'node:fs';
import { readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const installRoot = basename(here) === 'app'
  ? dirname(here)
  : (here || join(homedir(), '.gemini', 'antigravity', 'agy-theme-pure'));
const appDir = join(installRoot, 'app');
const themeEntry = join(appDir, 'theme.mjs');
const supervisorPidFile = join(installRoot, 'supervisor.pid');
const stopSignalFile = join(installRoot, 'stop.signal');
const logFile = join(installRoot, 'agy-theme-pure.log');
const MAX_LOG_BYTES = 2 * 1024 * 1024;

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch (error) {
    alive = error.code === 'EPERM';
  }
  if (!alive || process.platform !== 'win32') return alive;
  const check = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    timeout: 4000,
    windowsHide: true
  });
  if (check.status !== 0) return alive;
  return /^"node\.exe","\d+"/im.test(check.stdout || '');
}

async function acquireLock() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(supervisorPidFile, String(process.pid), { flag: 'wx' });
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const existing = Number((await readFile(supervisorPidFile, 'utf8').catch(() => '')).trim());
      if (existing && existing !== process.pid && isProcessAlive(existing)) {
        throw Error(`已有另一个 supervisor 实例正在运行（PID ${existing}）`);
      }
      await unlink(supervisorPidFile).catch(() => {});
    }
  }
  throw Error('无法获取 supervisor 运行锁');
}

async function releaseLock() {
  try {
    const current = Number((await readFile(supervisorPidFile, 'utf8')).trim());
    if (current === process.pid) await unlink(supervisorPidFile);
  } catch { /* ignore */ }
}

async function rotateLogIfNeeded() {
  try {
    const info = statSync(logFile);
    if (info.size > MAX_LOG_BYTES) {
      await rename(logFile, logFile + '.1').catch(() => {});
    }
  } catch { /* ignore */ }
}

let stopping = false;
let child = null;

function requestStop() {
  if (stopping) return;
  stopping = true;
  if (child && child.exitCode === null && child.signalCode === null) {
    try {
      if (child.connected) child.send({ type: 'stop' });
      else child.kill();
    } catch {
      try { child.kill(); } catch { /* ignore */ }
    }
  }
}

process.on('SIGINT', requestStop);
process.on('SIGTERM', requestStop);

await acquireLock();
await rm(stopSignalFile, { force: true }).catch(() => {});

const pollTimer = setInterval(async () => {
  if (stopping) return;
  try {
    statSync(stopSignalFile);
    requestStop();
  } catch { /* not present */ }
}, 300);
pollTimer.unref();

let crashStreak = 0;
try {
  while (!stopping) {
    await rotateLogIfNeeded();
    const logFd = openSync(logFile, 'a');
    const startedAt = Date.now();
    let exitPromise;
    try {
      child = spawn(process.execPath, [themeEntry, '--managed', '--no-launch', '--no-watch'], {
        cwd: appDir,
        stdio: ['ignore', logFd, logFd, 'ipc'],
        windowsHide: true
      });
      exitPromise = new Promise(resolve => {
        child.once('exit', (code, signal) => resolve({ code, signal }));
        child.once('error', error => resolve({ error }));
      });
    } finally {
      closeSync(logFd);
    }

    if (stopping) {
      requestStop();
      await Promise.race([exitPromise, delay(2500)]);
      if (child && child.exitCode === null && child.signalCode === null) {
        try { child.kill(); } catch { /* ignore */ }
        await Promise.race([exitPromise, delay(1000)]);
      }
      break;
    }

    const result = await exitPromise;
    child = null;
    if (stopping) break;

    const runtime = Date.now() - startedAt;
    if (runtime < 10_000 && result.code !== 0) {
      crashStreak++;
    } else {
      crashStreak = 0;
    }
    const backoff = crashStreak > 0
      ? Math.min(30_000, 1500 * (2 ** Math.min(crashStreak - 1, 4)))
      : 1500;
    await delay(backoff);
  }
} finally {
  clearInterval(pollTimer);
  await rm(stopSignalFile, { force: true }).catch(() => {});
  await releaseLock();
}
