import {
  escapeHtml as e,expressionKind,safeUrl,canonicalizeSourceUrl,sourceLabel,cleanPronunciationUncertainty,parseZoteroSourceUrl,
  entryStage,entryTargetLang,entryNativeLang,displayReading,exampleTarget,exampleNative,senseId,REGISTERS,
} from '../shared/core.mjs';
import {icon} from './icons.mjs';
import {quoteRange} from '../shared/occurrence.mjs';
import {defaultSpeechLang,isRtl} from '../shared/languages.mjs';
import {ui,translator} from './locale.mjs';

const t=translator({
  source:['原文','Source'],document:['Zotero 文献','Zotero item'],
  wordList:['导入词单','Imported word list'],
  academic:['学术','Academic'],formal:['正式','Formal'],journalistic:['新闻','Journalistic'],conversational:['口语','Conversational'],
  technical:['专业','Technical'],literary:['文学','Literary'],idiomatic:['惯用','Idiomatic'],slang:['俚语','Slang'],
  highlighting:['原文标记','Highlights'],setStage:['设为{stage}','Mark as {stage}'],
  noContexts:['还没有保存语境。','No saved contexts yet.'],deleteContext:['删除此条','Delete context'],sense:['义项 {number}','Sense {number}'],
  pending:['学习资料正在补齐。','Adding study notes…'],failed:['学习资料没有完成，已有解释仍在。','Couldn’t add study notes. Your explanation is still saved.'],
  missing:['还没有补充学习资料。','No study notes yet.'],addNotes:['补充学习资料','Add study notes'],retryNotes:['重试学习资料','Retry study notes'],
  refreshing:['正在更新学习资料，先显示上次保存的内容。','Updating study notes. You’re seeing the last saved version.'],
  refreshFailed:['资料更新未完成，已保留上次内容。','Couldn’t update study notes. The last version is still here.'],
  howTo:['怎么用','How to use it'],contrast:['语域对比','Tone and register'],memory:['理解与记忆','How to remember it'],
  examples:['例句','Examples'],original:['自拟','Generated'],etymology:['词源','Word origin'],checkSource:['核对来源','View source'],
  uk:['英','UK'],us:['美','US'],ipa:['音标','IPA'],playUk:['播放英式发音','Play UK pronunciation'],playUs:['播放美式发音','Play US pronunciation'],
  play:['播放发音','Play pronunciation'],speak:['{action}：{word}','{action}: {word}'],
  unconfirmed:['读音待确认','Pronunciation pending'],unspecified:['尚未区分英美','Accent unspecified'],copyExpression:['复制表达','Copy expression'],
  definitions:['常用释义','Common meanings'],breakdown:['逐词拆解','Word breakdown'],
  incompleteIpa:['缺少完整英美音标或逐词拆解','Missing UK or US pronunciation or a word breakdown'],
  incompleteReading:['缺少完整读音或逐词拆解','Missing pronunciation or a word breakdown'],
  backfillIpa:['补全音标与拆解','Fill in details'],backfillReading:['补全读音与拆解','Fill in details'],
  saved:['已收录','Saved'],saving:['正在收录','Saving…'],collect:['收录','Save'],suggestions:['值得留下的表达','Expressions to save'],
});
export const closeIcon=icon('close');
export const bookIcon=icon('book');
export const expandIcon=icon('expand');
export const langAttrs=lang=>lang==='auto'?'lang="" dir="auto"':`lang="${e(lang)}" dir="${isRtl(lang)?'rtl':'ltr'}"`;
const nativeAttrs=(record,entry)=>langAttrs(entryNativeLang(record?.nativeLanguage?record:entry));

