import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,createGame,publicState,type Actor,type Config,type GameState,type Question} from '../src/shared/engine';

const host:Actor={role:'host'};
const playerA:Actor={role:'participant',participantId:'a-1',name:'أحمد',team:'a'};
const playerB:Actor={role:'participant',participantId:'b-1',name:'بدر',team:'b'};
const question=(id:string,answer:string,category:string,difficulty:string):Question=>({
 id,letter:'ب',text:`ما الإجابة الصحيحة لسؤال الاختبار ${id}؟`,answer,category,difficulty,status:'published',hint:`جملة تقرّب جواب ${id}`
});
const bank:Question[]=[
 question('q1','البرق','علوم','medium'),question('q2','البلورة','علوم','hard'),
 question('q3','براقش','أمثال شعبية','medium'),question('q4','البكرة','ألغاز','hard'),
 question('q5','الباب','الحياة اليومية','medium'),question('q6','البحر','جغرافيا','hard'),
];
let sequence=0;
function act(s:GameState,type:string,payload:Record<string,unknown>={},actor:Actor=host,pool=bank):GameState{
 const context={round:s.round,cellId:s.current?.cellId??s.preSelectedCellId,...(s.current?{questionId:s.current.id,attemptId:s.current.attemptId}:{})};
 return applyCommand(s,{id:`help-${++sequence}`,type,payload:{...context,...payload}},actor,pool,1000);
}
function selected(config:Partial<Config>={}):GameState{
 const s=act(createGame({size:4,...config},bank,1000),'start');
 return act(s,'select',{cellId:s.cells[0].id});
}
function failsUnchanged(s:GameState,fn:()=>unknown){const original=structuredClone(s);assert.throws(fn);assert.deepEqual(s,original);}

test('selecting a cell shows the question and opens the buzzers in one step',()=>{
 const s=selected();
 assert.equal(s.status,'buzzing');assert.equal(s.current!.cellId,s.cells[0].id);assert.equal(s.current!.deadline,null);
 assert.equal(s.usedQuestionIds.length,1);assert.equal(s.preSelectedCellId,null);
 assert.equal(publicState(s,'participant').current.question.text,'');
 assert.equal(publicState(s,'participant').current.question.answer,undefined);
 assert.notEqual(publicState(s,'display').current.question.text,'');
});

test('either team can request help before the first buzz and only its own credit is reserved',()=>{
 const s=selected();failsUnchanged(s,()=>act(s,'requestCategoryHelp',{team:'b'},playerA));
 failsUnchanged(s,()=>act(s,'requestCategoryHelp',{}, {role:'participant',team:'a'}));
 failsUnchanged(s,()=>act(s,'requestCategoryHelp',{},host));
 failsUnchanged(s,()=>act(s,'requestCategoryHelp',{cellId:'old'},playerA));
 failsUnchanged(s,()=>act(s,'requestCategoryHelp',{round:2},playerA));
 const pending=act(s,'requestCategoryHelp',{},playerA);
 assert.equal(pending.categoryHelp.pending?.team,'a');assert.equal(pending.categoryHelp.pending?.cellId,s.current!.cellId);
 assert.deepEqual(pending.categoryHelp.used,{a:false,b:false});
 failsUnchanged(pending,()=>act(pending,'buzz',{},playerA));
 failsUnchanged(pending,()=>act(pending,'requestCategoryHelp',{},playerB));
});

test('host applies one category, which replaces the question and reopens the buzzers',()=>{
 let s=selected();const first=s.current!.question.id;s=act(s,'requestCategoryHelp',{},playerB);
 const requestId=s.categoryHelp.pending!.requestId;
 failsUnchanged(s,()=>act(s,'applyCategoryHelp',{requestId,category:'ألغاز'},playerA));
 failsUnchanged(s,()=>act(s,'applyCategoryHelp',{requestId:'expired',category:'ألغاز'}));
 failsUnchanged(s,()=>act(s,'applyCategoryHelp',{requestId,category:'غير موجود'}));
 const category=s.preQuestionCategories.find(item=>item!=='علوم')!;
 s=act(s,'applyCategoryHelp',{requestId,category});
 assert.equal(s.status,'buzzing');assert.equal(s.current?.question.category,category);assert.equal(s.current?.question.letter,'ب');
 assert.notEqual(s.current!.question.id,first);
 assert.equal(s.categoryHelp.used.b,true);assert.equal(s.categoryHelp.pending,null);
 assert.equal(publicState(s,'participant').current.question.answer,undefined);
 failsUnchanged(s,()=>act(s,'requestCategoryHelp',{},playerB));
 s=act(s,'buzz',{},playerA);
 failsUnchanged(s,()=>act(s,'requestCategoryHelp',{},playerA));
});

