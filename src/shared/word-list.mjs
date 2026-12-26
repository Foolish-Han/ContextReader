import {entryIdentityKey,matchesTargetScript,norm,TARGET_LANGUAGES} from './languages.mjs';
import {ENTRY_STAGES} from './text.mjs';

// Read one logical record at a time. A quoted CSV/TSV field may contain
// delimiters, doubled quotes and newlines; a plain phrase needs no quoting.
function* records(text){
  let separator='',html=false;
  for(let start=0;start<text.length;){
    let end=text.indexOf('\n',start);
    if(end<0)end=text.length;
    let offset=start;
    const line=text.slice(start,end);
    start=end+1;
    if(!line.trim()||/^\s*#+\s/u.test(line))continue;
    const directive=line.match(/^#([\w -]+):\s*(.*)$/u);
    if(directive){
      if(directive[1]==='separator'){
        const name=directive[2].trim().toLowerCase();
        separator=name==='tab'?'\t':name==='comma'?',':name==='semicolon'?';':'';
      }
      if(directive[1]==='html')html=directive[2].trim()==='true';
      continue;
    }
    const bullet=line.match(/^\s*[-*+]\s+(.+)$/u);
    if(bullet){
      const item=bullet[1],at=item.search(/[:：]/u);
      yield at<0?[item]:[item.slice(0,at),item.slice(at+1)];
      continue;
    }
    const delimiter=separator||(line.includes('\t')?'\t':',');
    const fields=[];
    while(offset<=end){
      let value='';
      if(text[offset]==='"'){
        offset++;
        for(;;){
          const quote=text.indexOf('"',offset);
          if(quote<0)throw new Error('词单中的引号没有正确闭合。');
          value+=text.slice(offset,quote);offset=quote+1;
          if(text[offset]!=='"')break;
          value+='"';offset++;
        }
        if(offset>end){end=text.indexOf('\n',offset);if(end<0)end=text.length;start=end+1;}
        while(text[offset]===' ')offset++;
        if(offset<end&&text[offset]!==delimiter)throw new Error('词单中的引号没有正确闭合。');
      }else{
        const from=offset;
        while(offset<end&&text[offset]!==delimiter)offset++;
        value=text.slice(from,offset);
      }
      if(fields.length<3)fields.push(html?value.replace(/<[^<>]*>/gu,' ').replaceAll('&nbsp;',' '):value);
      offset++;
    }
    yield fields;
  }
}

export function parseWordList({text,targetLanguage,stage='active'}){
  if(!TARGET_LANGUAGES.includes(targetLanguage)||!ENTRY_STAGES.includes(stage))throw new Error('请选择词单语言和初始阶段。');
  if(typeof text!=='string'||!text.trim())throw new Error('请先选择文件或粘贴词单。');
  const rows=new Map();let count=0;
  for(const fields of records(text.replace(/^\ufeff/u,'').replace(/\r\n?/gu,'\n'))){
    const [canonical,meaning='',sentence='']=fields.map(norm);
    if(!count&&/^(?:word|term|front|expression|单词|词条|表达)$/iu.test(canonical)&&/^(?:meaning|definition|back|translation|释义|简明释义|翻译)$/iu.test(meaning))continue;
    if(!canonical||!matchesTargetScript(canonical,targetLanguage))throw new Error('词条为空或与所选语言不符，请检查词单。');
    if(canonical.length>160||meaning.length>400||sentence.length>2200)throw new Error('词条、释义和原句分别最多为 160、400 和 2200 个字符。');
    if(++count>5000)throw new Error('一次最多导入 5,000 条，请拆分词单。');
    const key=entryIdentityKey(canonical,targetLanguage),existing=rows.get(key);
    if(existing){existing.meaning||=meaning;existing.sentence||=sentence;}
    else rows.set(key,{canonical,meaning,sentence});
  }
  if(!count)throw new Error('请先选择文件或粘贴词单。');
  return {rows,count,stage};
}
