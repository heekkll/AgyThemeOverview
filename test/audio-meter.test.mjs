import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createAudioMeter} from '../audio-meter.mjs';
import {runFile} from '../deployment.mjs';
import {findCscExe, isWindows} from '../platform.mjs';

test('each input frequency animates its band and silence restores zero', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'agy-spectrum-'));
  t.after(() => rm(temp, {recursive: true, force: true}));
  if (isWindows) {
    const csc = findCscExe();
    assert.ok(csc, 'csc.exe should be available on Windows');
    const bin = join(temp, 'check.exe');
    await runFile(csc, ['/nologo', '/optimize+', '/unsafe', `/out:${bin}`,
      fileURLToPath(new URL('../audio-meter.cs', import.meta.url))], {windowsHide: true});
    await runFile(bin, ['--test-spectrum'], {windowsHide: true});
    return;
  }
  const bin = join(temp, 'check');
  await runFile('/usr/bin/xcrun', ['clang', '-fobjc-arc', '-O2', '-mmacosx-version-min=14.2',
    '-framework', 'Foundation', '-framework', 'CoreAudio', '-framework', 'Accelerate',
    fileURLToPath(new URL('audio-spectrum.m', import.meta.url)), '-o', bin]);
  await runFile(bin, []);
});

test('the meter runs only when enabled and needed, ignoring cancelled starts', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'agy-meter-'));
  t.after(async () => {
    await delay(100);
    await rm(temp, {recursive: true, force: true, maxRetries: 10, retryDelay: 50});
  });
  let bin;
  if (isWindows) {
    const csc = findCscExe();
    assert.ok(csc, 'csc.exe should be available on Windows');
    const src = join(temp, 'fake-meter.cs');
    bin = join(temp, 'fake-meter.exe');
    await writeFile(src, [
      'using System;',
      'using System.Threading;',
      'class Fake {',
      '  static void Main() {',
      '    Console.WriteLine("10 20 30 40 50 60 70 80");',
      '    Console.Out.Flush();',
      '    Thread.Sleep(20000);',
      '  }',
      '}'
    ].join('\r\n'));
    await runFile(csc, ['/nologo', `/out:${bin}`, src], {windowsHide: true});
  } else {
    bin = join(temp, 'fake-meter');
    await writeFile(bin, '#!/bin/sh\necho "10 20 30 40 50 60 70 80"\nexec /bin/sleep 20\n', {mode: 0o700});
  }
  let starts = 0, resolve;
  const frames = [];
  const meter = createAudioMeter(frame => frames.push(frame), () => {
    starts++;
    return new Promise(done => { resolve = done; });
  });
  t.after(() => meter.sync(false, false));
  meter.sync(false, true);
  meter.sync(true, false);
  assert.equal(starts, 0);
  meter.sync(true, true);
  meter.sync(false, true);
  resolve(bin);
  await delay(20);
  assert.deepEqual(frames, [null]);
  meter.sync(true, true);
  meter.sync(true, true);
  assert.equal(starts, 2);
  resolve(bin);
  for (let i = 0; i < 100 && meter.status !== 'ready'; i++) await delay(10);
  assert.deepEqual(frames.at(-1), [10,20,30,40,50,60,70,80]);
  meter.sync(true, false);
  assert.equal(meter.status, 'idle');
  assert.equal(frames.at(-1), null);
});
