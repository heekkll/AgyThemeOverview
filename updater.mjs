import {pluginError} from './i18n.mjs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {readFile, writeFile} from 'node:fs/promises';
import {runFile, stageAndReplace, withInstallLock} from './deployment.mjs';

const repo = 'heekkll/AgyThemeOverview';
const maxBytes = 16 * 1024 * 1024;
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function newer(version, current) {
  if (!stableVersion.test(version) || !stableVersion.test(current)) throw pluginError('update.error.invalidVersion');
  const before = current.split('.').map(BigInt);
  for (const [i, part] of version.split('.').entries()) {
    const after = BigInt(part);
    if (after !== before[i]) return after > before[i];
  }
  return false;
}

// One schedule per loader, shared by every workbench window.
export function automaticUpdateChecks(check) {
  let timer;
  return function enable(enabled) {
    if (enabled === Boolean(timer)) return;
    if (enabled) {
      timer = setInterval(check, 60 * 60 * 1000);
      check();
    } else {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export async function checkRelease(current, request = fetch) {
  const response = await request('https://api.github.com/repos/' + repo + '/releases/latest', {
    headers: {Accept: 'application/vnd.github+json'}, signal: AbortSignal.timeout(15000)
  });
  if (response.status === 404) return {status: 'unpublished'};
  if (!response.ok) throw Error('GitHub HTTP ' + response.status);
  const release = await response.json();
  const tag = release.tag_name ?? '';
  const version = tag.replace(/^v/, '');
  if (release.draft || release.prerelease) throw pluginError('update.error.notStable');
  if (!newer(version, current)) return {status: 'current'};
  const name = 'agy-theme-pure-' + version + '.tgz';
  const asset = release.assets?.find(item => item.name === name);
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw pluginError('update.error.missingAsset');
  if (!Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxBytes) throw pluginError('update.error.invalidSize');
  const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name;
  return {status: 'available', version, notes: String(release.body || '').slice(0, 3000), url, digest: asset.digest, size: asset.size};
}

export async function applyRelease(root, release, request = fetch) {
  await withInstallLock(async () => {
    const current = JSON.parse(await readFile(join(root, 'app', 'package.json'), 'utf8'));
    if (!newer(release.version, current.version)) throw pluginError('update.error.versionChanged');
    await stageAndReplace(root, release.version, async (next, stage) => {
      const response = await request(release.url, {signal: AbortSignal.timeout(60000)});
      if (!response.ok) throw Error('GitHub HTTP ' + response.status);
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > release.size) throw pluginError('update.error.tooLarge');
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      if (bytes !== release.size || 'sha256:' + createHash('sha256').update(buffer).digest('hex') !== release.digest)
        throw pluginError('update.error.checksum');
      const archive = join(stage, 'release.tgz');
      await writeFile(archive, buffer);
      // npm pack puts regular files under package/. Reject links and special entries.
      const tarBin = process.platform === 'win32' ? 'tar' : '/usr/bin/tar';
      const tar = (...args) => runFile(tarBin, args, {timeout: 15000, windowsHide: true});
      const {stdout: names} = await tar('-tzf', archive);
      const {stdout: types} = await tar('-tvzf', archive);
      if (!names.trimEnd().split(/\r?\n/).every(name => /^package\/(?:[\w.@-]+\/)*[\w.@-]+\/?$/.test(name) &&
          !name.split('/').some(part => part === '.' || part === '..')) ||
          !types.trimEnd().split(/\r?\n/).every(line => /^[-d]/.test(line))) throw pluginError('update.error.invalidArchive');
      await tar('-xzf', archive, '-C', next, '--strip-components', '1', '--no-same-owner', '--no-same-permissions');
    });
  }, root);
}
