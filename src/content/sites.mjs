import {canonicalizeSourceUrl, norm, safeUrl} from '../shared/core.mjs';

const X_HOSTS = new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']);
const TWEET = 'article[data-testid="tweet"],div[role="article"]';
const TWEET_TEXT = '[data-testid="tweetText"]';
const TWEET_BODY = TWEET_TEXT + ',[data-testid="twitterArticleRichTextView"],[data-testid="longformRichTextComponent"]';
const TWEET_READING = TWEET_BODY + ',[data-testid="card.layoutSmall.detail"]';
const QUOTE = '[data-testid="quoteTweet"]';
const LINK_CARD = '[role="link"],[data-testid^="card."]';
const X_OUTSIDE = [
  '[data-testid="User-Name"]', '[data-testid="app-text-transition-container"]', '[data-testid="reply"]',
  '[data-testid="retweet"]', '[data-testid="like"]', '[data-testid="bookmark"]', '[data-testid="caret"]',
  '[data-testid="SideNav_AccountSwitcher_Button"]', '[role="tablist"]', '[data-testid="tweet-text-show-more-link"]',
  '[data-testid="sidebarColumn"]', `:is(${TWEET}) time`, 'aside', '.x-middot-group', '[data-post-avatar]',
  '[data-testid="SearchBox_Search_Input"]', 'a[href^="/i/connect_people"]', 'a[href="/explore"]', 'a[href="/home"]'
].join(',');
const STATUS_PATH = /^\/([a-z0-9_]+)\/status\/(\d+)\/?$/iu;
const STATUS_SOURCE = /^https:\/\/x\.com\/([a-z0-9_]+)\/status\/(\d+)$/u;
const URL_LIMIT = 100;
const elementOf = node => node?.nodeType === 1 ? node : node?.parentElement;
const pageSource = (href, title) => ({url: safeUrl(href), title: norm(title)});
const statusSource = href => {
  const url = canonicalizeSourceUrl(href);
  return STATUS_SOURCE.test(url) ? url : '';
};
function linkTarget(link, href) {
  try { return new URL(link.getAttribute('href'), href); } catch { return null; }
}

function quoteContainer(link, article) {
  const explicit = link.closest(QUOTE);
  if (explicit?.closest(TWEET) === article) return explicit;
  for (let wrapper = link; wrapper && wrapper !== article; wrapper = wrapper.parentElement) {
    if (wrapper.matches(LINK_CARD) && wrapper.querySelector(TWEET_TEXT)) return wrapper;
  }
  return null;
}

function preferredPermalink(links) {
  const candidates = links.filter(link => link.time);
  const urls = new Set((candidates.length ? candidates : links).map(link => link.url));
  return urls.size === 1 ? urls.values().next().value : '';
}

function tweetPermalinks(article, href) {
  const own = [], quoted = new Map();
  for (const link of article.querySelectorAll('a[href*="/status/" i]')) {
    if (link.closest(TWEET) !== article) continue;
    const time = !!(link.querySelector('time') || link.closest('.x-middot-group'));
    // New posts have no semantic tweetText wrapper: require timestamp evidence.
    if (!time && (article.matches('div[role="article"]') || link.closest(TWEET_BODY))) continue;
    const target = linkTarget(link, href);
    if (!target || !X_HOSTS.has(target.hostname) || !STATUS_PATH.test(target.pathname)) continue;
    const url = statusSource(target.href);
    if (!url) continue;
    const wrapper = quoteContainer(link, article);
    if (!wrapper) own.push({url, time});
    else {
      if (!quoted.has(wrapper)) quoted.set(wrapper, []);
      quoted.get(wrapper).push({url, time});
    }
  }
  const url = preferredPermalink(own);
  const quotes = new Map([...quoted].flatMap(([wrapper, links]) => {
    const quote = preferredPermalink(links);
    return quote && quote !== url ? [[wrapper, quote]] : [];
  }));
  return {url, quotes};
}

function tweetUrl(node, href) {
  const element = elementOf(node), article = element?.closest(TWEET);
  if (!article) return '';
  const {url, quotes} = tweetPermalinks(article, href);
  for (let wrapper = element; wrapper !== article; wrapper = wrapper.parentElement) {
    if (quotes.has(wrapper)) return quotes.get(wrapper);
  }
  return url || (article === article.ownerDocument.querySelector(TWEET) ? statusSource(href) : '');
}

