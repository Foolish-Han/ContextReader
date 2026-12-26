import {DEFAULTS,validateEndpoint} from './core.mjs';
import {languagePair,normalizeUiLocale} from './languages.mjs';

export const PRESETS=Object.freeze([
  ['openai','OpenAI','https://api.openai.com/v1','responses','gpt-4.1-mini','https://platform.openai.com/api-keys'],
  ['gemini','Google Gemini','https://generativelanguage.googleapis.com/v1beta','gemini','gemini-2.5-flash','https://aistudio.google.com/apikey'],
  ['anthropic','Anthropic Claude','https://api.anthropic.com/v1','anthropic','claude-sonnet-4-5','https://console.anthropic.com/settings/keys'],
  ['openrouter','OpenRouter','https://openrouter.ai/api/v1','chat','openrouter/auto','https://openrouter.ai/settings/keys'],
  ['deepseek','DeepSeek','https://api.deepseek.com','chat','deepseek-flash','https://platform.deepseek.com/api_keys'],
  ['siliconflow','硅基流动 SiliconFlow','https://api.siliconflow.cn/v1','chat','Qwen/Qwen3-8B','https://cloud.siliconflow.cn/account/ak'],
  ['qwen','阿里云百炼 Qwen','https://dashscope.aliyuncs.com/compatible-mode/v1','chat','qwen-plus','https://bailian.console.aliyun.com/'],
  ['kimi','Moonshot Kimi','https://api.moonshot.cn/v1','chat','kimi-k2.5','https://platform.moonshot.cn/console/api-keys'],
  ['glm','智谱 GLM','https://open.bigmodel.cn/api/paas/v4','chat','glm-4-flash','https://open.bigmodel.cn/usercenter/apikeys'],
  ['groq','Groq','https://api.groq.com/openai/v1','chat','llama-3.3-70b-versatile','https://console.groq.com/keys'],
  ['ollama','Ollama','http://localhost:11434/v1','chat','qwen2.5:14b'],
  ['lm-studio','LM Studio','http://localhost:1234/v1','chat','本机加载的模型 ID'],
  ['custom','自定义服务','','chat','服务提供的模型 ID'],
].map(([id,name,baseUrl,protocol,hint,keyUrl])=>Object.freeze({id,name,baseUrl,protocol,hint,keyUrl})));
export const OPENROUTER=PRESETS.find(p=>p.id==='openrouter');
export const PROTOCOLS={responses:'OpenAI Responses',chat:'Chat Completions',gemini:'Gemini REST',anthropic:'Claude Messages'};

// Keep URL parsing, credential binding and transport on the same canonical origin.
export function modelEndpoint(value){
  let url;
  try{url=new URL(value);}catch{throw new Error('请填写完整的模型服务地址。');}
  if(url.hostname==='models.github.ai')throw new Error('GitHub Models 已于 2026-07-30 下线，请改用 OpenRouter、Azure AI Foundry 或其他服务。');
  return validateEndpoint(url.href);
}
const text=value=>typeof value==='string'?value.trim():'';
export function providerSettings(raw={}){
  const cfg={...DEFAULTS,...raw};
  const preset=PRESETS.find(p=>p.id===raw.preset)||PRESETS.find(p=>p.baseUrl===cfg.baseUrl);
  const protocol=typeof cfg.protocol==='string'&&Object.hasOwn(PROTOCOLS,cfg.protocol)?cfg.protocol:DEFAULTS.protocol;
  return {
    mode:cfg.mode==='api'?'api':DEFAULTS.mode,preset:preset?.id||'custom',baseUrl:text(cfg.baseUrl),
    protocol,model:text(cfg.model),learnModel:text(cfg.learnModel),
    oauthModel:text(cfg.oauthModel),oauthLearnModel:text(cfg.oauthLearnModel),oauthProfileId:text(cfg.oauthProfileId),
    rememberKey:cfg.rememberKey===true,apiKeyId:text(cfg.apiKeyId),apiKeyOrigin:text(cfg.apiKeyOrigin),
    ...languagePair(cfg),uiLocale:normalizeUiLocale(cfg.uiLocale),
  };
}
