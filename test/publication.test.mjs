import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePublishedPaths,assertNoSecrets} from '../scripts/publication.mjs';
test('publication rejects runtime data, private docs, generated files and traversal',()=>{for(const path of ['.local/profile/Cookies','node_modules/pkg/index.js','test-results/profile/History','release/old.zip','dist/manifest.json','auth/siwc-runtime.mjs','vendor/siwc-local/dist/oauth.js','docs/user-evidence.md','docs/assets/v0.6/settings.png','.env.production','credentials.json','keys/private.pem','../outside.txt','C:/Users/example/secret'])assert.throws(()=>validatePublishedPaths([path]),undefined,path);});
test('publication accepts public source, stable application identifiers and curated docs',()=>{assert.deepEqual(validatePublishedPaths(['src/background/main.mjs','extension/public-key.json','extension/google-oauth.json','docs/development.md','docs/assets/v0.7/library-light.png','.env.example']),['src/background/main.mjs','extension/public-key.json','extension/google-oauth.json','docs/development.md','docs/assets/v0.7/library-light.png','.env.example']);});
test('publication admits the v0.8 screenshots without admitting other docs or asset directories',()=>{
 const screenshot='docs/assets/v0.8/library-light.png';
 assert.deepEqual(validatePublishedPaths([screenshot]),[screenshot]);
 for(const path of ['docs/reading-notes.md','docs/assets/v0.80/library-light.png','docs/assets/private/library-light.png'])assert.throws(()=>validatePublishedPaths([path]),/outside the public allowlist/);
});
test('secret scan rejects credentials without echoing their value and permits public OAuth identifiers',()=>{const secret='ghp_'+'A'.repeat(40);assert.throws(()=>assertNoSecrets('file.txt',secret),error=>error.message.includes('file.txt')&&!error.message.includes(secret));assert.doesNotThrow(()=>assertNoSecrets('extension/google-oauth.json','123456789-public.apps.googleusercontent.com'));assert.throws(()=>assertNoSecrets('secret.txt','-----BEGIN '+'PRIVATE KEY-----'));});