function* tweetUrls(document, href) {
  const pageStatus = statusSource(href);
  let first = true;
  for (const article of document.querySelectorAll(TWEET)) {
    if (article.closest(X_OUTSIDE)) continue;
    const {url, quotes} = tweetPermalinks(article, href);
    yield url || (first ? pageStatus : '');
    yield* quotes.values();
    first = false;
  }
}

function* articlePermalinks(article, pageUrl) {
  for (const link of article.querySelectorAll('a[rel~="bookmark"][href],a[href]:has(time)')) {
    if (link.closest('article') !== article) continue;
    const target = linkTarget(link, pageUrl);
    if (target?.origin !== pageUrl.origin) continue;
    const url = safeUrl(target.href);
    if (url && url !== pageUrl.href) yield url;
  }
}

function* feedUrls(document, href) {
  const articles = document.querySelectorAll('article');
  const url = safeUrl(href);
  if (articles.length < 2 || !url) return;
  const pageUrl = new URL(url);
  for (const article of articles) yield* articlePermalinks(article, pageUrl);
}

function limitedUrls(candidates) {
  const urls = new Set();
  for (const url of candidates) {
    if (url) urls.add(url);
    if (urls.size === URL_LIMIT) break;
  }
  return [...urls];
}

const TRANSCRIPT = 'transcript-segment-view-model,ytd-transcript-segment-renderer';
const TRANSCRIPT_TEXT = 'span.ytAttributedStringHost,.segment-text';
const TIMESTAMP = '.ytwTranscriptSegmentViewModelTimestamp,.segment-timestamp';
const TRANSLATION = '[class*="immersive-translate"],#lln-bottom-panel,#lln-subs-wrap,#lln-vertical-view,.lln-sub-view,.lln-bottom-panel,.lln-translation,[class*="dualsub" i],immersive-translate-target-wrapper';
const YT_CAPTION = '.ytp-caption-segment';
const YT_CONTAINER = '.ytp-caption-window-container';
const YT_WINDOW = `${YT_CONTAINER} .caption-window:has(${YT_CAPTION})`;
const YT_LIFT = '--cr-caption-lift';
const TT_CAPTION = '[data-e2e="video-closed-caption"]';
const TT_DESCRIPTION = '[data-e2e="video-desc"],[data-e2e="browse-video-desc"]';
const FB_MESSAGE = '[data-ad-preview="message"],[data-ad-comet-preview="message"]';
const GITHUB_BODY = '.markdown-body,[data-testid="markdown-body"],[data-testid="issue-title"],.gh-header-title,.js-issue-title';
const REDDIT_POST = 'shreddit-post[permalink]';
const DOCS_FRAMEWORK = [
  'meta[name="generator" i]:is([content^="Sphinx" i],[content^="mdBook" i],[content^="Docusaurus" i],[content^="VitePress" i],[content^="Mintlify" i],[content^="Nextra" i])',
  '.sphinxsidebar,.wy-nav-content,.bd-sidebar-primary,.rustdoc,#mdbook-body,#mdbook-sidebar,.sidebar-scrollbox,.book #sidebar',
  '#docusaurus,.theme-doc-markdown,.VPDoc,.vp-doc,.VPSidebar,.nextra-content,.nextra-sidebar-container,.nextra-toc',
  '#mintlify-content,#sidebar-content #navigation-items,#content-area .mdx-content',
].join(',');
const DOCS_OUTSIDE = [
  'aside,[role="complementary"],[role="tree"],[role="doc-toc"],[aria-label="Breadcrumb" i],[aria-label="Table of contents" i]',
  '#sidebar,.sidebar,.sidebar-container,#toc,.toc,.table-of-contents,.breadcrumb,.breadcrumbs,.pagination,.pagination-nav,[rel~="prev"],[rel~="next"]',
  'code,pre,kbd,samp,.signature,.sig,.api-signature,.line-numbers,.linenos,.lineno,.headerlink,.header-anchor,.copy-button',
  '.left-sidebar,.right-sidebar,.document-toc,.article-footer,.prev-next,.prevnext,.bc-table,.page-footer',
  '.rustdoc-breadcrumbs,.item-decl,.item-info,.item-table .item-name,.code-header,.src-line-numbers,.nav-chapters,.nav-wrapper,.menu-bar,.sidebar-scrollbox,#mdbook-sidebar',
  '.sphinxsidebar,.wy-nav-side,.wy-breadcrumbs,.rst-footer-buttons,.related,.toctree-wrapper,.bd-sidebar-primary,.bd-sidebar-secondary,.prev-next-area,.viewcode-link',
  '.theme-doc-sidebar-container,.theme-doc-toc-desktop,.theme-doc-toc-mobile,.theme-doc-breadcrumbs,.theme-doc-footer,.theme-code-block',
  '.VPSidebar,.VPDocAside,.VPDocFooter,.VPLocalNav,.VPNav,.line-numbers-wrapper',
  '#sidebar-content,#navigation-items,#table-of-contents,#pagination,#footer,.nextra-sidebar-container,.nextra-toc,.nextra-breadcrumb,.nextra-nav-container,.nextra-pagination',
].join(',');
const QA_BODY='.s-prose,.js-post-body,.post-text,.comment-copy,.js-comment-copy';
const ARTICLE_OUTSIDE = [
  'aside,[role="complementary"],figcaption,.image-credit,.photo-credit,.caption-credit,.copyright,.byline,.author-info',
  '.related,.related-articles,.related-content,.recommendations,.recommended,.more-on-this,.share-tools,.newsletter-signup',
  '[data-testid*="related" i],[data-testid*="recommend" i],[data-testid*="credit" i],[data-testid="byline"],[data-testid="recirculation"]',
  '[data-component="related-content-block"],[data-component="links-block"],[data-component="image-block"],[data-component="byline-block"]',
  '[data-module="RelatedLinks"],[data-module="Recirculation"],[data-testid="story-ad"],[data-testid="postSidebar"],[data-testid="moreFromAuthor"]',
  '.c-article-references,.c-article-author-list,.c-article-related-content,.c-article-metrics-bar,.c-article-section__figure-description,.c-figure__credit',
  '.article__references,.article__author,.article__affiliations,.article__related,.article__copyright,.article-tools,.ref-list,.fig-caption',
].join(',');

