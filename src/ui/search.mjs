import {keyOf,norm,exampleTarget,exampleNative} from '../shared/core.mjs';
import {createI18n} from '../shared/i18n.mjs';

const labels={
 form:['匹配词形','Word form'],meaning:['匹配释义','Meaning'],reading:['匹配读音','Pronunciation'],
 part:['匹配拆解','Word part'],context:['匹配语境','Context'],collocation:['匹配搭配','Collocation'],
 image:['匹配意象','Imagery'],sentence:['匹配原句','Sentence'],original:['匹配原文','Original text'],
 usage:['匹配用法','Usage'],memory:['匹配记忆','Memory aid'],register:['匹配语域','Register'],
 example:['匹配例句','Example'],candidate:['匹配候选','Suggested expression'],
};

// Search only reader-facing knowledge, never JSON keys, IDs, timestamps or URLs.
// A direct expression match should remain above incidental matches in history.
export function searchKnowledge(snapshot,view,query,locale='zh-CN'){
 const needle=keyOf(query),contexts=new Map(),ui=needle&&createI18n(locale);
 if(needle&&view==='entries')for(const context of snapshot.contexts){const group=contexts.get(context.entryId)||[];group.push(context);contexts.set(context.entryId,group);}
 const match=(item)=>{
  if(!needle)return {score:0};
  let best=null;
  const check=(value,score,label='',target=false,exactScore=score)=>{
   if(typeof value!=='string')return;const normalized=keyOf(value),at=normalized.indexOf(needle);if(at<0)return;
   const rank=normalized===needle?exactScore:score;
   if(!best||rank<best.score){
    best={score:rank,label,text:value};
    if(target)best.target=true;
   }
  };
  if(view==='entries'){
   check(item.canonical,2,'',false,0);
   if(keyOf(item.canonical).startsWith(needle)&&keyOf(item.canonical)!==needle)check(item.canonical,1);
   for(const alias of item.aliases||[])check(alias,3,'form',true,1);
   for(const meaning of item.baseMeanings||[])check(meaning,4);
   check(item.note,5,'meaning');
   check(item.reading,5,'reading',true);check(item.romanization,5,'reading',true);
   for(const part of item.components||[]){check(part.word,6,'part',true);check(part.meaning,6,'part');}
   for(const context of contexts.get(item.id)||[]){
    check(context.meaning,7,'context');check(context.explanation,7,'context');
    check(context.l2Gloss,7,'context',true);check(context.collocationFrame,7,'collocation',true);check(context.coreBridge,7,'image');
    check(context.sentence,8,'sentence',true);check(context.context,8,'original',true);
   }
   check(item.learning?.usage,9,'usage');check(item.learning?.memory,9,'memory');
   check(item.learning?.registerContrast,9,'register');
   for(const example of item.learning?.examples||[]){check(exampleTarget(example),9,'example',true);check(exampleNative(example),9,'example');}
  }else{
   check(item.text,1,'original',true,0);check(item.meaning,2);check(item.explanation,3,'meaning');check(item.context,4,'original',true);
   for(const candidate of item.candidates||[]){check(candidate.canonical,5,'candidate',true);check(candidate.meaning,5,'candidate');}
  }
  if(best?.label)best.label=ui.t(best.label,undefined,labels);
  return best;
 };
 return (view==='entries'?snapshot.entries:snapshot.snippets).map(item=>({item,match:match(item)})).filter(result=>result.match).sort((a,b)=>a.match.score-b.match.score||String(b.item.updatedAt||b.item.createdAt||'').localeCompare(String(a.item.updatedAt||a.item.createdAt||'')));
}

export function matchExcerpt(value,query){
 const text=norm(value),at=keyOf(text).indexOf(keyOf(query));if(at<0)return text.slice(0,140);
 const start=Math.max(0,at-45),end=Math.min(text.length,at+norm(query).length+75);
 return (start?'…':'')+text.slice(start,end)+(end<text.length?'…':'');
}
