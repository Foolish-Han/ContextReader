import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {isNoveltyVoice,selectSpeechVoice,speechRateFor} from '../src/shared/speech.mjs';
import {speakExpression} from '../src/ui/client.mjs';

const voice=(name,lang='en-US',localService=true,overrides={})=>({name,lang,localService,...overrides});
const noveltyNames=['Albert','Bad News','Bahh','Bells','Boing','Bubbles','Cellos','Good News','Jester','Organ','Superstar',
 'Trinoids','Whisper','Wobble','Zarvox','Fred','Junior','Kathy','Ralph','Eddy','Flo','Grandma','Grandpa',
 'Reed','Rocko','Sandy','Shelley','eSpeak'];
const macVoices=[
 ...noveltyNames.map(name=>voice(name)),
 voice('Daniel','en-GB'),voice('Serena','en_GB'),voice('Samantha','en_US'),
 voice('Google US English','en-US',false),voice('Google UK English Female','en-GB',false),
 voice('Google UK English Male','en-GB',false),
];

test('novelty names match only complete base names regardless of case',()=>{
 for(const name of noveltyNames){
  assert.ok(isNoveltyVoice(voice(name)));
  assert.ok(isNoveltyVoice(voice(name.toUpperCase()+' (English (US))')));
 }
 for(const name of ['AlBeRt(Novelty)','Good News Voice','eSpeak English'])assert.ok(isNoveltyVoice(voice(name)));
 for(const name of ['Albertina','Fredrick','Bellsworth','Whispering','Samantha'])assert.ok(!isNoveltyVoice(voice(name)));
 assert.equal(selectSpeechVoice(macVoices.slice(0,noveltyNames.length),'en-US'),null);
 assert.equal(selectSpeechVoice([],'en'),null);
});
test('macOS Chrome picks the Google voices online and human voices offline for each accent',()=>{
 assert.equal(selectSpeechVoice(macVoices,'en_US').name,'Google US English');
 assert.equal(selectSpeechVoice(macVoices,'en-GB').name,'Google UK English Female');
 assert.equal(selectSpeechVoice(macVoices,'en-US',{localOnly:true}).name,'Samantha');
 assert.equal(selectSpeechVoice(macVoices,'en-US',{online:false}).name,'Samantha');
 assert.equal(selectSpeechVoice(macVoices,'en-GB',{localOnly:true}).name,'Daniel');
 assert.equal(selectSpeechVoice(macVoices,'en-GB',{online:false}).name,'Daniel');
});
test('Windows natural voices win with Zira and Hazel as local alternatives',()=>{
 const voices=[
  voice('Microsoft Hazel - English (United Kingdom)','en-GB'),voice('Microsoft Zira - English (United States)'),
  voice('Microsoft Aria Online (Natural) - English (United States)','en-US',false),
  voice('Microsoft Sonia Online (Natural) - English (United Kingdom)','en-GB',false),
 ];
 assert.match(selectSpeechVoice(voices,'en-US').name,/Aria/);
 assert.match(selectSpeechVoice(voices,'en-GB').name,/Sonia/);
 assert.match(selectSpeechVoice(voices,'en-US',{localOnly:true}).name,/Zira/);
 assert.match(selectSpeechVoice(voices,'en-GB',{online:false}).name,/Hazel/);
 const neural=[voice('Microsoft Jenny - English','en-US',false),voice('TTS (Neural)','en-GB',false)];
 assert.equal(selectSpeechVoice([...voices.slice(0,2),...neural],'en-US'),neural[0]);
 assert.equal(selectSpeechVoice([...voices.slice(0,2),...neural],'en-GB'),neural[1]);
});
test('enhanced, premium, and Siri voices beat compact voices even when compact is the default',()=>{
 const us=voice('Samantha (Compact)','en-US',true,{default:true}),gb=voice('Serena (Compact)','en-GB',true,{default:true});
 for(const name of ['Samantha (Enhanced)','Ava (Premium)','Siri (Voice 2)']){
  const improved=voice(name);
  assert.equal(selectSpeechVoice([us,improved],'en-US',{localOnly:true}),improved);
 }
 const premium=voice('Daniel (Premium)','en-GB');
 assert.equal(selectSpeechVoice([gb,premium],'en-GB',{localOnly:true}),premium);
});
test('the requested accent outranks quality, with a fallback only among eligible English voices',()=>{
 const us=voice('Google US English','en-US',false,{default:true}),gb=voice('Fixture UK','en_GB');
 const au=voice('Fixture AU','en-AU'),fr=voice('Fixture FR','fr-FR',true,{default:true});
 assert.equal(selectSpeechVoice([us,gb,fr],'EN_gb'),gb);
 assert.equal(selectSpeechVoice([us,gb,fr],'en'),us);
 assert.equal(selectSpeechVoice([us,au,fr],'en-GB'),us);
 assert.equal(selectSpeechVoice([us,au,fr],'en-US',{online:false}),au);
 assert.equal(selectSpeechVoice([voice('Albert'),fr],'en-US'),null);
});
test('equally ranked clean voices prefer default, then local service, then input order',()=>{
 const local=voice('Fixture local'),remote=voice('Fixture network','en-US',false);
 const preferred={...remote,default:true};
 assert.equal(selectSpeechVoice([remote,local],'en-US'),local);
 assert.equal(selectSpeechVoice([local,preferred],'en-US'),preferred);
 assert.equal(selectSpeechVoice([local,voice('Another local')],'en-US'),local);
});
test('speech rate slows words and phrases of up to three whitespace-separated tokens',()=>{
 for(const text of ['agnostic','domain-agnostic','  rolling\t out  ','boil\n down to',''])assert.equal(speechRateFor(text),0.94);
 assert.equal(speechRateFor('rolling out of control'),0.98);
});