function rulesFor(host, document) {
  if (X_HOSTS.has(host)) return {outside:X_OUTSIDE, blocks:`${TWEET_READING},div[role="article"]`};
  if(/(?:^|\.)(?:stackoverflow\.com|stackexchange\.com|superuser\.com|serverfault\.com|askubuntu\.com|mathoverflow\.net)$/u.test(host))return {
    within:QA_BODY,blocks:QA_BODY,
    outside:'#sidebar,.post-signature,.post-menu,.js-post-menu,.post-taglist,.js-voting-container,.comment-user,.comment-date,.comment-actions,.s-notice,.js-post-notice,.hljs-ln-numbers,pre,code',
  };
  if(/(?:^|\.)(?:economist\.com|bbc\.com|bbc\.co\.uk|nytimes\.com|nature\.com|science\.org|medium\.com)$/u.test(host))return {
    within:'article,[itemprop="articleBody"],.article-body,.article__body,.article__content,.c-article-body,.c-article-section__content,[data-testid="article-body"],[data-testid="articlebody"],[data-component="text-block"],[data-testid="storyContent"]',
    outside:ARTICLE_OUTSIDE,
  };
  switch (host) {
    case 'weread.qq.com': return {
      outside:'#preRenderContent,.wr-translation,.reader_float_review_writer,.readerWriteReviewPanel,.reader_toolbar_container,.review_section_toolbar_wrapper,.readerControls,.readerTopBar',
    };
    case 'youtube.com': return {
      caption:YT_CAPTION, captionContainer:YT_CONTAINER, selectable:YT_CAPTION,
      captionStyles:`${YT_CONTAINER}{z-index:62!important;pointer-events:none!important}
        ${YT_WINDOW}{z-index:62!important;translate:0 calc(-1 * var(${YT_LIFT},0px))!important}
        ${YT_WINDOW}:has(${YT_CAPTION}:hover){-webkit-user-drag:none!important}
        ${YT_CONTAINER} ${YT_CAPTION}{pointer-events:auto!important}`,
      blocks:`${TRANSCRIPT},${YT_CAPTION},#content-text,#description-inline-expander`,
      outside:`${TRANSLATION},${TIMESTAMP},.ytwTranscriptSegmentViewModelTimestampA11yLabel,#masthead-container,yt-lockup-view-model,ytd-chip-cloud-renderer,ytd-video-primary-info-renderer,tp-yt-paper-button,#actions,#owner,.ytp-chrome-bottom`,
    };
    case 'tiktok.com': return {
      caption:TT_CAPTION, selectable:`${TT_CAPTION},${TT_DESCRIPTION}`,
      blocks:`${TT_CAPTION},${TT_DESCRIPTION},[data-e2e="comment-level-1"],[data-e2e="comment-level-2"]`,
      outside:`${TRANSLATION},[data-e2e="video-detail-related-video"],[data-e2e="recommend-list-item-container"],[data-e2e="following-accounts"],[data-e2e^="nav-"],[data-e2e="side-nav-utilities"],[data-e2e="copyright"],[data-e2e^="comment-username-"],[data-e2e^="comment-reply-"],[data-e2e="comment-input"],[data-e2e="comment-post"],[data-e2e="like-count"],[data-e2e="comment-count"],[data-e2e="favorite-count"],[data-e2e="share-count"],[data-e2e="cinema-creator-identity"]`,
    };
    case 'reddit.com': return {
      blocks:'[slot="title"],[slot="text-body"],[slot="comment"],[id$="-comment-rtjson-content"]',
      outside:'time,faceplate-timeago,p.text-caption-1.text-neutral-content-weak,faceplate-screen-reader-content,#right-sidebar-contents,#right-sidebar-container,aside,reddit-sidebar-nav,left-nav-top-section,flex-left-nav-container,reddit-header-large,shreddit-header,[slot="credit-bar"],shreddit-comment-action-row,shreddit-distinguished-post-tags,author-flair-event-handler,faceplate-hovercard',
    };
    case 'github.com': return {
      blocks:GITHUB_BODY,within:GITHUB_BODY,
      outside:'.react-directory-row,table.files,[aria-labelledby="folders-and-files"],[class*="blob-code"],.react-code-text,.diff-text-inner,.diff-table,.file-header,#partial-discussion-sidebar,.Layout-sidebar,.BorderGrid,[data-testid="issue-viewer-metadata-pane"],[data-testid="sticky-sidebar"],[data-testid="issue-viewer-metadata-container"],[data-testid="comment-header"],[data-testid="issue-metadata-fixed"],[data-testid="issue-metadata-sticky"],.gh-header-meta,a.btn,[class*="prc-Button-ButtonBase-"],math-renderer,.js-inline-math,.js-display-math',
    };
    case 'arxiv.org': return {
      blocks:'.ltx_para,.ltx_title',outside:'.ltx_page_navbar,.ltx_TOC,.arxiv-html-header,#mobile-toc-header,.ltx_bibliography,.ltx_cite,.ltx_ref',
    };
    case 'news.ycombinator.com': return {
      blocks:'.commtext,.titleline,.toptext',surface:'.commtext,.titleline',
      outside:'.pagetop,.comhead,.subtext,.navs,.reply,.ind,.sitestr',
    };
    case 'facebook.com': return {
      blocks:FB_MESSAGE,selectable:FB_MESSAGE,
      outside:'[role="banner"],[role="navigation"],[role="toolbar"],[role="complementary"],[data-ad-rendering-role="profile_name"],[aria-label*="reaction" i],a:has(time)',
    };
    case 'instagram.com': return {
      blocks:'ul li,article h1',outside:'footer,time,a:has(time),a[href$="/liked_by/"],a[role="link"][href^="/"]:not([href*="/p/"],[href*="/reel/"]),[role="navigation"],[role="banner"]',
    };
  }
  if (host==='wikipedia.org'||host.endsWith('.wikipedia.org')) return {
    outside:'.mw-editsection,.reflist,.references,sup.reference,.mw-cite-backlink,.navbox,.vertical-navbox,.infobox,.metadata,.hatnote,.shortdescription,.vector-column-start,.vector-column-end,#vector-toc,#mw-panel,#mw-head,.mwe-math-element',
  };
  if (host==='substack.com'||host.endsWith('.substack.com')||host==='astralcodexten.com'||document.querySelector('meta[property="og:site_name"][content="Substack"]')) return {
    blocks:'.footnote,.comments-section .comment-body,.body.markup',
    outside:'.subscribe-widget,.subscription-widget-wrap,.paywall,.post-ufi,.pencraft [role="dialog"]',
  };
  if(['developer.mozilla.org','docs.rs','doc.rust-lang.org','docs.python.org'].includes(host)||
    /(?:^|\.)readthedocs\.(?:io|org)$/u.test(host)||document.querySelector(DOCS_FRAMEWORK))return {
    outside:DOCS_OUTSIDE,
    within:'p,li,dd,blockquote,h1,h2,h3,h4,h5,h6,td,th,.docblock,.section-content,.theme-doc-markdown,.vp-doc,.mdx-content,.nextra-content',
  };
  return {};
}

