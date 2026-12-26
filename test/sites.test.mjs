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

test('2026 X posts trust the middot timestamp, never an in-text status or media link',()=>{
  const {site,text,document}=fixture('https://mobile.twitter.com/home',`
    <ul><li style="transform:translateY(340px)"><div role="article"><article role="none">
      <div class="x-middot-group"><a href="/alice">Alice</a><a href="/Alice/status/1234567890">5h</a><a href="/other/status/456/photo/1">photo</a></div>
      <div><span id="body">Post text.</span><a href="/other/status/456">quoted link</a></div>
    </article></div></li></ul><aside><div role="article"><div class="x-middot-group"><a href="/bob/status/987">4h</a></div></div></aside>`);
  assert.equal(site.readingBlock(text('body'),fallback).getAttribute('role'),'article');
  assert.deepEqual(site.canonicalSource(text('body')),{url:status,title:'@alice on X'});
  assert.deepEqual(site.visibleUrls(),[status]);
  assert.ok(document.querySelector('.x-middot-group a').closest(site.extraOutsideSelector));
  document.querySelector('.x-middot-group').remove();
  assert.equal(site.canonicalSource(text('body')).url,'https://mobile.twitter.com/home');
});

test('YouTube admits only transcript body through the row button and attaches the row time, not playlist state',()=>{
  const {site,text,document}=fixture('https://www.youtube.com/watch?v=abcd&list=mix&t=2s&pp=noise',`
    <ytd-watch-metadata><div id="title"><h1>Talk title</h1></div></ytd-watch-metadata>
    <div id="secondary"><macro-markers-panel-item-view-model role="button">
      <transcript-segment-view-model>
        <div class="ytwTranscriptSegmentViewModelTimestamp">1:02:03</div><div class="ytwTranscriptSegmentViewModelTimestampA11yLabel">1 hour</div>
        <span class="ytAttributedStringHost" role="text" id="words">A short sentence.<span role="button" id="embedded">menu</span></span>
      </transcript-segment-view-model></macro-markers-panel-item-view-model>
      <ytd-transcript-segment-renderer role="button"><div class="segment-timestamp">0:17</div><span class="segment-text" id="old">Another sentence.</span></ytd-transcript-segment-renderer>
    </div>`);
  const video='https://www.youtube.com/watch?v=abcd';
  for(const id of ['words','old'])assert.ok(site.accepts(text(id).parentElement));
  assert.equal(site.accepts(text('embedded').parentElement),false);
  assert.notEqual(site.readingBlock(text('words'),fallback),site.readingBlock(text('old'),fallback));
  assert.deepEqual(site.canonicalSource(text('words')),{url:video+'&t=3723s',title:'Talk title'});
  assert.deepEqual(site.visibleUrls(),[video,video+'&t=3723s',video+'&t=17s']);
  assert.equal(site.matchesAnchor(text('old'),video+'&t=3723s'),false);
  assert.equal(site.matchesAnchor(text('old'),'https://www.youtube.com/watch?v=another'),false);
  document.querySelector('.segment-timestamp').textContent='unavailable';
  assert.equal(site.canonicalSource(text('old')).url,video);
});

test('Language Reactor page classes leave native YouTube captions, transcripts and comments readable',()=>{
  const {site,document}=fixture('https://www.youtube.com/watch?v=abcd',`
    <body class="lln-watch-page"><div class="lln-events-added">
      <span class="ytp-caption-segment">Native</span><div id="content-text">Reply</div>
      <ytd-transcript-segment-renderer><span class="segment-text">Transcript</span></ytd-transcript-segment-renderer>
      <div id="lln-subs-wrap"><span class="ytp-caption-segment">Duplicate</span></div>
      <div class="lln-bottom-panel"><span class="ytp-caption-segment">Translation</span></div>
    </div></body>`);
  const readable=[...document.querySelectorAll('span,#content-text')].filter(el=>site.accepts(el)&&!el.closest(site.extraOutsideSelector));
  assert.deepEqual(readable.map(el=>el.textContent),['Native','Reply','Transcript']);
});

test('Reddit list URLs come from the owning post and cannot point to another origin',()=>{
  const {site,text}=fixture('https://www.reddit.com/r/test/',`
    <shreddit-post permalink="/r/test/comments/abc/post/?ref=share"><p slot="title" id="title">Post</p></shreddit-post>
    <shreddit-post permalink="/r/test/comments/def/other/"><shreddit-comment><div slot="comment" id="comment">Reply</div></shreddit-comment></shreddit-post>
    <shreddit-post permalink="//example.net/comments/abc/"><div id="foreign">Foreign link</div></shreddit-post>`);
  const first='https://www.reddit.com/r/test/comments/abc/post/',second='https://www.reddit.com/r/test/comments/def/other/';
  assert.deepEqual(site.visibleUrls(),[first,second]);
  assert.equal(site.canonicalSource(text('title')).url,first);assert.equal(site.canonicalSource(text('comment')).url,second);
  assert.equal(site.matchesAnchor(text('comment'),first),false);
  assert.equal(site.canonicalSource(text('foreign')).url,'https://www.reddit.com/r/test/');
});

