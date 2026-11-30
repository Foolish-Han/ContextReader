import {execFileSync} from 'node:child_process';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {rm} from 'node:fs/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const instanceId = process.env.CR_SITE_INSTANCE_ID || 'i-2ze4yxxmguuf72v77hs0';
const region = process.env.CR_SITE_REGION || 'cn-beijing';
const remoteDir = process.env.CR_SITE_REMOTE_DIR || '/srv/www/foolish-han.cn/products/contextreader';
const publicBaseUrl = process.env.CR_SITE_URL || 'https://foolish-han.cn/products/contextreader';

if (!/^\/srv\/www\/[\w./-]+$/.test(remoteDir)) {
  throw new Error('Refusing unexpected remote site directory: ' + remoteDir);
}

execFileSync(process.execPath, [join(root, 'scripts', 'build-site.mjs')], {cwd: root, stdio: 'inherit'});

const localTar = join(root, 'dist-site', '.deploy-bundle.tar.gz');
const remoteTar = `/tmp/contextreader-site-${Date.now()}.tar.gz`;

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
    'upload', localTar, remoteTar,
    '--instance-id', instanceId,
    '-r', region,
  ], {stdio: 'inherit'});

  const deployCmd = [
    'set -eu',
    `STAGE=$(mktemp -d /tmp/contextreader-stage.XXXXXX)`,
    `tar -xzf "${remoteTar}" -C "$STAGE"`,
    `rm -f "${remoteTar}"`,
    `find "$STAGE" -name '._*' -delete`,
    `mkdir -p "${remoteDir}"`,
    // Preserve any Google Search Console HTML verification files placed inside the target directory
    `find "${remoteDir}" -maxdepth 1 -type f -name 'google*.html' -exec cp -p {} "$STAGE/" \\;`,
    `chown -R root:root "$STAGE"`,
    `chmod -R a+rX "$STAGE"`,
    `BACKUP="${remoteDir}.prev"`,
    `rm -rf "$BACKUP"`,
    `mv "${remoteDir}" "$BACKUP"`,
    `mv "$STAGE" "${remoteDir}"`,
    `rm -rf "$BACKUP"`,
    `ls -la "${remoteDir}"`,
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