// Reserve the controls' footprint even while they fade out: waking the player
// must not move the word out from under the pointer. Keep native transforms.
function youtubeCaptionLayout(document) {
  const windows=new Map();
  let resize;
  function place(){
    for(const [caption,{player,bar}] of windows){
      const box=caption.getBoundingClientRect(),controls=bar.getBoundingClientRect(),bounds=player.getBoundingClientRect();
      const old=parseFloat(caption.style.getPropertyValue(YT_LIFT))||0;
      const limit=Math.min(controls.top,bounds.bottom-controls.height)-6;
      const lift=box.height&&controls.height?Math.max(0,Math.ceil(old+Math.min(box.bottom-limit,box.top-bounds.top))):0;
      if(old!==lift)caption.style.setProperty(YT_LIFT,lift?lift+'px':'');
    }
  }
  return active=>{
    const current=new Set(active?document.querySelectorAll(YT_WINDOW):[]);
    for(const [caption,{bar}] of windows){
      if(current.has(caption)&&bar.isConnected)continue;
      caption.style.removeProperty(YT_LIFT);windows.delete(caption);
    }
    resize?.disconnect();
    for(const caption of current){
      const player=caption.closest('.html5-video-player,#movie_player')||caption.closest(YT_CONTAINER).parentElement;
      const bar=player.querySelector('.ytp-chrome-bottom');
      if(!bar)continue;
      windows.set(caption,{player,bar});
      resize??=new ResizeObserver(place);
      resize.observe(caption);resize.observe(player);resize.observe(bar);
    }
    place();
  };
}

