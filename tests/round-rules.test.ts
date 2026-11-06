import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,cleanConfig,createGame,expireDeadline,publicState,type Config,type GameState,type Question,type TeamId} from '../src/shared/engine';

const host={role:'host' as const};
const questions:Question[]=[
 {id:'rule-b1',letter:'ب',text:'ما المنزل الذي يأوي إليه الإنسان؟',answer:'البيت',category:'الحياة اليومية',difficulty:'easy',status:'published',verificationNote:'private editorial note'},
 {id:'rule-b2',letter:'ب',text:'ما الجسم الخشبي الذي يغلق مدخل الغرفة؟',answer:'الباب',category:'الحياة اليومية',difficulty:'medium',status:'published'},
 {id:'rule-b3',letter:'ب',text:'ما المسطح المائي المالح الأصغر من المحيط؟',answer:'البحر',category:'جغرافيا',difficulty:'hard',status:'published'},
 {id:'rule-b4',letter:'ب',text:'ما اسم القمر عندما يكتمل قرصه؟',answer:'البدر',category:'علوم',difficulty:'easy',status:'published'},
 {id:'rule-b5',letter:'ب',text:'ما الحفرة العميقة التي نستخرج منها المياه؟',answer:'البئر',category:'معرفة عامة',difficulty:'medium',status:'published'},
];
let sequence=0;
function act(state:GameState,type:string,payload:any={},now=1000,pool=questions):GameState{
 const next=applyCommand(state,{id:`round-rules-${++sequence}`,type,payload:{questionId:state.current?.id,attemptId:state.current?.attemptId,...payload}},host,pool,now);
 return type==='select'&&next.status==='preQuestion'?applyCommand(next,{id:`round-rules-${++sequence}`,type:'beginQuestion'},host,pool,now+1):next;
}
function selected(config:Partial<Config>={},pool=questions):GameState{
 let state=act(createGame({size:4,timerSeconds:10,...config},pool,1000),'start',{},1000,pool);
 return act(state,'select',{cellId:state.cells[0].id},1000,pool);
}
function answering(team:TeamId='a',config:Partial<Config>={}):GameState{return act(selected(config),'buzz',{team});}
function immutableFailure(state:GameState,fn:()=>unknown){const before=structuredClone(state);assert.throws(fn);assert.deepEqual(state,before);}

test('unseen question history survives replacement, cancellation, next round and JSON reconnection without recycling',()=>{
 let state=selected({automaticVictory:false,targetWins:2});
 const seen=new Set([state.current!.question.id]);
 state=act(state,'replace');assert.ok(!seen.has(state.current!.question.id));seen.add(state.current!.question.id);
 state=act(state,'cancel');
 state=act(state,'select',{cellId:state.cells[1].id});assert.ok(!seen.has(state.current!.question.id));seen.add(state.current!.question.id);
 state=act(state,'declare',{team:'a'});state=act(state,'nextRound');
 state=JSON.parse(JSON.stringify(state));
 state=act(state,'select',{cellId:state.cells[0].id});assert.ok(!seen.has(state.current!.question.id));seen.add(state.current!.question.id);
 state=act(state,'replace');assert.ok(!seen.has(state.current!.question.id));seen.add(state.current!.question.id);
 assert.equal(seen.size,questions.length);assert.deepEqual(new Set(state.usedQuestionIds),seen);
 immutableFailure(state,()=>act(state,'replace'));
 const unclaimed=act(state,'cancel');immutableFailure(unclaimed,()=>act(unclaimed,'select',{cellId:unclaimed.cells[2].id}));
});

test('undo never refunds question history, including legacy snapshots with older history arrays',()=>{
 let state=answering(),first=state.current!.question.id;
 state=act(state,'correct');state=act(state,'select',{cellId:state.cells.find(cell=>!cell.owner)!.id});
 const second=state.current!.question.id;
 assert.notEqual(second,first);
 // Old snapshots included the history; restoring them must still preserve everything already shown.
 (state.undoSnapshot as any).usedQuestionIds=[first];
 (state.undoSnapshot as any).usedQuestionFingerprints=[];
 state=act(state,'undo');assert.equal(state.current!.question.id,first);
 assert.ok(state.usedQuestionIds.includes(second));
 state=act(state,'replace');assert.ok(![first,second].includes(state.current!.question.id));
 assert.equal(new Set(state.usedQuestionIds).size,3);
});

