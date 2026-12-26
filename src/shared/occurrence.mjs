import {matchesTargetScript} from './languages.mjs';
import {literalRanges,locateOccurrence,norm,normalizeMap} from './text.mjs';

// Saved edges belong to the paragraph, not necessarily to the displayed sentence.
// Only records without edges can fall back to a unique whole form in the sentence.
export function quoteRange(text,surface,occurrence){
  if(!text||!surface)return null;
  const targetLanguage=occurrence?.targetLanguage;
  if(!occurrence?.before&&!occurrence?.after){
    const ranges=literalRanges(text,surface,{targetLanguage});
    return ranges.length===1?ranges[0]:null;
  }
  const sentence=norm(text),context=norm(occurrence.context)||sentence;
  const anchor=locateOccurrence(context,{context,selected:occurrence.selected||surface,before:occurrence.before,after:occurrence.after});
  if(!anchor)return null;
  // Older selections in continuous scripts can predate the language field.
  const whole=!!targetLanguage||!matchesTargetScript(surface,'ja');
  if(!literalRanges(context,surface,{targetLanguage,whole}).some(r=>r.start===anchor.start&&r.end===anchor.end))return null;
  // Exactly one copy of this sentence must cover the selection.
  const at=context.indexOf(sentence,Math.max(0,anchor.end-sentence.length));
  if(at<0||at!==context.lastIndexOf(sentence,anchor.start))return null;
  const start=anchor.start-at,end=anchor.end-at;
  if(text===sentence)return {start,end};
  const map=normalizeMap(text);
  return {start:map.starts[start],end:map.ends[end-1]};
}
