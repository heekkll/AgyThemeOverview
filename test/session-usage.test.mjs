import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createSessionUsageReader, generationUsage} from '../session-usage.mjs';

const id = '12345678-1234-1234-1234-123456789abc';
// GeneratorMetadata.chat -> .usage -> uncached input, output, cache write, cache read.
function metadata(input, write, read) {
  return Buffer.from([10, 10, 34, 8, 16, input, 24, 100, 32, write, 40, read]);
}

test('session cache rate weights all generations by prompt tokens, including cache writes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'agy-usage-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const sqlite = await import('node:sqlite').catch(() => null);
  const dbPath = join(dir, id + '.db');
  const sql = statement => {
    if (sqlite?.DatabaseSync) {
      const db = new sqlite.DatabaseSync(dbPath);
      try { db.exec(statement); }
      finally { db.close(); }
    } else {
      execFileSync(process.platform === 'win32' ? 'sqlite3' : '/usr/bin/sqlite3', [dbPath, statement]);
    }
  };
  const insert = (idx, input, write, read) => {
    const data = Buffer.concat([metadata(input, write, read), Buffer.from([16, idx])]);
    sql(`INSERT OR REPLACE INTO gen_metadata VALUES(${idx}, X'${data.toString('hex')}')`);
  };
  const usage = createSessionUsageReader(dir);
  assert.equal(await usage(id), null);
  sql('CREATE TABLE gen_metadata(idx INTEGER PRIMARY KEY, data BLOB)');
  assert.equal(await usage(id), null);
  insert(0, 5, 5, 90);
  insert(1, 10, 0, 0);
  assert.deepEqual(await usage(id), {read:90, total:110});
  assert.deepEqual((await usage(id, 0)).answer, {step:0, read:90, total:100, tps:null, ttft:null});
  assert.deepEqual((await usage(id, 1)).answer, {step:1, read:0, total:10, tps:null, ttft:null});
  insert(0, 5, 5, 0);
  assert.deepEqual(await usage(id), {read:0, total:20});
  assert.equal(await usage('../other'), null);
});

test('malformed metadata does not give a plausible percentage', () => {
  assert.throws(() => generationUsage(Buffer.from([10, 8, 0])));
  assert.throws(() => generationUsage(Buffer.from([128])));
  assert.deepEqual(generationUsage(Buffer.from([18, 1, 0])), {read:0, total:0});
});

test('answer timing matches the requested step and falls back to end-to-end TPS', () => {
  function timed(duration, ttft = [8, 1]) {
    const chat = [34, 2, 24, 100, 90, ttft.length, ...ttft, 98, duration.length, ...duration];
    // The generation produced steps 12 and 130 (packed varints).
    return Buffer.from([10, chat.length, ...chat, 18, 3, 12, 130, 1]);
  }
  assert.deepEqual(generationUsage(timed([8, 2]), 130).answer, {step:130, tps:50, ttft:1, read:0, total:0});
  assert.equal(generationUsage(timed([8, 2]), 13).answer, undefined);
  // A 1 ns stream is too short for a reliable streaming rate.
  assert.equal(generationUsage(timed([16, 1]), 12).answer.tps, 100 / (1 + 1e-9));
  assert.deepEqual(generationUsage(timed([], []), 12).answer, {step:12, tps:null, ttft:0, read:0, total:0});
});