test('a duplicate prompt under a different id cannot reappear after punctuation and Arabic normalization',()=>{
 const first={...questions[0],text:'ما اسم البَيْتِ؟'};
 const duplicate={...first,id:'reimported-same-prompt',text:'  ما اسم البيت ! '};
 const pool=[first,duplicate];let state=selected({},pool);
 immutableFailure(state,()=>act(state,'replace',{},1001,pool));
 assert.equal(state.usedQuestionFingerprints.length,1);
 for(const role of ['participant','display'] as const){const view=publicState(state,role);assert.equal(view.usedQuestionIds,undefined);assert.equal(view.usedQuestionFingerprints,undefined);}
});

test('a correct verdict publishes a persistent sanitized result, and a new question clears it without revealing its answer',()=>{
 let state=answering();const question=structuredClone(state.current!),cellId=question.cellId;
 assert.equal(publicState(state,'display').lastResult,null);
 state=act(state,'correct',{},1200);
 assert.equal(state.status,'selecting');assert.equal(state.current,null);
 assert.equal(state.lastResult!.questionId,question.id);assert.equal(state.lastResult!.cellId,cellId);
 assert.equal(state.lastResult!.question.answer,question.question.answer);assert.equal(state.lastResult!.team,'a');assert.equal(state.lastResult!.answeredAt,1200);
 assert.equal(state.cells.find(cell=>cell.id===cellId)!.owner,'a');
 for(const role of ['participant','display'] as const){
  const view=publicState(state,role);assert.equal(view.lastResult.question.answer,question.question.answer);
  assert.equal(view.lastResult.question.verificationNote,undefined);assert.equal(view.undoSnapshot,undefined);
 }
 const reconnected=JSON.parse(JSON.stringify(state));assert.deepEqual(reconnected.lastResult,state.lastResult);
 state=act(state,'select',{cellId:state.cells.find(cell=>!cell.owner)!.id},1300);
 assert.equal(state.lastResult,null);assert.equal(publicState(state,'display').current.question.answer,undefined);
});

test('correct answers display even when public prompts are hidden, and undo retracts the result in current state',()=>{
 let state=answering('a',{showQuestion:false});const expected=state.current!.question.answer;
 state=act(state,'correct');
 const view=publicState(state,'display');assert.equal(view.lastResult.question.text,'');assert.equal(view.lastResult.question.answer,expected);
 state=act(state,'undo',{},2000);
 assert.equal(state.lastResult,null);assert.equal(state.current!.answerRevealed,false);assert.equal(publicState(state,'participant').current.question.answer,undefined);
 assert.equal(state.cells.filter(cell=>cell.owner).length,0);assert.equal(state.teams[0].correctAnswers,0);
});

test('the winning correct answer remains visible through round completion until the next round',()=>{
 let state=selected({targetWins:2});
 const selectedCell=state.cells.find(cell=>cell.id===state.current!.cellId)!;
 selectedCell.owner=null;
 for(const cell of state.cells)if(cell.col===selectedCell.col&&cell.id!==selectedCell.id)cell.owner='a';
 state=act(state,'buzz',{team:'a'});const expected=state.current!.question.answer;
 state=act(state,'correct');assert.equal(state.status,'roundComplete');
 assert.equal(state.lastResult!.question.answer,expected);assert.equal(publicState(state,'display').lastResult.question.answer,expected);
 state=act(state,'nextRound');assert.equal(state.lastResult,null);assert.equal(state.current,null);
});

