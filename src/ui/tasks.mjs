import {escapeHtml as e} from '../shared/core.mjs';
import {translator} from './locale.mjs';

const t=translator({
 queued:['已排队','Queued'],preparing:['即将开始','Starting…'],running:['正在解释','Explaining…'],learnRunning:['正在补充资料','Adding study notes…'],
 confirm:['等待确认表达','Confirm selection'],done:['解释已保存','Explanation saved'],learnDone:['资料已保存','Study notes saved'],
 failed:['生成没有完成','Couldn’t finish'],blocked:['需要检查连接','Check connection'],interrupted:['生成中断，结果未确认','Interrupted before confirmation'],
 save_failed:['已生成，尚未保存','Ready to save'],canceled:['已取消','Canceled'],
 pendingNotes:['解释已保存，资料补充中','Explanation saved. Adding study notes…'],
 checkNotes:['解释已保存，资料待处理','Explanation saved. Check study notes.'],
 quick:['{count} 项待解释',{one:'{count} explanation pending',other:'{count} explanations pending'}],
 learning:['{count} 项补资料','{count} adding notes'],attention:['{count} 项待处理',{one:'{count} needs attention',other:'{count} need attention'}],
 separator:['，',', '],idle:['暂时没有进行中的任务','No active tasks'],
 resave:['重新保存','Save again'],resubmit:['重新提交','Resubmit'],retryTask:['重试此任务','Retry task'],connection:['连接设置','Connection settings'],
 cancelTask:['取消任务','Cancel task'],saveNotes:['重新保存资料','Save notes again'],retryNotes:['重试学习资料','Retry study notes'],cancelNotes:['取消补资料','Cancel study notes'],
});
export const liveStates=new Set(['queued','preparing','running']);
export const needsAction=new Set(['confirm','failed','blocked','interrupted','save_failed']);
export function taskLabel(task){
 if(task.state==='done'&&task.learning){
  if(liveStates.has(task.learning.state))return t('pendingNotes');
  if(needsAction.has(task.learning.state))return t('checkNotes');
 }
 if(task.kind==='learn'&&task.state==='running')return t('learnRunning');
 if(task.kind==='learn'&&task.state==='done')return t('learnDone');
 return t(task.state);
}
export function taskGroup(task){
 if(liveStates.has(task.state)||(task.state==='done'&&liveStates.has(task.learning?.state)))return 'active';
 if(needsAction.has(task.state)||(task.state==='done'&&needsAction.has(task.learning?.state)))return 'attention';
 return 'done';
}
export function taskSummary(tasks){
 const notes=new Set();let quick=0,attention=0;
 for(const task of tasks){
  if(liveStates.has(task.state)){
   if(task.kind==='quick')quick++;
   else if(task.kind==='learn')notes.add(task.id);
  }
  if(liveStates.has(task.learning?.state))notes.add(task.learning.id);
  if(taskGroup(task)==='attention')attention++;
 }
 const learning=notes.size;
 const text=[quick&&t('quick',{count:quick}),learning&&t('learning',{count:learning}),attention&&t('attention',{count:attention})].filter(Boolean).join(t('separator'));
 return {quick,learning,attention,text:text||t('idle')};
}
export function taskActions(task){
 const id=e(task.id);let html='';
 if(['failed','blocked','interrupted','save_failed','canceled'].includes(task.state))html+=`<button type="button" class="button ${task.state==='save_failed'?'primary':'secondary'}" data-task-retry="${id}">${t(task.state==='save_failed'?'resave':task.state==='canceled'?'resubmit':'retryTask')}</button>`;
 if(task.state==='blocked')html+=`<button type="button" class="text-button" data-task-settings>${t('connection')}</button>`;
 if(liveStates.has(task.state)||needsAction.has(task.state))html+=`<button type="button" class="text-button" data-task-cancel="${id}">${t('cancelTask')}</button>`;
 if(task.state==='done'&&task.learning&&needsAction.has(task.learning.state))html+=`<button type="button" class="button secondary" data-task-retry="${e(task.learning.id)}">${t(task.learning.state==='save_failed'?'saveNotes':'retryNotes')}</button>`;
 if(task.state==='done'&&liveStates.has(task.learning?.state))html+=`<button type="button" class="text-button" data-task-cancel="${e(task.learning.id)}">${t('cancelNotes')}</button>`;
 return html;
}
