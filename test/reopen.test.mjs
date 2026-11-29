import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReopenGuard, reopenColdStart, selectWindowsMainProcess } from '../reopen.mjs';
import { renderLaunchAgentPlist } from '../install.mjs';

const host = { key: '123/start1', pid: '123', startedAt: 1000, app: '/Applications/Antigravity.app', debug: false };

test('cold start reopens only after the same app exits normally', async () => {
  for (const [states, expected] of [
    [[null], []],
    [[{ ...host, startedAt: -20_000 }], []],
    [[{ ...host, key: 'different' }], []],
    [[{ ...host, debug: true }], []],
    [[host, host, null], ['quit', 'open']],
    [[host, { ...host, key: 'replacement' }], ['quit']],
    [[host], ['quit']] // The native quit dialog was cancelled.
  ]) {
    const calls = [];
    let time = host.startedAt;
    const opened = await reopenColdStart(host, {
      current: async () => states.length ? states.shift() : host,
      quit: async () => { calls.push('quit'); return true; },
      open: async path => { assert.equal(path, host.app); calls.push('open'); },
      wait: async () => { time += 500; }, now: () => time, signal: new AbortController().signal
    });
    assert.deepEqual(calls, expected);
    assert.equal(opened, expected.includes('open'));
  }
});

test('stopping the service during native quit cancels reopening', async () => {
  const controller = new AbortController();
  assert.equal(await reopenColdStart(host, {
    current: async () => host, quit: async () => true, wait: async () => controller.abort(),
    open: assert.fail, now: () => host.startedAt, signal: controller.signal
  }), false);
});

test('managed launches reopen once and suppress a replacement loop across service restarts', async t => {
  assert.match(renderLaunchAgentPlist(), /<string>--managed<\/string>/);
  const directory = await mkdtemp(join(tmpdir(), 'agy-reopen-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let active = null, time = 30_000, reopened = 0;
  const make = () => createReopenGuard(directory, {
    now: () => time, current: async () => active, reopen: async () => true,
    onReopened: () => reopened++
  });
  let guard = make();
  async function poll(next) {
    active = next;
    time += 2000;
    await guard.check();
  }
  await poll(null);
  await poll(host); // Already open when the user installs the plugin.
  await poll({ ...host, startedAt: time, debug: true });
  assert.equal(reopened, 0);
  const fresh = { ...host, startedAt: time };
  await poll(fresh);
  await poll(fresh);
  assert.equal(reopened, 1);
  guard.stop();
  guard = make();
  await poll(fresh);
  const replacement = { ...host, key: '456/start2', startedAt: time };
  await poll(replacement);
  assert.equal(reopened, 1);
  await guard.connected(); // A successful connection allows another intentional cold launch immediately.
  await poll({ ...host, key: '789/start3', startedAt: time });
  assert.equal(reopened, 2);
  guard.stop();
});

test('an existing installation honors the old stamp when upgraded in place', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'agy-upgraded-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'reopen-prompt.json'), JSON.stringify(host.key));
  const guard = createReopenGuard(directory, {
    now: () => host.startedAt, current: async () => host, reopen: assert.fail
  });
  await guard.check();
  guard.stop();
});

test('selectWindowsMainProcess skips renderer, gpu, and sidecar processes', () => {
  const exe = 'C:\\Users\\Demo\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe';
  const rows = [
    { ProcessId: 100, StartedMs: 1000, ExecutablePath: exe, CommandLine: `"${exe}" --type=gpu-process` },
    { ProcessId: 101, StartedMs: 1001, ExecutablePath: exe, CommandLine: `"${exe}" --type=renderer` },
    { ProcessId: 102, StartedMs: 1002, ExecutablePath: exe, CommandLine: `"${exe}" --import=file:///C:/sidecar_sdk/register_loader.js main.mjs` },
    { ProcessId: 103, StartedMs: 1003, ExecutablePath: exe, CommandLine: `"${exe}" --updated` }
  ];
  assert.deepEqual(selectWindowsMainProcess(rows), {
    pid: '103',
    startedAt: 1003,
    key: '103/1003',
    app: exe,
    debug: false
  });
  assert.equal(selectWindowsMainProcess([
    { ProcessId: 104, StartedMs: 1004, ExecutablePath: exe, CommandLine: `"${exe}" --remote-debugging-port=0` }
  ]).debug, true);
  assert.equal(selectWindowsMainProcess(rows.slice(0, 3)), null);
});