test('non-English playback never falls back to English; Chinese variants share script preferences',()=>{
 const japanese=voice('Kyoko','ja-JP'),hk=voice('Sinji','zh-HK'),cn=voice('Google 中文','zh-CN',false),tw=voice('Meijia','zh-TW');
 assert.equal(selectSpeechVoice(macVoices,'ja-JP'),null);assert.equal(selectSpeechVoice(macVoices,'fr'),null);
 assert.equal(selectSpeechVoice([...macVoices,japanese],'ja'),japanese);
 assert.equal(selectSpeechVoice([hk,cn],'zh-TW'),hk);assert.equal(selectSpeechVoice([tw],'zh-CN'),tw);
 assert.equal(selectSpeechVoice([cn,...macVoices],'zh-CN',{localOnly:true}),null);
 assert.equal(speechRateFor('彼女は毎日新しい日本語を勉強しています。','ja-JP'),0.98);
 assert.equal(speechRateFor('我们在真实语境中自然习得语言。','zh'),0.98);
 assert.equal(speechRateFor('「勉強」','ja'),0.94);assert.equal(speechRateFor('语境','zh-CN'),0.94);
});

function speechFixture(t,initialVoices=[]){
 t.mock.timers.enable({apis:['setTimeout']});
 const {window}=new JSDOM('<button id="us"></button><button id="gb"></button><p id="live-status"></p>');
 globalThis.window=window;globalThis.document=window.document;
 const synthesis=new EventTarget(),played=[];
 let voices=initialVoices,current;
 synthesis.getVoices=()=>voices;
 synthesis.speak=utterance=>{current=utterance;played.push(utterance);};
 synthesis.cancel=t.mock.fn(()=>{
  const canceled=current;current=null;
  canceled?.onerror?.({error:'canceled'});
 });
 t.mock.method(synthesis,'removeEventListener');
 window.speechSynthesis=synthesis;
 window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
 t.after(async()=>{
  const active=window.document.querySelector('button[aria-pressed="true"]');
  if(active)await speakExpression('','en-US',active);
  window.close();delete globalThis.window;delete globalThis.document;
 });
 return {
  synthesis,played,us:document.querySelector('#us'),gb:document.querySelector('#gb'),status:document.querySelector('#live-status'),
  setVoices(next){voices=next;synthesis.dispatchEvent(new Event('voiceschanged'));},
 };
}