function youtubeUrl(href, segment) {
  const url=new URL(href), id=url.searchParams.get('v');
  if(url.pathname!=='/watch'||!id)return '';
  const target=new URL('https://www.youtube.com/watch');
  target.searchParams.set('v',id);
  const stamp=norm(segment?.querySelector(TIMESTAMP)?.textContent);
  if(/^(?:\d+:)?\d+:[0-5]\d$/u.test(stamp)){
    const seconds=stamp.split(':').reduce((total,part)=>total*60+Number(part),0);
    if(Number.isSafeInteger(seconds))target.searchParams.set('t',seconds+'s');
  }
  return target.href;
}

function postUrl(post,href) {
  const path=post?.getAttribute('permalink');
  if(!path)return '';
  try {
    const url=new URL(path,href);
    return url.origin===new URL(href).origin&&/\/comments\/[\w]+(?:\/|$)/u.test(url.pathname)?url.origin+url.pathname:'';
  } catch { return ''; }
}

function mediaUrl(host,href,element) {
  if(host==='youtube.com')return youtubeUrl(href,element?.closest(TRANSCRIPT));
  if(host==='tiktok.com'){
    const link=element?.closest('article')?.querySelector('a[href*="/video/"]');
    const target=link&&linkTarget(link,href);
    const path=(target?.origin===new URL(href).origin?target:new URL(href)).pathname.match(/^\/@[\w.-]+\/video\/\d+(?=\/|$)/u);
    if(path)return 'https://www.tiktok.com'+path[0];
  }
  if(host==='instagram.com'){
    const path=new URL(href).pathname.match(/^\/(?:[\w.]+\/)?(p|reel)\/([\w-]+)(?=\/|$)/u);
    if(path)return `https://www.instagram.com/${path[1]}/${path[2]}/`;
  }
  return '';
}

