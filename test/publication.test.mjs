import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePublishedPaths,assertNoSecrets} from '../scripts/publication.mjs';
test('publication rejects runtime data, private docs, generated files and traversal',()=>{for(const path of ['.local/profile/Cookies','node_modules/pkg/index.js','test-results/profile/History','release/old.zip','dist/manifest.json','dist-zotero/context-reader-zotero-0.9.0.xpi','dist-site/index.html','auth/siwc-runtime.mjs','vendor/siwc-local/dist/oauth.js','docs/user-evidence.md','docs/assets/v0.6/settings.png','.env.production','credentials.json','keys/private.pem','../outside.txt','C:/Users/example/secret'])assert.throws(()=>validatePublishedPaths([path]),undefined,path);});
test('publication accepts public source, stable application identifiers and curated docs',()=>{
 const files=['src/background/main.mjs','src/zotero/plugin.mjs','zotero/bootstrap.js','extension/public-key.json','extension/google-oauth.json','extension/google-oauth-store.json','site/contextreader/index.html','docs/development.md','docs/philosophy.md','docs/assets/v0.7/library-light.png','.env.example'];
 assert.deepEqual(validatePublishedPaths(files),files);
});
test('publication keeps historical screenshots and admits only curated preview images',()=>{
 const screenshots=[
  'docs/assets/v0.7/queue/reading-pending.png','docs/assets/v0.8/library-light.png','docs/assets/v0.9/zotero-hover-card.png',
  'docs/assets/v0.9/preview/hero-reading-dark.png','docs/assets/v0.9/preview/og-contextreader.png',
  'docs/assets/v0.9/preview/reencounter-memory-echo-dark.png','docs/assets/v0.9/preview/youtube-captions-hover-dark.png',
 ];
 assert.deepEqual(validatePublishedPaths(screenshots),screenshots);
 for(const path of [
  'docs/reading-notes.md','docs/assets/v0.80/library-light.png','docs/assets/v0.90/zotero-hover-card.png',
  'docs/assets/private/library-light.png','docs/assets/v0.9/preview/private.png','docs/assets/v0.9/preview/hero-reading-dark.png.json',
  'docs/assets/v0.9/preview/profile/hero-reading-dark.png','docs/assets/v0.9/preview-old/hero-reading-dark.png',
  'docs/assets/v0.90/preview/hero-reading-dark.png','docs/assets/v0.9/export.json',
 ])assert.throws(()=>validatePublishedPaths([path]),/outside the public allowlist/);
});
test('secret scan rejects credentials without echoing their value and permits public OAuth identifiers',()=>{const secret='ghp_'+'A'.repeat(40);assert.throws(()=>assertNoSecrets('file.txt',secret),error=>error.message.includes('file.txt')&&!error.message.includes(secret));assert.doesNotThrow(()=>assertNoSecrets('extension/google-oauth.json','123456789-public.apps.googleusercontent.com'));assert.throws(()=>assertNoSecrets('secret.txt','-----BEGIN '+'PRIVATE KEY-----'));});
