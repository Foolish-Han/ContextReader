import {canonicalizeSourceUrl,displayReading,entryTargetLang,escapeHtml,norm,parseZoteroSourceUrl,sourceLabel} from '../shared/core.mjs';
import {quoteRange} from '../shared/occurrence.mjs';
import {createI18n} from '../shared/i18n.mjs';

const messages={
  invalid:['导出格式或日期无效。','Invalid export format or date.'],
  uk:['英','UK'],us:['美','US'],separator:['；','; '],
  zotero:['Zotero 文献','Zotero item'],
  meaning:['本处：','In context: '],source:['来源：','Source: '],
};

const line=value=>norm(String(value??'').replace(/\p{Cc}/gu,' '));
const join=parts=>parts.filter(Boolean).join(' ');
function pronunciation(entry,t){
  if(entryTargetLang(entry)!=='en')return join([displayReading(entry),entry.romanization]);
  return join([entry.ipaUK&&`${t('uk')} ${entry.ipaUK}`,entry.ipaUS&&`${t('us')} ${entry.ipaUS}`])||displayReading(entry);
}

function sourceInfo(source={},t){
  // Canonical Zotero URLs group a whole document, but a study link needs its page.
  const zotero=parseZoteroSourceUrl(source.url);
  let url=zotero?.url||canonicalizeSourceUrl(source.url);
  if(url&&!zotero){
    const web=new URL(url);
    for(const name of [...web.searchParams.keys()]){
      if(/^(?:api_key|access_token|id_token|refresh_token|code|code_verifier|state)$/iu.test(name))web.searchParams.delete(name);
    }
    url=web.href;
  }
  const label=zotero?t('zotero'):url&&sourceLabel({url});
  return {title:line(source.title)||label,url,domain:zotero?'zotero':label};
}

// Anki imports HTML. Encode its own cloze/media delimiters before adding our
// single cloze, and keep leading formulas and Anki file directives inert.
const entity=c=>`&#${c.codePointAt(0)};`;
const anki=text=>escapeHtml(text).replace(/[{}[\]\\]/gu,entity);
const field=text=>text.replace(/^([\p{Cf}\s]*)([=+@#＝＋＠－-])/u,(_,prefix,sign)=>prefix+entity(sign));
const cell=text=>field(anki(line(text)));
const markdown=text=>text.replace(/[\\`*_[\]{}#|~^$%=]|(?<=\])\(/gu,'\\$&').replace(/[&<>]/gu,escapeHtml)
  .replace(/^([-+])(?=\s|--)/u,'\\$1').replace(/^(\d+)([.)])(?=\s)/u,'$1\\$2');
const md=value=>markdown(line(value));
const destination=url=>url.replace(/[()\\`]/gu,c=>`%${c.charCodeAt(0).toString(16)}`).replace(/&(?=\w+;)/gu,'&amp;');

export function studyExport(format,entries,contexts,date,locale='zh-CN'){
  const ui=createI18n(locale),t=key=>ui.t(key,undefined,messages);
  const tsv=format==='tsv';
  if(!tsv&&(format!=='md'||!/^\d{4}-\d{2}-\d{2}$/u.test(date)))throw new Error(t('invalid'));
  const groups=new Map();
  for(const entry of entries)groups.set(entry.id,[]);
  for(const context of contexts)groups.get(context.entryId)?.push(context);
  const rows=[];
  let count=0,skipped=0;
  for(const entry of entries){
    const group=groups.get(entry.id);
    if(!group.length)continue;
    const reading=pronunciation(entry,t),base=entry.baseMeanings?.join(t('separator'));
    const start=count;
    for(const context of group){
      const text=line(context.sentence),surface=context.selected||context.surface;
      const occurrence=context.targetLanguage||!entry.targetLanguage?context:{...context,targetLanguage:entry.targetLanguage};
      const range=quoteRange(text,surface,occurrence);
      if(!range){skipped++;continue;}
      const before=text.slice(0,range.start),answer=text.slice(range.start,range.end),after=text.slice(range.end);
      const {title,url,domain}=sourceInfo(context.source,t);
      if(tsv){
        const cloze=anki(before)+`{{c1::${anki(answer).replaceAll(':','&#58;')}}}`+anki(after);
        const source=join([title,url,domain&&`context-reader::${domain}`]);
        rows.push([field(cloze),cell(entry.canonical),cell(reading),cell(context.meaning),cell(base),cell(source)].join('\t'));
      }else{
        if(count===start){
          rows.push(`## ${md(entry.canonical)}`);
          const details=join([reading,entry.partOfSpeech,base]);
          if(details)rows.push(md(details));
        }
        const quote=`> ${markdown(before)}**${markdown(answer)}**${markdown(after)}`;
        const source=url?`[${md(title)}](${destination(url)})`:md(title);
        const notes=[context.meaning&&`- ${t('meaning')}${md(context.meaning)}`,source&&`- ${t('source')}${source}`].filter(Boolean);
        rows.push(notes.length?`${quote}\n\n${notes.join('\n')}`:quote);
      }
      count++;
    }
  }
  const text=tsv?'\ufeff'+rows.join('\n'):`---\nsource: context-reader\nexported: ${date}\ncount: ${count}\n---\n\n${rows.join('\n\n')}\n`;
  return {text,count,skipped};
}
