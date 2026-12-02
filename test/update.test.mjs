import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {installFromSource, migratePreferences, stageAndReplace, withInstallLock} from '../deployment.mjs';
import {runNpmAsync} from '../platform.mjs';
import {applyRelease, checkRelease} from '../updater.mjs';

test('release checks distinguish missing releases, rate limits and an older remote version', async () => {
  const respond = (body, status = 200) => async () => Response.json(body, {status});
  assert.equal((await checkRelease('1.0.0', respond({}, 404))).status, 'unpublished');
  await assert.rejects(checkRelease('1.0.0', respond({}, 403)), /403/);
  assert.equal((await checkRelease('1.10.0', respond({tag_name: 'v1.2.0'}))).status, 'current');
  await assert.rejects(checkRelease('1.0.0', respond({tag_name: 'v1.0.1', assets: []})), /SHA-256/);
});

test('install, verify a bundled release and upgrade in place without losing preferences', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'agy-update-test-'));
  t.after(() => rm(temp, {recursive: true, force: true}));
  const source = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
  const root = join(temp, 'plugin'), legacy = join(temp, 'legacy');
  await mkdir(legacy);
  await writeFile(join(legacy, 'language.json'), '{"locale":"en","time":3}');
  await migratePreferences(root, legacy);
  await writeFile(join(legacy, 'language.json'), '{}');
  await migratePreferences(root, legacy);
  await withInstallLock(() => installFromSource(source, root), root);
  const app = join(root, 'app'), pkgPath = join(app, 'package.json');
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
  const version = pkg.version;
  pkg.version = '0.0.0';
  await writeFile(pkgPath, JSON.stringify(pkg));
  await writeFile(join(app, 'obsolete'), 'old');

  await runNpmAsync(['pack', '--ignore-scripts', '--cache', join(temp, 'cache'), '--pack-destination', temp], {cwd: source});
  const name = 'agy-theme-pure-' + version + '.tgz';
  const bytes = await readFile(join(temp, name));
  const asset = {name, size: bytes.length, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex')};
  const release = await checkRelease('0.0.0', async () => Response.json({tag_name: 'v' + version, assets: [asset]}));
  assert.equal(release.status, 'available');
  const download = async url => {
    assert.equal(url, 'https://github.com/heekkll/AgyThemeOverview/releases/download/v' + version + '/' + name);
    return new Response(bytes);
  };
  await assert.rejects(applyRelease(root, {...release, digest: 'sha256:' + '0'.repeat(64)}, download), /SHA-256/);
  await assert.rejects(applyRelease(root, release, async () => { throw Error('interrupted'); }), /interrupted/);
  await assert.rejects(applyRelease(root, {...release, version: '100.0.0'}, download), {messageId: 'update.error.versionMismatch'});
  assert.equal(JSON.parse(await readFile(pkgPath)).version, '0.0.0');
  assert.equal(await readFile(join(app, 'obsolete'), 'utf8'), 'old');

  await applyRelease(root, release, download);
  assert.equal(JSON.parse(await readFile(pkgPath)).version, version);
  assert.deepEqual((await readdir(root)).sort(), ['app', 'preferences.json']);
  assert.equal(await readFile(join(root, 'preferences.json'), 'utf8'), '{"locale":"en","time":3}');
  await assert.rejects(readFile(join(app, 'obsolete')), {code: 'ENOENT'});
  await assert.rejects(applyRelease(root, release, download), {messageId: 'update.error.versionChanged'});
  await assert.rejects(
    stageAndReplace(root, version, async next => {
      await writeFile(join(next, 'package.json'), JSON.stringify({name: 'agy-theme-pure', version, os: ['unsupported-os']}));
    }),
    {messageId: 'update.error.unsupportedPlatform'}
  );
  const {stdout} = await import('../deployment.mjs').then(m => m.runFile(process.execPath, [join(app, 'theme.mjs'), '--help'], {cwd: temp}));
  assert.match(stdout, /no-launch/);
});
