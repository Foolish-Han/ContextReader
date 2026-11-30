import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createSiteAdapter} from '../src/content/sites.mjs';
import {norm} from '../src/shared/core.mjs';

const tweetText='The field notes made the distinction clear.';
const status='https://x.com/alice/status/1234567890';
const quotedStatus='https://x.com/bob/status/987';
const fallback=node=>node.parentElement.closest('div,p,article');
function fixture(url,body){
  const {window}=new JSDOM('<title>  Timeline on X  </title>'+body,{url});
  const {document,location}=window,site=createSiteAdapter(document,location);
  return {window,document,site,text:id=>document.querySelector('#'+id).firstChild};
}

test('X uses tweet text and the timestamp permalink instead of body links, quote wrappers or chrome',()=>{
  const {site,text}=fixture('https://x.com/home',`
    <article data-testid="tweet">
      <div data-testid="User-Name">Alice @alice <a href="/Alice/status/1234567890?s=20"><time>5h</time></a></div>
      <a href="/other/status/999/photo/1">photo</a>
      <a href="/other/status/999">non-timestamp status</a>
      <div data-testid="tweetText"><span id="word">${tweetText}</span></div>
      <div data-testid="reply" id="reply">67 replies</div><div data-testid="like">1,251</div>
    </article>`);
  const block=site.readingBlock(text('word'),fallback);
  assert.equal(block.dataset.testid,'tweetText');
  assert.equal(norm(block.textContent),tweetText);
  assert.deepEqual(site.canonicalSource(text('word')),{url:status,title:'@alice on X'});
  assert.deepEqual(site.visibleUrls(),[status]);
  assert.ok(text('reply').parentElement.closest(site.extraOutsideSelector));
});

test('X excludes the right sidebar from reading blocks, not the adjacent timeline',()=>{
  const {site,text}=fixture('https://x.com/home',`
    <main><article data-testid="tweet"><div data-testid="tweetText"><span id="timeline">A reading post.</span></div></article></main>
    <div data-testid="sidebarColumn"><p id="trends">What's happening</p><div><p id="follow">Who to follow</p></div></div>`);
  assert.ok(site.extraOutsideSelector.split(',').includes('[data-testid="sidebarColumn"]'));
  const blocks=['timeline','trends','follow'].map(text).filter(node=>!node.parentElement.closest(site.extraOutsideSelector))
    .map(node=>site.readingBlock(node,fallback));
  assert.deepEqual(blocks.map(block=>block.textContent),['A reading post.']);
});

for(const wrapper of ['data-testid="quoteTweet"','role="link"','data-testid="card.wrapper"']){
  test('X isolates and discovers quote permalinks for '+wrapper,()=>{
    const {site,text}=fixture('https://x.com/home',`
      <article data-testid="tweet">
        <div data-testid="tweetText"><span id="word">${tweetText}</span></div>
        <div ${wrapper}>
          <a href="/bob/status/987/video/1">video</a><a href="/bob/status/987"><time>Earlier</time></a>
          <div data-testid="tweetText"><span id="quote">Exact quoted wording.</span></div>
        </div>
        <a href="/alice/status/1234567890"><time>Now</time></a>
      </article>`);
    assert.equal(site.readingBlock(text('quote'),fallback).textContent,'Exact quoted wording.');
    assert.deepEqual(site.canonicalSource(text('quote')),{url:quotedStatus,title:'@bob on X'});
    assert.equal(site.canonicalSource(text('word')).url,status);
    assert.deepEqual(site.visibleUrls(),[status,quotedStatus]);
    assert.equal(site.matchesAnchor(text('quote'),status),false);
    assert.equal(site.matchesAnchor(text('quote'),'https://twitter.com/old_handle/status/987'),true);
    assert.equal(site.matchesAnchor(text('quote'),'https://x.com/home'),true);
  });
}

test('X detail without a timestamp permalink uses the focal page URL, ignoring unrelated links in the tweet body',()=>{
  const {site,text}=fixture(status+'?t=fixture&ref=local',`
    <article data-testid="tweet">
      <div role="link"><div data-testid="tweetText"><span id="quote">Quoted text</span></div><a href="/bob/status/987">Quote link</a></div>
      <div class="detail-content"><div data-testid="tweetText"><span id="word">${tweetText}</span><a href="/eve/status/654">Related</a></div></div>
      <time>Today</time><a href="/evil/status/654/analytics">Analytics</a>
      <a href="https://not-twitter.example/alice/status/1234567890"><time>Not X</time></a><a href="http://%/alice/status/1234567890">Invalid</a>
    </article>
    <article data-testid="tweet"><a href="/other/status/456">Reply permalink</a><div data-testid="tweetText">A separate reply.</div></article>`);
  assert.equal(site.readingBlock(text('word'),fallback).textContent.replace('Related',''),tweetText);
  assert.deepEqual(site.canonicalSource(text('word')),{url:status,title:'@alice on X'});
  assert.equal(site.canonicalSource(text('quote')).url,quotedStatus);
  assert.deepEqual(site.visibleUrls(),[status,quotedStatus,'https://x.com/other/status/456']);
});

