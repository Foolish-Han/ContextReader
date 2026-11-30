import {amber,amberDark,teal,tealDark,indigo,indigoDark,sand,sandDark,orange,orangeDark,red,redDark} from '@radix-ui/colors';

// Opaque colors keep page ink legible regardless of the site's own theme.
// The underline carries meaning even when colors are hard to distinguish.
const palette=(background,ink,underline)=>({background,ink,underline});
const themes=(light,dark)=>({...light,light,dark});
export const markTypes={
 passage:{label:'已解句段',sample:'a saved sentence',line:'solid',thickness:'1.5px',priority:0,
  ...themes(palette(teal.teal3,teal.teal12,teal.teal9),palette(tealDark.teal3,tealDark.teal12,tealDark.teal9))},
 known:{label:'已收录单词',sample:'word',line:'solid',thickness:'1.5px',priority:1,
  ...themes(palette(amber.amber3,amber.amber12,amber.amber10),palette(amberDark.amber3,amberDark.amber12,amberDark.amber9))},
 phrase:{label:'短语与复合词',sample:'full expression',line:'double',thickness:'2px',priority:2,
  ...themes(palette(indigo.indigo3,indigo.indigo12,indigo.indigo9),palette(indigoDark.indigo3,indigoDark.indigo12,indigoDark.indigo9))},
 overlap:{label:'重叠表达',sample:'nested word',line:'double',thickness:'2px',priority:3,
  ...themes(palette(amber.amber4,amber.amber12,indigo.indigo9),palette(amberDark.amber4,amberDark.amber12,indigoDark.indigo9))},
 pending:{label:'排队或生成中',sample:'generating',line:'dotted',thickness:'2px',priority:4,
  ...themes(palette(sand.sand4,sand.sand12,sand.sand10),palette(sandDark.sand4,sandDark.sand12,sandDark.sand10))},
 suggestion:{label:'建议补全范围',sample:'full expression',line:'dashed',thickness:'2px',priority:5,
  ...themes(palette(orange.orange3,orange.orange12,orange.orange9),palette(orangeDark.orange3,orangeDark.orange12,orangeDark.orange9))},
 confirm:{label:'待确认，尚未收录',sample:'selected',line:'double',thickness:'2px',priority:6,
  ...themes(palette(orange.orange5,orange.orange12,orange.orange10),palette(orangeDark.orange5,orangeDark.orange12,orangeDark.orange10))},
 attention:{label:'失败或中断，需处理',sample:'needs attention',line:'wavy',thickness:'2px',priority:6,
  ...themes(palette(red.red3,red.red12,red.red9),palette(redDark.red3,redDark.red12,redDark.red9))},
};
export const markPalette=(kind,dark=false)=>markTypes[kind][dark?'dark':'light'];
export function markStyle(kind,dark=false){
 const m=markTypes[kind],p=markPalette(kind,dark);
 return `background-color:${p.background};color:${p.ink};text-decoration:underline ${m.line} ${p.underline} ${m.thickness};text-underline-offset:2px;text-decoration-skip-ink:none;text-shadow:none;`;
}
export const taskMark=state=>state==='confirm'?'confirm':['queued','preparing','running'].includes(state)?'pending':'attention';