test('cancelled help keeps the question and buzzers, and both teams retain their help',()=>{
 let s=selected();const first=s.current!.id;s=act(s,'requestCategoryHelp',{},playerA);
 const requestId=s.categoryHelp.pending!.requestId;
 failsUnchanged(s,()=>act(s,'cancelCategoryHelp',{requestId},playerA));
 s=act(s,'cancelCategoryHelp',{requestId});
 assert.equal(s.status,'buzzing');assert.equal(s.current!.id,first);assert.equal(s.categoryHelp.pending,null);
 assert.deepEqual(s.categoryHelp.used,{a:false,b:false});
 s=act(s,'requestCategoryHelp',{},playerB);
 assert.equal(s.categoryHelp.pending?.team,'b');
});

test('help is unavailable after the first buzz, while paused, and before the round starts',()=>{
 const pending=act(selected(),'requestCategoryHelp',{},playerA);
 const paused=act(pending,'pause');failsUnchanged(paused,()=>act(paused,'applyCategoryHelp',{requestId:pending.categoryHelp.pending!.requestId,category:'علوم'}));
 const resumed=act(paused,'resume');
 const open=act(resumed,'cancelCategoryHelp',{requestId:resumed.categoryHelp.pending!.requestId});
 const answering=act(open,'buzz',{},playerB);
 failsUnchanged(answering,()=>act(answering,'requestCategoryHelp',{},playerA));
 const waiting=createGame({},bank);failsUnchanged(waiting,()=>act(waiting,'requestCategoryHelp',{},playerA));
});

test('a room saved in the old pre-question phase can still reveal its question',()=>{
 const s=act(createGame({size:4},bank,1000),'start');
 const legacy:GameState={...s,status:'preQuestion',preSelectedCellId:s.cells[0].id,preQuestionCategories:['علوم']};
 failsUnchanged(legacy,()=>act(legacy,'beginQuestion',{},playerA));
 const started=act(legacy,'beginQuestion');
 assert.equal(started.status,'buzzing');assert.equal(started.usedQuestionIds.length,1);
});

test('a valid answer reveals automatically after both teams fail and remains unseen before that',()=>{
 let s=selected();
 const answer=s.current!.question.answer;
 s=act(s,'buzz',{},playerA);s=act(s,'incorrect');
 assert.equal(s.status,'opponent');assert.equal(s.current?.answerRevealed,false);
 s=act(s,'incorrect');assert.equal(s.status,'resolved');
 assert.equal(s.current?.answerRevealed,true);
 assert.equal(publicState(s,'display').current.question.answer,answer);
 assert.equal(publicState(s,'participant').current.question.text,'');
});

test('previous game snapshots keep playing and gain safe defaults',()=>{
 const s=selected();const legacy:any=structuredClone(s);
 delete legacy.preSelectedCellId;delete legacy.preQuestionCategories;
 const before=structuredClone(legacy),view=publicState(legacy,'participant');
 assert.deepEqual(legacy,before);assert.equal(view.preSelectedCellId,null);assert.deepEqual(view.preQuestionCategories,[]);
 assert.equal(view.current.question.text,'');
 const continued=act(legacy,'buzz',{},playerA);assert.equal(continued.status,'answering');
});

test('another question comes from a different category whenever the letter has one',()=>{
 for(let run=0;run<40;run++){
  let s=selected();
  const seen=[s.current!.question.category];
  for(let i=0;i<3;i++){
   const before=s.current!.question.category;
   s=act(s,'replace');
   assert.notEqual(s.current!.question.category,before,'the same category came straight back');
   seen.push(s.current!.question.category);
  }
  assert.ok(new Set(seen).size>=3,'categories should vary across consecutive questions');
 }
});