test('all X/Twitter hosts normalize status URLs and support the semantic longform containers',()=>{
  for(const host of ['x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com','mobile.twitter.com']){
    const {site,text}=fixture('https://'+host+'/home',`
      <article data-testid="tweet">
        <a href="/ALICE/status/1234567890?p=1"><time>Now</time></a>
        <div data-testid="twitterArticleRichTextView"><p id="rich">Rich text</p></div>
        <div data-testid="longformRichTextComponent"><p id="long">Longform text</p></div>
        <div data-testid="card.layoutSmall.detail"><p id="preview">Preview text</p></div>
      </article>`);
    assert.equal(site.canonicalSource(text('rich')).url,status);
    assert.equal(site.readingBlock(text('rich'),fallback).dataset.testid,'twitterArticleRichTextView');
    assert.equal(site.readingBlock(text('long'),fallback).dataset.testid,'longformRichTextComponent');
    assert.equal(site.readingBlock(text('preview'),fallback).dataset.testid,'card.layoutSmall.detail');
    assert.deepEqual(site.visibleUrls(),[status]);
  }
});

test('X feed visibility deduplicates normalized permalinks including quotes and limits results to 100',()=>{
  const makeTweet=i=>`<article data-testid="tweet"><a href="/user/status/${i}"><time>Now</time></a><div data-testid="tweetText">Post</div></article>`;
  const {site}=fixture('https://x.com/home',makeTweet(1)+makeTweet(1)+Array.from({length:101},(_,i)=>makeTweet(i+2)).join(''));
  const urls=site.visibleUrls();
  assert.equal(urls.length,100);
  assert.deepEqual(urls.slice(0,2),['https://x.com/user/status/1','https://x.com/user/status/2']);
  assert.equal(urls.at(-1),'https://x.com/user/status/100');
});

test('multi-article feeds honour only unique, explicit, same-origin permalinks for the selected article',()=>{
  const {site,text}=fixture('https://blog.example/list?utm_source=example',`
    <article><p id="first">First article.</p>
      <a href="/first?auth=redacted" rel="bookmark">Link</a><a href="/first"><time>Today</time></a>
      <a href="/article-in-body">Related</a><a href="https://elsewhere.example/out" rel="bookmark">Elsewhere</a>
    </article>
    <article><p id="second">Second article.</p><a href="/second"><time>Yesterday</time></a></article>
    <article><p id="ambiguous">Two permalinks.</p><a href="/a" rel="bookmark">A</a><a href="/b" rel="bookmark">B</a></article>
    <article><p id="same">Same page.</p><a href="/list#same"><time>Today</time></a></article>`);
  assert.deepEqual(site.canonicalSource(text('first')),{url:'https://blog.example/first',title:'Timeline on X'});
  assert.equal(site.canonicalSource(text('second')).url,'https://blog.example/second');
  assert.equal(site.canonicalSource(text('ambiguous')).url,'https://blog.example/list');
  assert.equal(site.canonicalSource(text('same')).url,'https://blog.example/list');
  assert.deepEqual(site.visibleUrls(),['https://blog.example/first','https://blog.example/second','https://blog.example/a','https://blog.example/b']);
  assert.equal(site.readingBlock(text('first'),fallback).id,'first');
});

test('single-article pages and WeRead keep the page source, regardless of explicit links',()=>{
  const article='<article><p id="word">Body</p><a rel="bookmark" href="/preview"><time>Today</time></a></article>';
  for(const [href,body] of [['https://blog.example/detail#content',article],['https://weread.qq.com/web/reader/book',article+'<article>Related</article>']]){
    const {site,text}=fixture(href,body);
    assert.equal(site.canonicalSource(text('word')).url,href.split('#')[0]);
    assert.deepEqual(site.visibleUrls(),[]);
  }
});

test('the same adapter reads live SPA location, title and DOM after pushState and replaceState',()=>{
  const {window,document,site,text}=fixture('https://x.com/home',`
    <article data-testid="tweet"><a href="/alice/status/1234567890"><time>Now</time></a><div data-testid="tweetText"><span id="word">${tweetText}</span></div></article>`);
  const preview=site.canonicalSource(text('word')),context=site.readingBlock(text('word'),fallback).textContent;
  window.history.pushState({},'', '/alice/status/1234567890');
  document.body.innerHTML=`<article data-testid="tweet"><div><div data-testid="tweetText"><span id="word">${tweetText}</span></div></div><time>Today</time></article>`;
  assert.deepEqual(site.canonicalSource(text('word')),preview);
  assert.equal(site.readingBlock(text('word'),fallback).textContent,context);
  assert.deepEqual(site.visibleUrls(),[status]);
  document.title='  New   route ';
  window.history.replaceState({},'', '/following');
  assert.deepEqual(site.canonicalSource(text('word')),{url:'https://x.com/following',title:'New route'});
  assert.deepEqual(site.visibleUrls(),[]);
});