function readable(host,html){
 const {site,document}=fixture('https://'+host+'/',html);
 return [...document.querySelectorAll('[data-sample]')]
  .filter(el=>!(site.extraOutsideSelector&&el.closest(site.extraOutsideSelector))&&site.accepts(el))
  .map(el=>el.textContent);
}
test('documentation frameworks keep prose, not navigation, signatures or generated line furniture',()=>{
 for(const [host,marker,noise] of [
  ['developer.mozilla.org','','left-sidebar document-toc article-footer'],
  ['docs.rs','','item-decl code-header rustdoc-breadcrumbs'],
  ['book.example','sidebar-scrollbox','menu-bar nav-chapters sidebar-scrollbox'],
  ['docs.python.org','','sphinxsidebar sig related'],
  ['app.readthedocs.io','','wy-nav-side wy-breadcrumbs rst-footer-buttons'],
  ['sphinx.example','wy-nav-content','toctree-wrapper bd-sidebar-secondary viewcode-link'],
  ['docusaurus.example','theme-doc-markdown','theme-doc-sidebar-container theme-doc-toc-desktop pagination-nav'],
  ['vitepress.example','VPDoc','VPSidebar VPDocAside VPDocFooter'],
  ['mintlify.example','mdx-content','api-signature breadcrumb sidebar'],
  ['nextra.example','nextra-content','nextra-sidebar-container nextra-toc nextra-pagination'],
 ]){
  const chrome=(noise+' breadcrumbs line-numbers signature').split(' ').map(cls=>`<div class="${cls}"><p data-sample>noise</p></div>`).join('');
  assert.deepEqual(readable(host,`<div id="content-area"><div class="${marker}"></div><p>Read <b data-sample>prose</b>.</p><dl><dd data-sample>details</dd></dl>${chrome}
   <div id="table-of-contents"><p data-sample>contents</p></div><p><code data-sample>code</code><a rel="next" data-sample>more</a></p></div>`),['prose','details'],host);
 }
 assert.deepEqual(readable('elsewhere.example','<p class="signature" data-sample>signature</p>'),['signature']);
});

test('Stack Exchange includes the question, answers and comments without post controls or sidebars',()=>{
 for(const host of ['stackoverflow.com','math.stackexchange.com','superuser.com']){
  assert.deepEqual(readable(host,`<div class="s-prose"><p data-sample>question</p><code data-sample>code</code>
   <div class="post-signature" data-sample>author</div></div><div class="js-post-body"><b data-sample>answer</b></div>
   <span class="comment-copy" data-sample>comment</span><a class="comment-user" data-sample>user</a>
   <div id="sidebar"><div class="s-prose" data-sample>related</div></div>`),['question','answer','comment'],host);
 }
});

test('public article text survives while captions, author metadata and recommendations are excluded',()=>{
 for(const [host,container,noise] of [
  ['economist.com','class="article__body"','class="related-content"'],['www.bbc.co.uk','data-component="text-block"','data-component="links-block"'],
  ['bbc.com','data-component="text-block"','data-component="byline-block"'],['nytimes.com','name="articleBody" itemprop="articleBody"','data-testid="story-ad"'],
  ['nature.com','class="c-article-body"','class="c-article-references"'],['science.org','class="article__body"','class="article__affiliations"'],
  ['medium.com','data-testid="storyContent"','data-testid="moreFromAuthor"'],
 ])assert.deepEqual(readable(host,`<p data-sample>feed</p><section ${container}><p data-sample>story</p><figcaption data-sample>photo</figcaption>
  <small class="image-credit" data-sample>credit</small><div ${noise}><p data-sample>other</p></div></section>`),['story'],host);
});

test('site noise selectors leave article prose and comments available',()=>{
  for(const [host,content,noise] of [
    ['reddit.com','<p slot="comment" class="text-neutral-content-weak">Reply</p>',`<aside>Rail</aside><div id="right-sidebar-container">Related</div>
      <faceplate-screen-reader-content>Vote</faceplate-screen-reader-content><div slot="credit-bar">Author</div>
      <time>2 days ago</time><faceplate-timeago>Yesterday</faceplate-timeago>
      <p class="text-caption-1 text-neutral-content-weak">Promoted summary</p>`],
    ['github.com','<p class="markdown-body">README</p>','<div class="react-directory-row">File</div><span class="blob-code-inner">Diff</span><span class="react-code-text">Source</span><a class="btn">Edit</a>'],
    ['arxiv.org','<p class="ltx_para">Paper</p>','<span class="ltx_cite">Ref</span><div class="ltx_bibliography">References</div>'],
    ['en.wikipedia.org','<p>Article</p>','<ol class="references">References</ol><div class="infobox">Info</div><span class="mw-editsection">Edit</span>'],
    ['news.ycombinator.com','<span class="commtext">Reply</span>','<span class="reply">Reply</span><span class="comhead">Author</span>'],
    ['astralcodexten.com','<div class="body markup">Essay</div>','<div class="subscribe-widget">Subscribe</div><div class="paywall">Sign in</div>'],
    ['www.facebook.com','<div data-ad-preview="message">Post</div>','<div role="navigation">Navigation</div><div role="toolbar">Actions</div>'],
    ['www.instagram.com','<li>Comment</li>','<a href="/name/" role="link">Name</a><time>Today</time>'],
    ['www.tiktok.com','<p data-e2e="comment-level-2">Reply</p>','<span data-e2e="comment-username-1">Name</span><div data-e2e="video-detail-related-video">More</div>'],
  ]){
    const {site,document}=fixture('https://'+host+'/',content+noise);
    const [body,...chrome]=document.body.children;
    assert.ok(site.accepts(body)&&!body.closest(site.extraOutsideSelector),host);
    for(const item of chrome)assert.ok(item.closest(site.extraOutsideSelector),host+': '+item.outerHTML);
  }
  for(const path of ['p/abc_123','reel/abc-123']){
    const {site,text}=fixture(`https://www.instagram.com/author/${path}/?ref=x`,'<li id="comment">Reply</li>');
    assert.equal(site.canonicalSource(text('comment')).url,`https://www.instagram.com/${path}/`);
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