test('wrong answers immediately give the other team a fresh timed turn and never expose the answer',()=>{
 for(const first of ['a','b'] as const){
  let state=answering(first,{transferBehavior:'close'});const prior=state.current!,opponent=first==='a'?'b':'a';
  state=act(state,'incorrect',{},2500);
  assert.equal(state.config.transferBehavior,'opponent');assert.equal(state.status,'opponent');
  assert.equal(state.current!.winner!.team,opponent);assert.equal(state.current!.winner!.participantId,'team:'+opponent);
  assert.equal(state.current!.winner!.name,state.teams.find(t=>t.id===opponent)!.name);
  assert.equal(state.current!.winner!.acceptedAt,2500);assert.equal(state.current!.deadline,12500);
  assert.notEqual(state.current!.attemptId,prior.attemptId);assert.deepEqual(state.current!.failedTeams,[first]);
  assert.equal(state.current!.answerRevealed,false);assert.equal(publicState(state,'display').current.question.answer,undefined);
  for(const type of ['correct','incorrect','transfer'])immutableFailure(state,()=>act(state,type,{questionId:prior.id,attemptId:prior.attemptId},2501));
  immutableFailure(state,()=>act(state,'open',{},2501));
  state=act(state,'incorrect',{},3000);assert.equal(state.status,'resolved');assert.equal(state.current!.winner,null);assert.equal(state.current!.deadline,null);
  assert.equal(state.current!.failedTeams.length,2);assert.equal(publicState(state,'display').current.question.answer,state.current!.question.answer);
  assert.equal(expireDeadline(state,999999),state);
 }
 assert.equal(cleanConfig({transferBehavior:'close'}).transferBehavior,'opponent');
});

test('first timeout gives the opponent exactly one full turn, and the second timeout resolves it',()=>{
 const initial=answering();const firstDeadline=initial.current!.deadline!;
 assert.equal(expireDeadline(initial,firstDeadline-1),initial);
 const opponent=expireDeadline(initial,firstDeadline);
 assert.equal(opponent.status,'opponent');assert.equal(opponent.current!.winner!.team,'b');assert.equal(opponent.current!.deadline,firstDeadline+10000);
 assert.equal(expireDeadline(opponent,firstDeadline+9999),opponent);
 const resolved=expireDeadline(opponent,firstDeadline+10000);
 assert.equal(resolved.status,'resolved');assert.deepEqual(resolved.current!.failedTeams,['a','b']);assert.equal(resolved.current!.winner,null);assert.equal(resolved.current!.answerRevealed,true);
 assert.equal(expireDeadline(resolved,999999),resolved);
});

test('pause preserves automatic opponent time and untimed play still transfers without a countdown',()=>{
 let state=act(answering(),'incorrect',{},2000);state=act(state,'pause',{},5000);
 assert.equal(state.pauseRemaining,7000);assert.equal(state.current!.deadline,null);assert.equal(expireDeadline(state,999999),state);
 state=act(state,'resume',{},100000);assert.equal(state.current!.deadline,107000);assert.equal(state.current!.winner!.team,'b');
 let untimed=answering('a',{timerSeconds:0});untimed=act(untimed,'incorrect',{},2000);
 assert.equal(untimed.current!.winner!.team,'b');assert.equal(untimed.current!.deadline,null);assert.equal(expireDeadline(untimed,999999),untimed);
});

test('legacy waiting opponent turns migrate once, with paused rooms resuming their full remaining turn',()=>{
 const legacy:any=answering();legacy.status='opponent';legacy.current.failedTeams=['a'];legacy.current.winner=null;legacy.current.deadline=null;
 delete legacy.usedQuestionFingerprints;delete legacy.lastResult;
 const before=structuredClone(legacy),upgraded=expireDeadline(legacy,5000);
 assert.deepEqual(legacy,before);assert.equal(upgraded.current!.winner!.team,'b');assert.equal(upgraded.current!.deadline,15000);
 assert.equal(expireDeadline(upgraded,5001),upgraded);
 const paused=structuredClone(legacy);paused.paused=true;paused.pauseRemaining=null;
 const pausedUpgrade=expireDeadline(paused,6000);
 assert.equal(pausedUpgrade.paused,true);assert.equal(pausedUpgrade.current!.winner!.team,'b');assert.equal(pausedUpgrade.current!.deadline,null);assert.equal(pausedUpgrade.pauseRemaining,10000);
 const resumed=act(pausedUpgrade,'resume',{},20000);assert.equal(resumed.current!.deadline,30000);
 const finished=structuredClone(legacy);finished.current.failedTeams=['a','b'];assert.equal(expireDeadline(finished,5000),finished);
});
