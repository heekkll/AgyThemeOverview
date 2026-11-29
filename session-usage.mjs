// Antigravity stores one protobuf GeneratorMetadata message per model generation.
import {spawn} from 'node:child_process';
import {stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';

const conversations = join(homedir(), '.gemini', 'antigravity', 'conversations');
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function readVarint(bytes, pos) {
  let value = 0;
  for (let shift = 0; shift < 70 && pos < bytes.length; shift += 7) {
    const b = bytes[pos++];
    value += (b & 127) * 2 ** shift;
    if (b < 128) return {value, end: pos};
  }
  throw Error('Invalid varint');
}

// Visit protobuf fields without decoding strings or retaining conversation content.
function fields(bytes, visit) {
  let pos = 0;
  function varint() {
    const {value, end} = readVarint(bytes, pos);
    pos = end;
    return value;
  }
  while (pos < bytes.length) {
    const tag = varint();
    const id = Math.floor(tag / 8);
    if (!id) throw Error('Invalid field');
    switch (tag % 8) {
      case 0: visit(id, varint()); break;
      case 1: pos += 8; break;
      case 2: {
        const size = varint();
        if (size > bytes.length - pos) throw Error('Truncated field');
        visit(id, bytes.subarray(pos, pos + size));
        pos += size;
        break;
      }
      case 5: pos += 4; break;
      default: throw Error('Unsupported wire type');
    }
    if (pos > bytes.length) throw Error('Truncated field');
  }
}

function includesStep(indices, step) {
  if (!Buffer.isBuffer(indices)) return indices === step;
  for (let pos = 0; pos < indices.length;) {
    const {value, end} = readVarint(indices, pos);
    if (value === step) return true;
    pos = end;
  }
  return false;
}

function durationSeconds(bytes) {
  let seconds = 0, nanos = 0;
  fields(bytes, (id, value) => {
    if (id === 1) seconds = value;
    if (id === 2) nanos = value;
  });
  return Number.isSafeInteger(seconds) && seconds >= 0 && Number.isInteger(nanos) && nanos >= 0 && nanos < 1e9
    ? seconds + nanos / 1e9 : null;
}

export function generationUsage(bytes, answerStep = null) {
  let input = 0, write = 0, read = 0;
  let chat, matched = false, output = 0, stream = null, ttft = null;
  fields(bytes, (id, value) => {
    if (id === 1 && Buffer.isBuffer(value)) chat = value;
    if (id === 2 && answerStep != null && includesStep(value, answerStep)) matched = true;
  });
  if (chat) {
    fields(chat, (field, value) => {
      if (!Buffer.isBuffer(value)) return;
      if (matched && field === 11) ttft = durationSeconds(value);
      if (matched && field === 12) stream = durationSeconds(value);
      if (field !== 4) return;
      fields(value, (key, count) => {
        if (![2, 3, 4, 5].includes(key)) return;
        if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid token count');
        if (key === 2) input = count;
        if (key === 3) output = count;
        if (key === 4) write = count;
        if (key === 5) read = count;
      });
    });
  }
  const result = {read, total: input + write + read};
  if (matched && (output > 0 || result.total > 0)) {
    const streamTps = stream >= 0.12 ? output / stream : 0;
    const totalSeconds = (ttft ?? 0) + (stream ?? 0);
    const tps = streamTps > 0 && streamTps <= 3000 ? streamTps : output > 0 && totalSeconds > 0 ? output / totalSeconds : null;
    result.answer = {step: answerStep, tps, ttft, read, total: result.total};
  }
  return result;
}

let sqliteModulePromise;
function loadNodeSqlite() {
  sqliteModulePromise ??= import('node:sqlite').catch(() => null);
  return sqliteModulePromise;
}

function readTotalsNodeSqlite(DatabaseSync, dbPath, answerStep) {
  const db = new DatabaseSync(dbPath, {readOnly: true});
  let read = 0, total = 0;
  let answer;
  try {
    const stmt = db.prepare('SELECT data FROM gen_metadata ORDER BY idx');
    for (const row of stmt.iterate()) {
      const data = row?.data;
      if (!data) continue;
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      const usage = generationUsage(bytes, answerStep);
      if (usage.answer) answer = usage.answer;
      read += usage.read;
      total += usage.total;
    }
    if (answer) return {read, total, answer};
    return total > 0 && Number.isSafeInteger(total) ? {read, total} : null;
  } finally {
    db.close();
  }
}

async function readTotalsCli(path, answerStep) {
  // Fallback when node:sqlite is unavailable (e.g. Node 20 without --experimental-sqlite).
  const bin = process.platform === 'win32' ? 'sqlite3' : '/usr/bin/sqlite3';
  const initArgs = process.platform === 'win32' ? [] : ['-init', '/dev/null'];
  const child = spawn(bin, ['-readonly', '-batch', '-noheader', ...initArgs, path,
    'SELECT hex(data) FROM gen_metadata ORDER BY idx'], {stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000, windowsHide: true});
  const done = new Promise(resolve => {
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
  });
  const lines = createInterface({input: child.stdout});
  let read = 0, total = 0;
  let answer;
  try {
    for await (const row of lines) {
      const trimmed = row.trim();
      if (!trimmed) continue;
      const usage = generationUsage(Buffer.from(trimmed, 'hex'), answerStep);
      if (usage.answer) answer = usage.answer;
      read += usage.read;
      total += usage.total;
    }
    if (!await done) throw Error('Session statistics unavailable');
    if (answer) return {read, total, answer};
    return total > 0 && Number.isSafeInteger(total) ? {read, total} : null;
  } finally {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

async function readTotals(path, answerStep) {
  const sqlite = await loadNodeSqlite();
  if (sqlite?.DatabaseSync) {
    return readTotalsNodeSqlite(sqlite.DatabaseSync, path, answerStep);
  }
  return readTotalsCli(path, answerStep);
}

export function createSessionUsageReader(directory = conversations) {
  const cache = new Map();
  return async (id, answerStep = null) => {
    if (typeof id !== 'string' || !uuid.test(id)) return null;
    const path = join(directory, id + '.db');
    try {
      const [db, wal] = await Promise.all([stat(path, {bigint:true}), stat(path + '-wal', {bigint:true}).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      })]);
      const key = [db.ino, db.size, db.mtimeNs, wal?.ino, wal?.size, wal?.mtimeNs, answerStep].join('/');
      const hit = cache.get(id);
      if (hit?.key === key) return await hit.result;
      const entry = {key, result: readTotals(path, answerStep).catch(async error => {
        // A checkpointed WAL database may have neither sidecar. Some sqlite3
        // builds need a read-only URI in this case to avoid creating shared memory.
        async function stillCheckpointed() {
          const current = await stat(path, {bigint:true});
          if (wal || current.ino !== db.ino || current.size !== db.size || current.mtimeNs !== db.mtimeNs) return false;
          for (const suffix of ['-wal', '-journal']) {
            try { await stat(path + suffix); return false; }
            catch (e) { if (e.code !== 'ENOENT') throw e; }
          }
          return true;
        }
        if (!await stillCheckpointed()) throw error;
        const counts = await readTotals(pathToFileURL(path).href + '?mode=ro&immutable=1', answerStep);
        if (!await stillCheckpointed()) throw error;
        return counts;
      })};
      cache.delete(id);
      cache.set(id, entry);
      if (cache.size > 8) cache.delete(cache.keys().next().value);
      try { return await entry.result; }
      catch (error) {
        if (cache.get(id) === entry) cache.delete(id);
        throw error;
      }
    } catch { return null; }
  };
}
