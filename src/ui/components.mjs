import {
  escapeHtml as e,expressionKind,safeUrl,canonicalizeSourceUrl,sourceLabel,cleanPronunciationUncertainty,parseZoteroSourceUrl,
  entryStage,entryTargetLang,entryNativeLang,displayReading,exampleTarget,exampleNative,senseId,
} from '../shared/core.mjs';
import {icon} from './icons.mjs';
import {quoteRange} from '../shared/occurrence.mjs';
import {defaultSpeechLang} from '../shared/languages.mjs';

export const closeIcon=icon('close');
export const bookIcon=icon('book');
export const expandIcon=icon('expand');

export function quote(text='',surface='',occurrence){
  const match=quoteRange(text,surface,occurrence);
  const content=match?e(text.slice(0,match.start))+'<mark>'+e(text.slice(match.start,match.end))+'</mark>'+e(text.slice(match.end)):e(text);
  return `<blockquote class="source-quote" lang="${entryTargetLang(occurrence)}" dir="auto">${content}</blockquote>`;
}
export function sourceLink(source={}){
  const safe=safeUrl(source.url),label=e(sourceLabel(source));
  const zotero=parseZoteroSourceUrl(safe);
  if(zotero){
    return `<a href="${e(safe)}" data-zotero-source="${e(safe)}"><bdi>${label}</bdi>${zotero.page?` <span>p.${zotero.page}</span>`:''}${icon('external')}</a>`;
  }
  const url=canonicalizeSourceUrl(safe);
  return url?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${label}${icon('external')}</a>`:label;
}
const historyDate=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric'});
export function contextUncertainty(context,entry){
  return cleanPronunciationUncertainty(context?.uncertainty,!!(entry&&displayReading(entry)));
}
const registers={academic:'学术',formal:'正式',journalistic:'新闻',conversational:'口语',technical:'专业',literary:'文学',idiomatic:'惯用',slang:'俚语'};
export function contextCues(context,entry){
  if(!context)return '';
  const tag=registers[context.register];
  return `${tag||context.collocationFrame?`<div class="context-cues">${tag?`<span class="subtle-badge">${tag}</span>`:''}
    ${context.collocationFrame?`<bdi lang="${entryTargetLang(entry)}">${e(context.collocationFrame)}</bdi>`:''}</div>`:''}
    ${context.coreBridge?`<p class="core-bridge" lang="${entryNativeLang(entry)}" dir="auto">${e(context.coreBridge)}</p>`:''}`;
}
export const stageLabel={active:'关注中',dimmed:'眼熟渐淡',internalized:'已内化',paused:'已暂停'};
export function stageControl(entry){
  const stage=entryStage(entry);
  return `<div class="stage-control" role="group" aria-label="原文标记">${['active','dimmed','internalized'].map(key=>
    `<button type="button" id="stage-${key}" data-stage="${key}" aria-label="设为${stageLabel[key]}" aria-pressed="${stage===key}">${stageLabel[key]}</button>`).join('')}</div>`;
}
export function historyHtml(contexts=[],{entry,allowDelete=false}={}){
  if(!contexts.length)return '<p class="muted">还没有保存语境。</p>';
  const groups=new Map();
  for(const context of contexts){
    const id=senseId(context);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(context);
  }
  const record=c=>{
    const date=new Date(c.createdAt),uncertainty=contextUncertainty(c,entry);
    return `<section class="history-record">
      <div class="source-line"><span class="source-domain">${sourceLink(c.source)}</span>${Number.isFinite(date.getTime())?`<time datetime="${e(date.toISOString())}">${e(historyDate.format(date))}</time>`:''}</div>
      <p class="context-meaning" dir="auto" lang="${entryNativeLang(entry)}">${e(c.meaning)}</p>${contextCues(c,entry)}${quote(c.sentence,c.selected||c.surface,c)}
      ${c.explanation?`<p class="explanation">${e(c.explanation)}</p>`:''}
      ${uncertainty?`<p class="uncertainty" role="note">${e(uncertainty)}</p>`:''}
      ${c.provider?.model||allowDelete?`<footer class="record-tools">
        ${c.provider?.model?`<span class="subtle-badge model-badge">${e(c.provider.model)}</span>`:''}
        ${allowDelete?`<button type="button" class="text-button danger" data-delete-context="${e(c.id)}">${icon('trash')}删除此条</button>`:''}
      </footer>`:''}
    </section>`;
  };
  if(groups.size===1)return contexts.map(record).join('');
  return [...groups].map(([key,items],i)=>`<details class="sense-branch" data-disclosure="sense-${e(key)}" open>
    <summary><span>义项 ${i+1}</span><bdi>${e(items[0].meaning)}</bdi><span class="tab-count">${items.length}</span>${icon('chevron')}</summary>
    ${items.map(record).join('')}</details>`).join('');
}

export function learningHtml(entry){
  const l=entry.learning||{};
  if(l.status==='pending'&&!l.usage)return '<div class="learning-notice"><span class="status-dot is-pending" aria-hidden="true"></span><p>学习资料正在补齐。</p></div>';
  if(l.status!=='ready'&&!l.usage)return `<div class="learning-notice"><p>${l.status==='failed'?'学习资料没有完成，已有解释仍在。':'还没有补充学习资料。'}</p></div><button type="button" class="button secondary" data-enrich>补充学习资料</button>`;
  return `${l.status!=='ready'?`<p class="learning-refresh" role="status">${l.status==='pending'?'正在更新学习资料，先显示上次保存的内容。':'资料更新未完成，已保留上次内容。'}</p>${l.status==='failed'?'<button type="button" class="button secondary" data-enrich>重试学习资料</button>':''}`:''}
    <section class="learning-block usage-block"><h3>怎么用</h3><p>${e(l.usage||entry.note)}</p></section>
    ${l.registerContrast?`<section class="learning-block"><h3>语域对比</h3><p dir="auto">${e(l.registerContrast)}</p></section>`:''}
    ${l.memory?`<details class="learning-block" data-disclosure="memory" open><summary><span>理解与记忆</span>${icon('chevron')}</summary><div class="learning-disclosure"><p>${e(l.memory)}</p></div></details>`:''}
    <details class="learning-block" data-disclosure="examples" open><summary><span>例句 <span class="subtle-badge">自拟</span></span>${icon('chevron')}</summary><div class="learning-disclosure">
      ${(l.examples||[]).map(x=>`<div class="example-pair"><p class="example" lang="${entryTargetLang(entry)}" dir="auto">${e(exampleTarget(x))}</p><p class="example-translation" lang="${entryNativeLang(entry)}" dir="auto">${e(exampleNative(x))}</p></div>`).join('')}
    </div></details>
    ${l.etymology&&safeUrl(l.etymologySource)?`<details class="learning-block" data-disclosure="etymology" open><summary><span>词源</span>${icon('chevron')}</summary><div class="learning-disclosure"><p>${e(l.etymology)}</p><a href="${e(safeUrl(l.etymologySource))}" target="_blank" rel="noopener noreferrer">核对来源</a></div></details>`:''}`;
}

const pos=value=>value?`<span class="part-of-speech">${e(value)}</span>`:'';
const accents=[
  {key:'ipaUK',tag:'英',name:'英式',lang:'en-GB'},
  {key:'ipaUS',tag:'美',name:'美式',lang:'en-US'},
];
function ipaChip(word,value,{tag,name,lang},compact=false){
  const label='播放'+name+'发音';
  return `<button type="button" class="ipa-chip ${compact?'ipa-mini':'ipa-pair'}" data-speak="${e(word)}" data-lang="${lang}" aria-label="${label}：${e(word)}" aria-pressed="false" title="${label}"><span class="ipa-label">${tag}</span><span ${value?'lang="en"':'class="ipa-unavailable"'}>${e(value||'读音待确认')}</span>${icon('volume')}</button>`;
}
function singlePronunciation(entry,word,lang,compact=false){
  const reading=entry.reading||entry.ipa,roman=entry.romanization;
  return `<button type="button" class="ipa-chip ${compact?'ipa-mini':'ipa-single'}" data-speak="${e(word)}" data-lang="${defaultSpeechLang(lang)}" aria-label="播放发音：${e(word)}" aria-pressed="false">
    ${reading?`<bdi lang="${lang}">${e(reading)}</bdi>`:!roman?'<span class="ipa-unavailable">读音待确认</span>':''}
    ${roman&&roman!==reading?`<bdi class="romanization">${e(roman)}</bdi>`:''}${icon('volume')}</button>`;
}
function miniPronunciation(entry,word,lang){
  if(lang!=='en')return `<div class="mini-pronunciation">${singlePronunciation(entry,word,lang,true)}</div>`;
  const chips=accents.filter(accent=>entry[accent.key]).map(accent=>ipaChip(word,entry[accent.key],accent,true)).join('');
  return chips?`<div class="mini-pronunciation">${chips}</div>`:'';
}
export function copyButton(text,label){
  return `<button type="button" class="icon-button copy-button" data-copy="${e(text)}" aria-label="${e(label)}" title="${e(label)}">${icon('copy')}</button>`;
}
export function termHeading(entry,{showCopy=true}={}){
  const kind=expressionKind(entry),label={word:'单词',phrase:'短语',compound:'复合词'}[kind]||'表达';
  const word=entry.canonical,lang=entryTargetLang(entry);
  const ipa=lang!=='en'?singlePronunciation(entry,word,lang):entry.ipaUK||entry.ipaUS?accents.map(accent=>ipaChip(word,entry[accent.key],accent)).join('')
    :entry.ipa?ipaChip(word,entry.ipa,{tag:'音标',name:'',lang:'en'})+'<span class="ipa-legacy">尚未区分英美</span>'
    :'<span class="ipa-unavailable">读音待确认</span>';
  return `<div class="term-heading"><div class="term-lockup"><h1 class="term-title${word.length>18?' is-long':''}" lang="${lang}" dir="auto">${e(word)}</h1>${showCopy?copyButton(word,'复制表达'):''}</div>
    <div class="pronunciation">${ipa}<span class="expression-kind">${label}</span>${pos(entry.partOfSpeech)}</div></div>`;
}
export function baseMeaning(entry){
  if(!entry.baseMeanings?.length)return '';
  return `<section class="base-definition"><h2>常用释义</h2><p class="base-meaning" lang="${entryNativeLang(entry)}" dir="auto">${e(entry.baseMeanings.join('；'))}</p></section>`;
}
export function componentsHtml(entry){
  if(!Array.isArray(entry.components)||!entry.components.length)return '';
  return `<details class="learning-block breakdown-block" data-disclosure="breakdown" open>
    <summary><span>逐词拆解 <span class="subtle-badge">${entry.components.length} 词</span></span>${icon('chevron')}</summary>
    <div class="learning-disclosure"><ul class="component-list">${entry.components.map(part=>`<li class="component-row">
      <div class="component-head"><b lang="${entryTargetLang(entry)}" dir="auto">${e(part.word)}</b>${pos(part.partOfSpeech)}</div>
      ${part.meaning?`<p class="component-meaning">${e(part.meaning)}</p>`:''}
      ${miniPronunciation(part,part.word,entryTargetLang(entry))}
    </li>`).join('')}</ul></div>
  </details>`;
}
const isMultiPart=word=>expressionKind({canonical:word})!=='word';
export function needsEnrichBackfill(entry){
  return (entryTargetLang(entry)==='en'?!entry.ipaUK||!entry.ipaUS:!entry.reading)||(isMultiPart(entry.canonical)&&!entry.components?.length);
}
export function backfillStrip(entry,hasContext){
  const english=entryTargetLang(entry)==='en';
  return hasContext&&needsEnrichBackfill(entry)?`<div class="backfill-strip"><span>缺少完整${english?'英美音标':'读音'}或逐词拆解</span><button type="button" class="small-button" data-backfill>${icon('sparkles')}补全${english?'音标':'读音'}与拆解</button></div>`:'';
}
export function candidatesHtml(snippet,stateFor){
  if(!snippet.candidates?.length)return '';
  const rows=snippet.candidates.map((c,i)=>{
    const state=stateFor(i,c),saved=state==='saved',pending=state==='pending';
    if(state==='unlocated')return '';
    return `<div class="candidate-row"><div class="candidate-text">
      <div class="candidate-head"><h3 lang="${entryTargetLang(snippet)}" dir="auto">${e(c.canonical)}</h3>${pos(c.partOfSpeech)}</div>
      <p dir="auto">${e(c.meaning)}</p>${miniPronunciation(c,c.canonical,entryTargetLang(snippet))}
    </div><button type="button" class="small-button" data-candidate="${i}" ${saved||pending?'disabled':''}${saved?' data-saved':''}>${saved?icon('check')+'已收录':pending?'正在收录':'收录'}</button></div>`;
  }).join('');
  return rows?`<section class="candidates"><h2>值得留下的表达</h2>${rows}</section>`:'';

}
