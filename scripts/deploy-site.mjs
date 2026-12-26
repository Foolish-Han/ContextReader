import {execFileSync} from 'node:child_process';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {rm} from 'node:fs/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const instanceId = process.env.CR_SITE_INSTANCE_ID || 'i-2ze4yxxmguuf72v77hs0';
const region = process.env.CR_SITE_REGION || 'cn-beijing';
const remoteDir = (process.env.CR_SITE_REMOTE_DIR || '/srv/www/foolish-han.cn/products/contextreader').replace(/\/+$/u, '');
const publicBaseUrl = process.env.CR_SITE_URL || 'https://foolish-han.cn/products/contextreader';

if (!/^\/srv\/www(?:\/[\w.-]+)+$/.test(remoteDir) || remoteDir.split('/').some(part => part === '..' || part === '.')) {
  throw new Error('Refusing unexpected remote site directory: ' + remoteDir);
}

execFileSync(process.execPath, [join(root, 'scripts', 'build-site.mjs')], {cwd: root, stdio: 'inherit'});

const localTar = join(root, 'dist-site', '.deploy-bundle.tar.gz');
const operation = `${Date.now()}-${process.pid}`;
const remoteTar = `/tmp/contextreader-site-${operation}.tar.gz`;
const rollbackRoot = '/srv/www/.contextreader-rollbacks';
const rollbackDir = `${rollbackRoot}/contextreader-${operation}`;

try {
  execFileSync('tar', [
    '-czf', localTar,
    '--exclude=.context-reader-site-build',
    '--exclude=.deploy-bundle.tar.gz',
    '--exclude=._*',
    '-C', join(root, 'dist-site'),
    '.',
  ], {stdio: 'inherit', env: {...process.env, COPYFILE_DISABLE: '1'}});

  execFileSync('workbench', [
    'exec', '--instance-id', instanceId, '-r', region, '--timeout', '20',
    '--command', `test ! -e "${remoteTar}" && test ! -L "${remoteTar}"`,
  ], {stdio: 'inherit'});

  execFileSync('workbench', [
    'upload', localTar, remoteTar,
    '--instance-id', instanceId,
    '-r', region,
  ], {stdio: 'inherit'});

  const deployCmd = [
    'set -eu',
    `LIVE="${remoteDir}"`,
    `BACKUP="${rollbackDir}"`,
    'test ! -L "$LIVE"',
    `install -d -m 700 "${rollbackRoot}"`,
    'test ! -e "$BACKUP"',
    'STAGE=$(mktemp -d "$LIVE.stage.XXXXXX")',
    `tar -xzf "${remoteTar}" -C "$STAGE"`,
    `rm -f "${remoteTar}"`,
    'test -s "$STAGE/index.html"',
    'test -s "$STAGE/en.html"',
    'test -s "$STAGE/privacy.html"',
    'test -s "$STAGE/style.css"',
    'test -s "$STAGE/site.js"',
    'test -s "$STAGE/assets/og-contextreader.png"',
    // Keep existing Search Console verification pages at their current URLs.
    'for verification in "$LIVE"/google*.html; do [ ! -f "$verification" ] || cp -p -- "$verification" "$STAGE/"; done',
    'chown -R root:root "$STAGE"',
    'chmod -R a+rX "$STAGE"',
    'chmod 755 "$STAGE"',
    'if [ -d "$LIVE" ]; then mv -T "$LIVE" "$BACKUP"; fi',
    'if ! mv -T "$STAGE" "$LIVE"; then if [ -d "$BACKUP" ]; then mv -T "$BACKUP" "$LIVE"; fi; exit 1; fi',
    'if [ -d "$BACKUP" ]; then printf "Previous site: %s\\n" "$BACKUP"; fi',
  ].join('\n');

  execFileSync('workbench', [
    'exec',
    '--instance-id', instanceId,
    '-r', region,
    '--timeout', '60',
    '--command', deployCmd,
  ], {stdio: 'inherit'});
} finally {
  await rm(localTar, {force: true});
}

console.log(`Deployed Context Reader site to ${publicBaseUrl}/`);