test('a newer click supersedes an empty voice-list wait, and clicking the active button stops it',async t=>{
 const {synthesis,played,us,gb,status,setVoices}=speechFixture(t);
 const first=speakExpression('roll','en-US',us);
 const second=speakExpression('rolling out','en-GB',gb);
 assert.equal(us.getAttribute('aria-pressed'),'false');
 assert.equal(gb.getAttribute('aria-pressed'),'true');
 assert.equal(played.length,0);
 setVoices(macVoices);
 await first;
 assert.deepEqual(played.map(u=>[u.text,u.lang,u.voice.name,u.rate]),[['rolling out','en-GB','Google UK English Female',0.94]]);
 assert.equal(synthesis.removeEventListener.mock.callCount(),2);
 await speakExpression('rolling out','en-GB',gb);
 t.mock.timers.tick(1200);
 await second;
 assert.equal(played.length,1);
 assert.equal(gb.classList.contains('is-speaking'),false);
 assert.equal(gb.getAttribute('aria-pressed'),'false');
 assert.equal(status.textContent,'');
});
test('the empty voice wait times out after 220 ms and can use the browser default',async t=>{
 const {synthesis,played,us}=speechFixture(t);
 const speaking=speakExpression('still waiting','en',us);
 t.mock.timers.tick(219);
 assert.equal(played.length,0);
 t.mock.timers.tick(1);
 await Promise.resolve();
 assert.equal(synthesis.removeEventListener.mock.callCount(),1);
 assert.deepEqual(played.map(u=>[u.lang,u.voice]),[['en-US',undefined]]);
 played[0].onend();
 await speaking;
 assert.equal(us.getAttribute('aria-pressed'),'false');
});
test('a known novelty-only voice list cannot fall through to a novelty default',async t=>{
 const {played,us,status}=speechFixture(t,[voice('Albert','en-US',true,{default:true})]);
 await speakExpression('roll','en-US',us);
 assert.equal(played.length,0);
 assert.equal(us.getAttribute('aria-pressed'),'false');
 assert.equal(status.textContent,'此设备没有可播放的发音。');
});
for(const trigger of ['error','watchdog']){
 test('remote speech falls back to the local accent once after '+trigger,async t=>{
  const {synthesis,played,us,status}=speechFixture(t,macVoices);
  const speaking=speakExpression('rolling out of control','en-US',us);
  assert.equal(played[0].voice.name,'Google US English');
  if(trigger==='error'){
   played[0].onstart();
   t.mock.timers.tick(1200);
   await Promise.resolve();
   assert.equal(played.length,1,'onstart clears the watchdog');
   played[0].onerror({error:'network'});
  }else{
   t.mock.timers.tick(1199);
   assert.equal(played.length,1);
   t.mock.timers.tick(1);
  }
  await Promise.resolve();
  assert.equal(synthesis.cancel.mock.callCount(),2);
  assert.deepEqual(played.map(u=>[u.voice.name,u.lang,u.rate]),[
   ['Google US English','en-US',0.98],['Samantha','en-US',0.98],
  ]);
  assert.equal(status.textContent,'');
  if(trigger==='error')played[1].onend();
  else played[1].onerror({error:'synthesis-failed'});
  await speaking;
  t.mock.timers.tick(1200);
  assert.equal(played.length,2);
  assert.equal(us.getAttribute('aria-pressed'),'false');
  assert.equal(status.textContent,trigger==='error'?'':'此设备没有可播放的发音。');
 });
}