// Read location.href at call time: a single adapter survives same-document navigation.
export function createSiteAdapter(document, location) {
  const host=location.hostname.replace(/^(?:www|m)\./u,''),rules=rulesFor(host,document);
  const isX=X_HOSTS.has(location.hostname), isWeRead=host==='weread.qq.com',youtube=host==='youtube.com';
  function* sources(doc,href) {
    if(isWeRead)return;
    if(isX){yield* tweetUrls(doc,href);return;}
    if(host==='reddit.com')for(const post of doc.querySelectorAll(REDDIT_POST))yield postUrl(post,href);
    const media=mediaUrl(host,href);
    if(media)yield media;
    if(youtube)for(const segment of doc.querySelectorAll(TRANSCRIPT))yield youtubeUrl(href,segment);
    if(!media)yield* feedUrls(doc,href);
  }
  return {
    extraOutsideSelector:rules.outside||'', caption:rules.caption, captionContainer:rules.captionContainer,
    selectable:rules.selectable, surface:rules.surface, captionStyles:rules.captionStyles,
    layoutCaptions:youtube?youtubeCaptionLayout(document):null,
    accepts(element) {
      const button=element.closest('[role="button"]');
      if(youtube){
        const segment=element.closest(TRANSCRIPT);
        if(segment){
          const body=element.closest(TRANSCRIPT_TEXT);
          if(!body||!segment.contains(body))return false;
          return !button||button.matches('macro-markers-panel-item-view-model,ytd-transcript-segment-renderer')&&button.contains(segment);
        }
        if(element.closest('#secondary'))return false;
        if(location.pathname==='/watch'&&!element.closest(`${YT_CAPTION},ytd-watch-metadata #title h1,#description-inline-expander,#content-text`))return false;
      }
      if(rules.within&&!element.closest(rules.within))return false;
      return !button;
    },
    readingBlock(node, fallbackBlock) {
      const block=rules.blocks&&elementOf(node)?.closest(rules.blocks);
      if(!block)return fallbackBlock(node);
      // Long articles still have real paragraph boundaries, unlike a transcript row.
      const inner=elementOf(node).closest('p,li,blockquote,h1,h2,h3,h4,h5,h6');
      return inner&&block.contains(inner)&&!isX&&!youtube?inner:block;
    },
    canonicalSource(node, href = location.href, title = document.title) {
      if (isX) {
        const url = tweetUrl(node, href) || statusSource(href);
        const handle = url.match(STATUS_SOURCE)?.[1];
        return {url: url || safeUrl(href), title: handle ? '@' + handle + ' on X' : norm(title) || 'X'};
      }
      const element=elementOf(node),source=pageSource(href,title);
      const specific=host==='reddit.com'?postUrl(element?.closest(REDDIT_POST),href):mediaUrl(host,href,element);
      if(specific){
        source.url=specific;
        if(youtube)source.title=norm(document.querySelector('ytd-watch-metadata #title h1')?.textContent)||source.title;
        return source;
      }
      const article=element?.closest('article');
      if (!isWeRead && article && source.url && document.querySelectorAll('article').length > 1) {
        const links = new Set(articlePermalinks(article, new URL(source.url)));
        if (links.size === 1) source.url = links.values().next().value;
      }
      return source;
    },
    visibleUrls(doc = document, href = location.href) {
      return limitedUrls(sources(doc,href));
    },
    matchesAnchor(node, sourceUrl) {
      if (!isX) {
        if(!sourceUrl)return true;
        const element=elementOf(node);
        if(host==='reddit.com'){
          const actual=postUrl(element?.closest(REDDIT_POST),location.href);
          const expected=sourceUrl.match(/\/comments\/(\w+)/u)?.[1];
          return !actual||!expected||actual.match(/\/comments\/(\w+)/u)[1]===expected;
        }
        if(!rules.caption&&host!=='instagram.com')return true;
        const actual=mediaUrl(host,location.href,element),expected=mediaUrl(host,sourceUrl);
        if(!actual||!expected)return true;
        const t=youtube&&new URL(sourceUrl).searchParams.get('t');
        return t?actual===sourceUrl:mediaUrl(host,actual)===expected;
      }
      const expected = statusSource(sourceUrl), actual = expected && tweetUrl(node, location.href);
      return !actual || expected.match(STATUS_SOURCE)[2] === actual.match(STATUS_SOURCE)[2];
    }
  };
}
