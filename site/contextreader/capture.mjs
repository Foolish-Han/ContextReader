// Development only. Render the built extension in a disposable profile, never a signed-in browser.
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const dist = resolve('dist');
await mkdir('test-results', {recursive: true});
const out = await mkdtemp(resolve('test-results', 'public-preview-'));
const article = 'https://fieldnotes.example/claims';
const japanese = 'https://fieldnotes.example/study';
const video = 'https://www.youtube.com/watch?v=reader-demo';
const sentence = 'With only twelve observations, the authors hedge their claim about the effect.';
const study = '毎朝、コーヒーを飲みながら日本語を勉強する。';
const entries = [
  {id:'hedge', canonical:'hedge', ipaUK:'hedʒ', ipaUS:'hedʒ', partOfSpeech:'动词', baseMeanings:['防范，对冲','说话留有余地'],
    learning:{usage:'hedge a claim 指给论断加上限制，常见于论文和评议。',registerContrast:'日常对话里也可以说 play it safe。',
      examples:[{english:'We hedged our prediction with a range.',chinese:'我们用一个范围给预测留了余地。'}]}},
  {id:'roll', canonical:'roll out', kind:'phrase', baseMeanings:['逐步推出']},
  {id:'tacit', canonical:'tacitly', ipaUK:'ˈtæs.ɪt.li', ipaUS:'ˈtæs.ɪt.li', baseMeanings:['心照不宣地'],stage:'dimmed'},
  {id:'evidence', canonical:'evidence', baseMeanings:['证据'],stage:'internalized'},
  {id:'study', canonical:'勉強する', targetLanguage:'ja', readingKind:'kana', reading:'べんきょうする', romanization:'benkyō suru', baseMeanings:['学习，用功']},
  {id:'tree', canonical:'arbre', targetLanguage:'fr', readingKind:'ipa', reading:'aʁbʁ', baseMeanings:['树']},
];
function example(id, url, title, text, meaning, extra = {}) {
  const {canonical, targetLanguage = 'en'} = entries.find(e => e.id === id);
  const [before, after] = text.split(canonical);
  return {entryId:id, hash:url, source:{url,title}, targetLanguage, selected:canonical, surface:canonical,
    sentence:text, context:text, before:before.trim(), after:after.trim(), meaning, ...extra};
}
const contexts = [
  example('hedge','https://markets.example/fuel','The cost of flying','Airlines often hedge against rising fuel costs.','提前锁定油价，对冲成本上涨的风险。',{register:'journalistic'}),
  example('hedge','zotero://open-pdf/library/items/DEMO2026?page=4','Measuring uncertainty','Farms hedge against a poor harvest.','农场采取措施，降低歉收造成的损失。',{register:'formal'}),
  example('hedge',article,'Field Notes on Evidence',sentence,'作者给关于效果的结论留了余地。',{
    register:'academic', l2Gloss:'To make a statement less definite.', collocationFrame:'hedge a claim', senseRelation:'new-sense',
    coreBridge:'从防范风险到避免把话说满。', explanation:'样本很小，作者没有把观察结果说成确定的因果关系。'}),
  example('study',japanese,'朝の習慣',study,'每天早上边喝咖啡边学日语。',{l2Gloss:'知識や技術を身につける。',collocationFrame:'日本語を勉強する'}),
].map((item,i) => ({...item, createdAt:`2026-12-${15+i}T08:00:00Z`}));

