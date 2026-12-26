// Pairs are [Simplified Chinese, English]. Page-specific messages stay in
// their own bundles; a content script never needs the settings dictionary.
const messages={
  brand:['语境','Context Reader'],settings:['设置','Settings'],library:['知识库','Library'],
  'title.options':['语境设置','Settings — Context Reader'],
  'title.library':['你的语境','Library — Context Reader'],
  'title.popup':['本页复现表达 | 语境','On this page — Context Reader'],
  'title.card':['语境解释','Reading card — Context Reader'],
  'title.selection':['语境划选操作','Selection — Context Reader'],
  'title.oauth':['登录结果 — 语境','Sign-in status — Context Reader'],
  'title.setup':['Google Drive 接入说明 — 语境','Google Drive setup — Context Reader'],
  description:['在原文中理解词句，保存用法与语境。','Look up words and passages as you read. Save the context for next time.'],
  'menu.explain':['用语境解释所选内容','Explain selection with Context Reader'],
  'menu.manage':['语境：管理此网站的启用状态','Context Reader: Manage this site'],
  'language.auto':['自动识别（多语混读）','Auto-detect (polyglot)'],
  copy:['复制','Copy'],close:['关闭','Close'],cancel:['取消','Cancel'],save:['保存','Save'],retry:['重试','Try again'],
  undo:['撤销','Undo'],delete:['删除','Delete'],usage:['用法','Usage'],history:['历史','History'],tasks:['任务','Tasks'],
  word:['单词','Word'],phrase:['短语','Phrase'],compound:['复合词','Compound'],passage:['句段','Passage'],
  'stage.active':['关注中','Learning'],'stage.dimmed':['眼熟渐淡','Familiar'],
  'stage.internalized':['已内化','Learned'],'stage.paused':['已暂停','Paused'],
  'mark.passage':['已解句段','Saved passage'],'mark.known':['已收录单词','Saved word'],
  'mark.phrase':['短语与复合词','Phrase or compound'],'mark.overlap':['重叠表达','Overlapping expressions'],
  'mark.pending':['排队或生成中','In progress'],'mark.suggestion':['建议补全范围','Suggested selection'],
  'mark.confirm':['待确认，尚未收录','Awaiting confirmation'],'mark.attention':['失败或中断，需处理','Needs attention'],
  contexts:['{count} 条语境',{one:'{count} context',other:'{count} contexts'}],
  words:['{count} 词',{one:'{count} word',other:'{count} words'}],
  expressions:['{count} 个表达',{one:'{count} expression',other:'{count} expressions'}],
  sources:['{count} 处来源',{one:'{count} source',other:'{count} sources'}],
  senses:['{count} 个义项',{one:'{count} sense',other:'{count} senses'}],
  passages:['{count} 条句段',{one:'{count} passage',other:'{count} passages'}],
  tasksCount:['{count} 项任务',{one:'{count} task',other:'{count} tasks'}],
  'selection.limit':['请选择较短的片段，最多 1600 个字符。','Select a shorter passage (up to 1,600 characters).'],
  'error.worker':['扩展后台没有响应。','Context Reader isn’t responding.'],
};

export function resolveUiLocale(uiLocale,nativeLanguage){
  if(uiLocale==='zh-CN'||uiLocale==='en')return uiLocale;
  return /^zh(?:-|$)/i.test(nativeLanguage)?'zh-CN':'en';
}
export function readingLocale({uiLocale,nativeLanguage,targetLanguage}){
  return {uiLocale:resolveUiLocale(uiLocale,nativeLanguage),targetLanguage};
}

const autonyms=new Map();
export function createI18n(locale){
  const index=locale==='zh-CN'?0:1;
  let rules,displayNames;
  const dates=new Map(),names=new Map();
  function t(key,vars,local){
    const pair=local&&Object.hasOwn(local,key)?local[key]:Object.hasOwn(messages,key)?messages[key]:null;
    if(!pair)return key;
    let text=pair[index]??pair[1];
    if(typeof text==='object'){
      rules??=new Intl.PluralRules(locale);
      text=text[rules.select(vars.count)]??text.other;
    }
    return vars?text.replace(/\{(\w+)\}/g,(token,name)=>Object.hasOwn(vars,name)?vars[name]:token):text;
  }
  function formatDate(date,options){
    const key=JSON.stringify(options);
    if(!dates.has(key))dates.set(key,new Intl.DateTimeFormat(locale,options));
    return dates.get(key).format(date);
  }
  function languageName(code){
    if(code==='auto')return t('language.auto');
    if(names.has(code))return names.get(code);
    displayNames??=new Intl.DisplayNames([locale],{type:'language'});
    // Prefer script names over territory names for the two Chinese choices.
    const tag=code==='zh-CN'?'zh-Hans':code==='zh-TW'?'zh-Hant':code;
    const name=displayNames.of(tag);
    if(!autonyms.has(tag))autonyms.set(tag,new Intl.DisplayNames([tag],{type:'language'}).of(tag));
    const own=autonyms.get(tag);
    const label=name===own?name:`${name} (${own})`;
    names.set(code,label);
    return label;
  }
  return {locale,t,formatDate,formatPlural:(count,key)=>t(key==='tasks'?'tasksCount':key,{count}),languageName};
}