export function quote(text='',surface='',occurrence){
  const match=quoteRange(text,surface,occurrence);
  const content=match?e(text.slice(0,match.start))+'<mark>'+e(text.slice(match.start,match.end))+'</mark>'+e(text.slice(match.end)):e(text);
  const lang=entryTargetLang(occurrence),attrs=langAttrs(lang);
  return `<blockquote class="source-quote" ${attrs}>${isRtl(lang)?`<bdi ${attrs}>${content}</bdi>`:content}</blockquote>`;
}
export function localizedSourceLabel(source){
  if(!source?.title){
    if(parseZoteroSourceUrl(source?.url))return t('document');
    if(!safeUrl(source?.url))return t('source');
  }
  return sourceLabel(source);
}
export function sourceLink(source={}){
  const safe=safeUrl(source.url),label=`<bdi>${e(localizedSourceLabel(source))}</bdi>`;
  const zotero=parseZoteroSourceUrl(safe);
  if(zotero){
    return `<a href="${e(safe)}" data-zotero-source="${e(safe)}">${label}${zotero.page?` <span>p.${zotero.page}</span>`:''}${icon('external')}</a>`;
  }
  const url=canonicalizeSourceUrl(safe);
  return url?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${label}${icon('external')}</a>`:label;
}
const historyDate={year:'numeric',month:'short',day:'numeric'};
export function contextUncertainty(context,entry){
  return cleanPronunciationUncertainty(context?.uncertainty,!!(entry&&displayReading(entry)));
}
export function contextCues(context,entry){
  if(!context)return '';
  const tag=context.register&&REGISTERS.includes(context.register)?t(context.register):'';
  return `${tag||context.collocationFrame?`<div class="context-cues">${tag?`<span class="subtle-badge">${tag}</span>`:''}
    ${context.collocationFrame?`<bdi ${langAttrs(entryTargetLang(entry))}>${e(context.collocationFrame)}</bdi>`:''}</div>`:''}
    ${context.coreBridge?`<p class="core-bridge" ${nativeAttrs(context,entry)}>${e(context.coreBridge)}</p>`:''}`;
}
export const stageLabel=stage=>t('stage.'+stage);
export function stageControl(entry){
  const stage=entryStage(entry);
  return `<div class="stage-control" role="group" aria-label="${t('highlighting')}">${['active','dimmed','internalized'].map(key=>
    `<button type="button" id="stage-${key}" data-stage="${key}" aria-label="${t('setStage',{stage:stageLabel(key)})}" aria-pressed="${stage===key}">${stageLabel(key)}</button>`).join('')}</div>`;
}
export function historyHtml(contexts=[],{entry,allowDelete=false}={}){
  if(!contexts.length)return `<p class="muted">${t('noContexts')}</p>`;
  const groups=new Map();
  for(const context of contexts){
    const id=senseId(context);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(context);
  }
  const record=c=>{
    const date=new Date(c.createdAt),uncertainty=contextUncertainty(c,entry),native=nativeAttrs(c,entry);
    return `<section class="history-record">
      <div class="source-line"><span class="source-domain">${c.provider?.service==='word-list'?t('wordList'):sourceLink(c.source)}</span>${Number.isFinite(date.getTime())?`<time datetime="${e(date.toISOString())}">${e(ui.formatDate(date,historyDate))}</time>`:''}</div>
      <p class="context-meaning" ${native}>${e(c.meaning)}</p>${contextCues(c,entry)}${quote(c.sentence,c.selected||c.surface,c)}
      ${c.explanation?`<p class="explanation" ${native}>${e(c.explanation)}</p>`:''}
      ${uncertainty?`<p class="uncertainty" role="note" ${native}>${e(uncertainty)}</p>`:''}
      ${c.provider?.model||allowDelete?`<footer class="record-tools">
        ${c.provider?.model?`<span class="subtle-badge model-badge">${e(c.provider.model)}</span>`:''}
        ${allowDelete?`<button type="button" class="text-button danger" data-delete-context="${e(c.id)}">${icon('trash')}${t('deleteContext')}</button>`:''}
      </footer>`:''}
    </section>`;
  };
  if(groups.size===1)return contexts.map(record).join('');
  return [...groups].map(([key,items],i)=>`<details class="sense-branch" data-disclosure="sense-${e(key)}" open>
    <summary><span>${t('sense',{number:i+1})}</span><bdi ${nativeAttrs(items[0],entry)}>${e(items[0].meaning)}</bdi><span class="tab-count">${items.length}</span>${icon('chevron')}</summary>
    ${items.map(record).join('')}</details>`).join('');
}

export function learningHtml(entry){
  const l=entry.learning||{};
  if(l.status==='pending'&&!l.usage)return `<div class="learning-notice"><span class="status-dot is-pending" aria-hidden="true"></span><p>${t('pending')}</p></div>`;
  if(l.status!=='ready'&&!l.usage)return `<div class="learning-notice"><p>${t(l.status==='failed'?'failed':'missing')}</p></div><button type="button" class="button secondary" data-enrich>${t('addNotes')}</button>`;
  const target=langAttrs(entryTargetLang(entry)),native=nativeAttrs(entry);
  return `${l.status!=='ready'?`<p class="learning-refresh" role="status">${t(l.status==='pending'?'refreshing':'refreshFailed')}</p>${l.status==='failed'?`<button type="button" class="button secondary" data-enrich>${t('retryNotes')}</button>`:''}`:''}
    <section class="learning-block usage-block"><h3>${t('howTo')}</h3><p ${native}>${e(l.usage||entry.note)}</p></section>
    ${l.registerContrast?`<section class="learning-block"><h3>${t('contrast')}</h3><p ${native}>${e(l.registerContrast)}</p></section>`:''}
    ${l.memory?`<details class="learning-block" data-disclosure="memory" open><summary><span>${t('memory')}</span>${icon('chevron')}</summary><div class="learning-disclosure"><p ${native}>${e(l.memory)}</p></div></details>`:''}
    <details class="learning-block" data-disclosure="examples" open><summary><span>${t('examples')} <span class="subtle-badge">${t('original')}</span></span>${icon('chevron')}</summary><div class="learning-disclosure">
      ${(l.examples||[]).map(x=>`<div class="example-pair"><p class="example" ${target}><bdi ${target}>${e(exampleTarget(x))}</bdi></p><p class="example-translation" ${native}><bdi ${native}>${e(exampleNative(x))}</bdi></p></div>`).join('')}
    </div></details>
    ${l.etymology&&safeUrl(l.etymologySource)?`<details class="learning-block" data-disclosure="etymology" open><summary><span>${t('etymology')}</span>${icon('chevron')}</summary><div class="learning-disclosure"><p ${native}>${e(l.etymology)}</p><a href="${e(safeUrl(l.etymologySource))}" target="_blank" rel="noopener noreferrer">${t('checkSource')}</a></div></details>`:''}`;
}

const pos=value=>value?`<span class="part-of-speech" dir="auto">${e(value)}</span>`:'';
const accents=[
  {key:'ipaUK',tag:'uk',action:'playUk',lang:'en-GB'},
  {key:'ipaUS',tag:'us',action:'playUs',lang:'en-US'},
];
function ipaChip(word,value,{tag,action,lang},compact=false){
  const label=t(action);
  return `<button type="button" class="ipa-chip ${compact?'ipa-mini':'ipa-pair'}" data-speak="${e(word)}" data-lang="${lang}" aria-label="${e(t('speak',{action:label,word}))}" aria-pressed="false" title="${label}"><span class="ipa-label">${t(tag)}</span><span ${value?'class="ipa-text" lang="en"':'class="ipa-unavailable"'}>${e(value||t('unconfirmed'))}</span>${icon('volume')}</button>`;
}
function singlePronunciation(entry,word,lang,compact=false){
  const reading=entry.reading||entry.ipa,roman=entry.romanization;
  return `<button type="button" class="ipa-chip ${compact?'ipa-mini':'ipa-single'}" data-speak="${e(word)}" data-lang="${defaultSpeechLang(lang)}" aria-label="${e(t('speak',{action:t('play'),word}))}" aria-pressed="false">
    ${reading?`<bdi class="ipa-text" lang="${lang}" dir="auto">${e(reading)}</bdi>`:!roman?`<span class="ipa-unavailable">${t('unconfirmed')}</span>`:''}
    ${roman&&roman!==reading?`<bdi class="romanization" dir="ltr">${e(roman)}</bdi>`:''}${icon('volume')}</button>`;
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
  const label=t(expressionKind(entry)),word=entry.canonical,lang=entryTargetLang(entry),attrs=langAttrs(lang);
  const ipa=lang!=='en'?singlePronunciation(entry,word,lang):entry.ipaUK||entry.ipaUS?accents.map(accent=>ipaChip(word,entry[accent.key],accent)).join('')
    :entry.ipa?ipaChip(word,entry.ipa,{tag:'ipa',action:'play',lang:'en'})+`<span class="ipa-legacy">${t('unspecified')}</span>`
    :`<span class="ipa-unavailable">${t('unconfirmed')}</span>`;
  return `<div class="term-heading"><div class="term-lockup"><h1 class="term-title${word.length>18?' is-long':''}" ${attrs}><bdi ${attrs}>${e(word)}</bdi></h1>${showCopy?copyButton(word,t('copyExpression')):''}</div>
    <div class="pronunciation">${ipa}<span class="expression-kind">${label}</span>${pos(entry.partOfSpeech)}</div></div>`;
}
export function baseMeaning(entry){
  if(!entry.baseMeanings?.length)return '';
  const lang=entryNativeLang(entry);
  return `<section class="base-definition"><h2>${t('definitions')}</h2><p class="base-meaning" ${langAttrs(lang)}>${e(entry.baseMeanings.join(lang.startsWith('zh')?'；':isRtl(lang)?'؛ ':'; '))}</p></section>`;
}
export function componentsHtml(entry){
  if(!Array.isArray(entry.components)||!entry.components.length)return '';
  const lang=entryTargetLang(entry),target=langAttrs(lang),native=nativeAttrs(entry);
  return `<details class="learning-block breakdown-block" data-disclosure="breakdown" open>
    <summary><span>${t('breakdown')} <span class="subtle-badge">${ui.formatPlural(entry.components.length,'words')}</span></span>${icon('chevron')}</summary>
    <div class="learning-disclosure"><ul class="component-list">${entry.components.map(part=>`<li class="component-row">
      <div class="component-head"><b ${target}><bdi ${target}>${e(part.word)}</bdi></b>${pos(part.partOfSpeech)}</div>
      ${part.meaning?`<p class="component-meaning" ${native}>${e(part.meaning)}</p>`:''}
      ${miniPronunciation(part,part.word,lang)}
    </li>`).join('')}</ul></div>
  </details>`;
}
const isMultiPart=word=>expressionKind({canonical:word})!=='word';
export function needsEnrichBackfill(entry){
  return (entryTargetLang(entry)==='en'?!entry.ipaUK||!entry.ipaUS:!entry.reading)||(isMultiPart(entry.canonical)&&!entry.components?.length);
}
export function backfillStrip(entry,hasContext){
  const english=entryTargetLang(entry)==='en';
  return hasContext&&needsEnrichBackfill(entry)?`<div class="backfill-strip"><span>${t(english?'incompleteIpa':'incompleteReading')}</span><button type="button" class="small-button" data-backfill>${icon('sparkles')}${t(english?'backfillIpa':'backfillReading')}</button></div>`:'';
}
export function candidatesHtml(snippet,stateFor){
  if(!snippet.candidates?.length)return '';
  const lang=entryTargetLang(snippet),target=langAttrs(lang),native=nativeAttrs(snippet);
  const rows=snippet.candidates.map((c,i)=>{
    const state=stateFor(i,c),saved=state==='saved',pending=state==='pending';
    if(state==='unlocated')return '';
    return `<div class="candidate-row"><div class="candidate-text">
      <div class="candidate-head"><h3 ${target}><bdi ${target}>${e(c.canonical)}</bdi></h3>${pos(c.partOfSpeech)}</div>
      <p ${native}>${e(c.meaning)}</p>${miniPronunciation(c,c.canonical,lang)}
    </div><button type="button" class="small-button" data-candidate="${i}" ${saved||pending?'disabled':''}${saved?' data-saved':''}>${saved?icon('check')+t('saved'):t(pending?'saving':'collect')}</button></div>`;
  }).join('');
  return rows?`<section class="candidates"><h2>${t('suggestions')}</h2>${rows}</section>`:'';
}
