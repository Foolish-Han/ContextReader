import {canonicalizeSourceUrl, norm, safeUrl} from '../shared/core.mjs';

const X_HOSTS = new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']);
const TWEET = 'article[data-testid="tweet"]';
const TWEET_TEXT = '[data-testid="tweetText"]';
const TWEET_BODY = TWEET_TEXT + ',[data-testid="twitterArticleRichTextView"],[data-testid="longformRichTextComponent"]';
const TWEET_READING = TWEET_BODY + ',[data-testid="card.layoutSmall.detail"]';
const QUOTE = '[data-testid="quoteTweet"]';
const LINK_CARD = '[role="link"],[data-testid^="card."]';
const X_OUTSIDE = [
  '[data-testid="User-Name"]', '[data-testid="app-text-transition-container"]', '[data-testid="reply"]',
  '[data-testid="retweet"]', '[data-testid="like"]', '[data-testid="bookmark"]', '[data-testid="caret"]',
  '[data-testid="SideNav_AccountSwitcher_Button"]', '[role="tablist"]', '[data-testid="tweet-text-show-more-link"]',
  '[data-testid="sidebarColumn"]', TWEET + ' time'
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
    const time = !!link.querySelector('time');
    // A status URL mentioned in the tweet body is not its permalink.
    if (!time && link.closest(TWEET_BODY)) continue;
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

// Read location.href at call time: a single adapter survives same-document navigation.
export function createSiteAdapter(document, location) {
  const isX = X_HOSTS.has(location.hostname), isWeRead = location.hostname === 'weread.qq.com';
  return {
    extraOutsideSelector: isX ? X_OUTSIDE : '',
    readingBlock(node, fallbackBlock) {
      return (isX && elementOf(node)?.closest(TWEET_READING)) || fallbackBlock(node);
    },
    canonicalSource(node, href = location.href, title = document.title) {
      if (isX) {
        const url = tweetUrl(node, href) || statusSource(href);
        const handle = url.match(STATUS_SOURCE)?.[1];
        return {url: url || safeUrl(href), title: handle ? '@' + handle + ' on X' : norm(title) || 'X'};
      }
      const source = pageSource(href, title), article = elementOf(node)?.closest('article');
      if (!isWeRead && article && source.url && document.querySelectorAll('article').length > 1) {
        const links = new Set(articlePermalinks(article, new URL(source.url)));
        if (links.size === 1) source.url = links.values().next().value;
      }
      return source;
    },
    visibleUrls(doc = document, href = location.href) {
      return isWeRead ? [] : limitedUrls(isX ? tweetUrls(doc, href) : feedUrls(doc, href));
    },
    matchesAnchor(node, sourceUrl) {
      if (!isX) return true;
      const expected = statusSource(sourceUrl), actual = expected && tweetUrl(node, location.href);
      // Same-origin candidates and legacy feed URLs still need exact text anchors.
      return !actual || expected.match(STATUS_SOURCE)[2] === actual.match(STATUS_SOURCE)[2];
    }
  };
}
