import {expressionKind} from './core.mjs';

// Both hosts send the role, not a translated label: an open card can change
// interface language without re-matching the article or reloading its data.
export function layerMetadata({kind,entry,task,passage}){
  if(entry)return {kind,badge:expressionKind(entry),label:entry.canonical,targetLanguage:entry.targetLanguage};
  if(task)return {kind,badge:kind==='pending'?'generating':kind==='attention'?'attention':'confirm',label:task.request.selected,targetLanguage:task.targetLanguage};
  const text=passage.request.selected;
  return {kind,badge:'passage',label:text.length>24?text.slice(0,23).trimEnd()+'…':text,targetLanguage:passage.targetLanguage};
}