const paper = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title><style>
  :root{color-scheme:light dark}body{margin:0;background:light-dark(#faf9f6,#1b1b19);color:light-dark(#262621,#e9e7df);font:23px/1.75 Georgia,serif}
  header{font:600 14px system-ui;letter-spacing:.12em;display:flex;justify-content:space-between;padding:26px 0;border-bottom:1px solid #89887f66}
  main{max-width:1112px;margin:auto}article{max-width:800px;margin:auto}h1{font-size:44px;line-height:1.22;margin:56px 0 36px}p{margin:20px 0}
  </style><main><header>FIELD NOTES <span>THE READING ROOM &nbsp; / &nbsp; 08</span></header>${body}</main>`;
const fixtures = new Map([
  [article, paper('Field Notes on Evidence',`<article lang="en"><h1>What can a small study tell us?</h1>
    <p>${sentence}</p><p>A line on a chart can suggest a pattern. It cannot tell us which of the many possible explanations will survive another winter in the field.</p>
    <p>The team tacitly agreed to wait for more evidence before they roll out the new method.</p>
    <p>Why hedge a claim at all? A cautious sentence tells the next reader exactly where to start looking.</p></article>`)],
  [japanese, paper('朝の習慣',`<article lang="ja"><h1>朝の習慣</h1><p>${study}</p>
    <p>窓の外はまだ静かだ。昨日読んだ本を開くと、駅で耳にした言葉が出てきた。今度は辞書を引かなくても、意味がわかる。</p>
    <p>一日一ページ。今日はどんな言葉に出会うだろう。</p></article>`)],
  [video, paper('Reading research',`<style>
    .lesson{display:grid;grid-template-columns:2fr 1fr;gap:28px;margin-top:40px}#movie_player{position:relative;background:#192d2d;height:570px;color:#e8f2ed}
    video{position:absolute;width:100%;height:100%}#movie_player h1{position:relative;margin:80px 36px;max-width:230px}
    .caption-window{position:absolute;bottom:40px;left:65px;background:#141414;color:white;padding:2px 12px;font:24px/1.5 system-ui}
    #secondary{font:16px/1.6 system-ui}transcript-segment-view-model{display:block;padding:14px 0;border-bottom:1px solid #8885}
    </style><div class="lesson"><section id="movie_player"><video muted playsinline></video><h1>How to read a paper</h1>
    <div class="ytp-caption-window-container"><div class="caption-window"><span class="ytp-caption-segment">Why do researchers hedge a claim?</span></div></div></section>
    <div id="secondary"><strong>Transcript</strong>${['Start with the size of the sample.','Can we roll out the new method yet?','We need to separate what we see from what we infer.','Look back at the first chart.'].map((line,i)=>`<transcript-segment-view-model><div class="ytwTranscriptSegmentViewModelTimestamp" aria-hidden="true">1:${12+i*5}</div><span class="ytAttributedStringHost" role="text">${line}</span></transcript-segment-view-model>`).join('')}</div></div>
    <script>const clip=document.createElement('canvas'),ctx=clip.getContext('2d'),player=document.querySelector('video');ctx.fillStyle='#192d2d';setInterval(()=>ctx.fillRect(0,0,300,150),50);player.srcObject=clip.captureStream();player.play()</script>`)],
]);

const browser = await chromium.launchPersistentContext('', {
  channel:'chromium', headless:true, ignoreDefaultArgs:['--disable-extensions'], locale:'zh-CN',
  viewport:{width:1280,height:800}, deviceScaleFactor:2, reducedMotion:'reduce',
  // Out-of-process extension frames also need the browser's physical scale.
  args:['--force-device-scale-factor=2',`--load-extension=${dist}`,`--disable-extensions-except=${dist}`],
});
try {
  await browser.route(/^https?:/, route => {
    const body = fixtures.get(route.request().url());
    return body ? route.fulfill({contentType:'text/html; charset=utf-8',body}) : route.abort();
  });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const {protocol, host} = new URL(worker.url());
  const origin = `${protocol}//${host}`;
  // Use the extension's real PKCE, catalog and receipt paths with synthetic services.
  await worker.evaluate(() => {
    chrome.identity.launchWebAuthFlow = async ({url}) => new URL(url).searchParams.get('callback_url')+'?code=example';
    globalThis.fetch = async url => {
      if (String(url) === 'https://openrouter.ai/api/v1/auth/keys') return Response.json({key:'sk-or-'+'example'});
      if (String(url) === 'https://openrouter.ai/api/v1/models') return Response.json({data:[{id:'openrouter/auto'}]});
      if (String(url) === 'http://localhost:11434/v1/models') return Response.json({data:[{id:'qwen2.5:14b'},{id:'qwen2.5:7b'}]});
      throw new Error('Unexpected service in preview');
    };
  });
  const options = await browser.newPage();
  await options.goto(`${origin}/options.html`);
  const rpc = (type,payload) => options.evaluate(async message => {
    const result = await chrome.runtime.sendMessage(message);
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, {type,payload});
  async function shot(page,name,scale='device') {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path:join(out,name+'.png'),animations:'disabled',scale});
    console.log(name);
  }
  await rpc('CR_SAVE_LANGUAGES',{targetLanguage:'auto',nativeLanguage:'zh-CN',uiLocale:'zh-CN'});
  await rpc('CR_IMPORT',{version:2,entries,contexts,snippets:[]});
  await options.setViewportSize({width:1440,height:960});
  await options.locator('[name=mode][value=api]').check();
  await options.locator('[data-preset=ollama]').click();
  await options.locator('[name=model]').fill('qwen2.5:7b');
  await options.locator('[name=learnModel]').fill('qwen2.5:14b');
  await options.locator('#check').click();
  await options.locator('#health[data-state=connected]').waitFor();
  await shot(options,'settings-providers-light');
  await options.locator('[name=mode][value=router]').check();
  await options.locator('#router-start').waitFor();
  await shot(options,'settings-openrouter-light');

  const page = await browser.newPage();
  async function settle(frame) {
    await frame.evaluate(() => document.fonts.ready);
    // The card measures itself, then the parent positions its closed shadow host.
    await page.locator('#context-reader-host').evaluate(async host => {
      let last, stable = 0;
      while (stable < 6) {
        await new Promise(requestAnimationFrame);
        const box = host.getBoundingClientRect();
        const position = [box.x,box.y,box.width,box.height].join(',');
        stable = last === position ? stable+1 : 0;
        last = position;
      }
    });
  }
  async function read(url,word,scope='article') {
    await page.bringToFront();
    await page.mouse.move(1,1);
    await page.goto(url);
    const point = await page.waitForFunction(({word,scope}) => {
      for (const marks of CSS.highlights.values()) for (const range of marks) {
        if (range.toString() !== word || !range.startContainer.parentElement.closest(scope)) continue;
        const rect = range.getBoundingClientRect();
        return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
      }
    }, {word,scope});
    const {x,y} = await point.jsonValue();
    const opening = page.waitForEvent('framenavigated', frame => frame.url().startsWith(`${origin}/card.html`));
    await page.mouse.move(x,y);
    const frame = await opening;
    await frame.locator('.term-title').waitFor();
    await settle(frame);
    return frame;
  }
  for (const colorScheme of ['dark','light']) {
    await page.emulateMedia({colorScheme});
    await rpc('CR_SET_APPEARANCE',{appearance:colorScheme});
    const card = await read(article,'hedge');
    await card.locator('.current-context').waitFor();
    await shot(page,'hero-reading-'+colorScheme);
    const suffix = colorScheme === 'dark' ? '-dark' : '';
    await rpc('CR_SET_READING_PREFERENCES',{readingScaffold:'l2-first'});
    const echo = await read(article,'hedge');
    await echo.locator('.memory-echo').waitFor();
    await echo.locator('#reveal').waitFor();
    await shot(page,'reencounter-memory-echo'+suffix);
    await rpc('CR_SET_READING_PREFERENCES',{readingScaffold:'l1-first'});
    await read(video,'hedge','.ytp-caption-segment');
    await page.waitForFunction(() => document.querySelector('video').paused);
    await shot(page,'youtube-captions-hover'+suffix);
  }
  await page.mouse.move(1,1);
  await page.goto(article);
  await page.waitForFunction(() => CSS.highlights.get('context-reader-known')?.size);
  await shot(page,'fading-stages-comparison');
  const tab = await worker.evaluate(async url => (await chrome.tabs.query({url}))[0].id,article);
  const popup = await browser.newPage();
  await popup.setViewportSize({width:380,height:720});
  await worker.evaluate(tab => chrome.tabs.update(tab,{active:true}),tab);
  await popup.goto(`${origin}/popup.html`);
  await popup.locator('[data-jump]').first().waitFor();
  await popup.locator('.mark-legend summary').click();
  await popup.locator('body').screenshot({path:join(out,'toolbar-popup-light.png')});
  await popup.close();
  const ja = await read(japanese,'勉強する');
  await ja.locator('.ipa-single').waitFor();
  await shot(page,'multilingual-ja-fr-card');

  const library = await browser.newPage();
  await library.setViewportSize({width:1440,height:900});
  await library.goto(`${origin}/library.html`);
  await library.locator('[data-entry]').filter({hasText:'hedge'}).click();
  await library.locator('[data-tab=history]').click();
  await library.locator('.sense-branch').first().waitFor();
  await shot(library,'library-reencounter-light');
  await rpc('CR_SET_APPEARANCE',{appearance:'dark'});
  await library.locator('html.dark').waitFor();
  await shot(library,'library-reencounter-dark');
  const opening = browser.waitForEvent('page');
  await options.locator('#router-start').click();
  const receipt = await opening;
  await receipt.setViewportSize({width:960,height:640});
  await receipt.locator('#receipt[data-state=success]').waitFor();
  await shot(receipt,'oauth-result-complete-dark');

  const cover = join(out,'cover.html');
  await writeFile(cover,`<!doctype html><html lang="en"><meta charset="utf-8">
    <link rel="stylesheet" href="../../dist/ui.css"><link rel="stylesheet" href="../../site/contextreader/style.css">
    <style>body{padding:90px 100px}h1{margin:65px 0 28px}header{display:flex;align-items:center;gap:18px}</style>
    <header><img src="../../dist/icons/icon-128.png" width="60" alt=""><h2>Context Reader</h2></header>
    <h1>Read in context.<br>Let the marks fade.</h1>
    <blockquote>Before they <mark class="phrase">roll out</mark> a new fare, airlines often <mark>hedge</mark> against rising fuel costs.</blockquote>
    <p class="kicker">Chrome &amp; Zotero 8–10 &nbsp; / &nbsp; 11 study languages</p></html>`);
  await page.setViewportSize({width:1200,height:630});
  await page.goto(pathToFileURL(cover).href);
  await shot(page,'og-contextreader','css');
  console.log(out);
} finally {
  await browser.close();
}