test('category variety never blocks play or repeats a question when one category is left',()=>{
 const pool:Question[]=[question('same-1','الباب','ألغاز','medium'),question('same-2','البكرة','ألغاز','medium')];
 let s=createGame({size:4},pool,1000);
 s=act(s,'start',{},host,pool);
 s=act(s,'select',{cellId:s.cells[0].id},host,pool);
 const first=s.current!.question.id;
 s=act(s,'replace',{},host,pool);
 assert.notEqual(s.current!.question.id,first);
});

test('category help still gives the chosen category, even if it was just used',()=>{
 let s=selected();
 const category=s.current!.question.category;
 s=act(s,'requestCategoryHelp',{},playerA);
 const available=s.preQuestionCategories.includes(category);
 if(available){s=act(s,'applyCategoryHelp',{requestId:s.categoryHelp.pending!.requestId,category});assert.equal(s.current!.question.category,category);}
});

test('the recent-category memory stays out of what clients receive',()=>{
 for(const role of ['host','participant','display'] as const)assert.equal(publicState(selected(),role).recentCategories,undefined);
});

test('a question without a clue offers no hint and does not spend the credit',()=>{
 let s=selected();delete s.current!.question.hint;
 assert.equal(publicState(s,'participant').current.hasHint,false);
 s=act(s,'buzz',{},playerA);
 failsUnchanged(s,()=>act(s,'useHint',{},playerA));
 assert.equal(s.categoryHelp.used.a,false);
});

test('the written clue is what everyone sees, and nobody receives it before it is used',()=>{
 let s=selected();s.current!.question.hint='يلمع قبل الصوت';
 for(const role of ['host','participant','display'] as const)assert.equal(JSON.stringify(publicState(s,role)).includes('يلمع قبل الصوت'),false);
 s=act(act(s,'buzz',{},playerA),'useHint',{},playerA);
 for(const role of ['host','participant','display'] as const)assert.equal(publicState(s,role).current.hint,'يلمع قبل الصوت');
});

test('using the hint gives that team ten more seconds, and the next team starts with the normal time',()=>{
 let s=act(selected({timerSeconds:30}),'buzz',{},playerA);
 const before=s.current!.deadline!;
 s=act(s,'useHint',{},playerA);
 assert.equal(s.current!.deadline,before+10_000);
 s=act(s,'incorrect');
 assert.equal(s.status,'opponent');
 assert.equal(s.current!.deadline,1000+30_000);
 let untimed=act(selected({timerSeconds:0}),'buzz',{},playerA);
 untimed=act(untimed,'useHint',{},playerA);
 assert.equal(untimed.current!.deadline,null);
});

test('a hint is used once per team per round and never sends the answer',()=>{
 let s=selected();
 // Not before anyone has pressed the buzzer.
 failsUnchanged(s,()=>act(s,'useHint',{},playerA));
 s=act(s,'buzz',{},playerA);
 failsUnchanged(s,()=>act(s,'useHint',{team:'b'},playerA));
 s=act(s,'useHint',{},playerA);
 assert.ok(s.current!.hint);assert.equal(s.status,'answering');assert.equal(s.categoryHelp.used.a,true);
 assert.equal(publicState(s,'participant').current.hint,s.current!.hint);
 assert.equal(publicState(s,'participant').current.question.answer,undefined);
 failsUnchanged(s,()=>act(s,'useHint',{},playerB));
});

test('a team can use its hint when it holds the answer, and the credit renews with each board',()=>{
 let s=selected({automaticVictory:false});
 s=act(s,'buzz',{},playerA);
 s=act(s,'useHint',{},playerA);
 assert.ok(s.current!.hint);assert.equal(s.status,'answering');
 s=act(s,'incorrect');assert.equal(s.status,'opponent');
 // The other team now holds the answer; the question already has its hint.
 failsUnchanged(s,()=>act(s,'useHint',{},playerB));
 s=act(s,'replace');
 s=act(s,'buzz',{},playerB);
 failsUnchanged(s,()=>act(s,'useHint',{},playerA));
 s=act(s,'useHint',{},playerB);assert.equal(s.categoryHelp.used.b,true);
 s=act(s,'declare',{team:'a'});s=act(s,'nextRound');
 assert.deepEqual(s.categoryHelp.used,{a:false,b:false});
});

test('question difficulty never reaches any client',()=>{
 const s=selected();
 for(const role of ['host','participant','display'] as const)assert.equal(publicState(s,role).current.question.difficulty,undefined);
});
