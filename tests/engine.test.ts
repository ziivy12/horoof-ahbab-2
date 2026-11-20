import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,applyCommand,neighbors,winningPath,publicState,expireDeadline,validateQuestion,normalizeArabic, type GameState,type Question,type TeamId} from '../src/shared/engine';
const bank:Question[]=[1,2,3].map(i=>({id:`q${i}`,letter:'ا',text:`ما الاسم العربي للعدد ${i}؟`,answer:i===1?'أحد':i===2?'اثنان':'اسم',variants:[],category:'عامة',difficulty:'easy',status:'published'}));
const host={role:'host' as const};
let sequence=0;
function cmd(s:GameState,type:string,payload:any={},actor:any=host,now=1000){
 const next=applyCommand(s,{id:`cmd${++sequence}`,type,payload:{...(s.current?{questionId:s.current.id,attemptId:s.current.attemptId}:{}),...payload}},actor,bank,now);
 // Legacy gameplay tests start immediately after the new pre-question window.
 return type==='select'&&next.status==='preQuestion'?applyCommand(next,{id:`cmd${++sequence}`,type:'beginQuestion'},host,bank,now+1):next;
}
function selected(s=createGame({timerSeconds:30},bank)){s=cmd(s,'start');return cmd(s,'select',{cellId:s.cells[0].id});}
function buzz(s:GameState,team:TeamId='a',now=1000){return cmd(s,'buzz',{team,questionId:s.current!.id,attemptId:s.current!.attemptId},host,now);}
function answering(){return buzz(selected());}
function ownedPath(s:GameState,coordinates:number[][],team:TeamId){for(const [r,c]of coordinates)s.cells.find(v=>v.row===r&&v.col===c)!.owner=team;return s;}

test('all board sizes contain unique cell IDs, repeated letters remain independent',()=>{
 for(const size of [4,5,6] as const){const s=createGame({size},bank);assert.equal(s.cells.length,size*size);assert.equal(new Set(s.cells.map(c=>c.id)).size,size*size);assert(s.cells.every(c=>c.letter==='ا'));s.cells[0].owner='a';assert.equal(s.cells[1].owner,null);}
});
test('odd-r hex adjacency has six edge neighbors and is symmetric for all sizes',()=>{
 for(const size of [4,5,6]){assert.equal(neighbors(1,1,size).length,6);for(let r=0;r<size;r++)for(let c=0;c<size;c++)for(const n of neighbors(r,c,size))assert(neighbors(n.row,n.col,size).some(v=>v.row===r&&v.col===c));}
 assert(!neighbors(0,0,4).some(v=>v.row===1&&v.col===1),'corner contact is not an edge');
});
test('BFS detects bent and zigzag top-bottom and left-right paths',()=>{
 let s=ownedPath(createGame({size:4},bank),[[0,0],[1,0],[2,1],[3,1]],'a');assert.equal(winningPath(s.cells,4,'a').length,4);
 s=ownedPath(createGame({size:4},bank),[[0,0],[1,0],[1,1],[2,2],[2,3]],'b');assert.equal(winningPath(s.cells,4,'b').length,4);
 s=ownedPath(createGame({size:4},bank),[[0,0],[1,1],[2,2],[3,3]],'a');assert.deepEqual(winningPath(s.cells,4,'a'),[]);
});
test('buzzing never awards a cell and first accepted request wins atomically',()=>{
 let s=selected();const payload={questionId:s.current!.id,attemptId:s.current!.attemptId};
 s=cmd(s,'buzz',payload,{role:'participant',participantId:'one',name:'الأول',team:'a'});assert.equal(s.current!.winner!.participantId,'one');assert(s.cells.every(c=>!c.owner));
 assert.throws(()=>cmd(s,'buzz',payload,{role:'participant',participantId:'two',team:'b'}));
 const action={id:'repeat-tap',type:'buzz',payload};const open=selected();const valid={...action,payload:{questionId:open.current!.id,attemptId:open.current!.attemptId}};const one=applyCommand(open,valid,{role:'participant',participantId:'p',team:'a'},bank);assert.equal(applyCommand(one,valid,{role:'participant',participantId:'p',team:'a'},bank),one);
});
test('stale question and attempt IDs rejected',()=>{
 let s=selected();const old={questionId:s.current!.id,attemptId:s.current!.attemptId,team:'a'};s=cmd(s,'replace');assert.throws(()=>cmd(s,'buzz',old));assert.throws(()=>cmd(s,'buzz',{...old,questionId:s.current!.id}));
});
test('incorrect transfer keeps answer private, both fail leaves unclaimed cell and permits reveal/replacement',()=>{
 let s=answering();s=cmd(s,'incorrect');assert.equal(s.status,'opponent');assert.equal(s.current!.answerRevealed,false);assert.equal(publicState(s,'participant').current.question.answer,undefined);
 assert.equal(s.current!.winner!.team,'b');assert.equal(s.current!.winner!.participantId,'team:b');assert.throws(()=>buzz(s,'a'));assert.throws(()=>buzz(s,'b'));s=cmd(s,'incorrect');assert.equal(s.status,'resolved');assert(s.cells.every(c=>!c.owner));assert.equal(publicState(s,'display').current.question.answer,s.current!.question.answer);
 s=cmd(s,'reveal');assert(publicState(s,'display').current.question.answer);const cellId=s.current!.cellId;s=cmd(s,'replace');assert.equal(s.current!.cellId,cellId);assert.equal(s.current!.answerRevealed,false);assert.equal(s.current!.failedTeams.length,0);
});
test('deadline expiry follows transfer rule once and pause preserves remaining time',()=>{
 let s=answering();const deadline=s.current!.deadline!;assert.equal(expireDeadline(s,deadline-1),s);s=expireDeadline(s,deadline);assert.equal(s.status,'opponent');assert.equal(expireDeadline(s,deadline+100),s);
 s=answering();const remaining=s.current!.deadline!-2000;s=cmd(s,'pause',{},host,2000);assert.equal(s.pauseRemaining,remaining);assert.equal(expireDeadline(s,999999),s);s=cmd(s,'resume',{},host,100000);assert.equal(s.current!.deadline,100000+remaining);
});
test('capture counts once and gives chooser rights to successful team',()=>{
 let s=answering();const id='award';const payload={questionId:s.current!.id,attemptId:s.current!.attemptId};s=applyCommand(s,{id,type:'correct',payload},host,bank,1000);assert.equal(s.teams[0].correctAnswers,1);assert.equal(s.cells.filter(c=>c.owner==='a').length,1);assert.equal(s.chooser,'a');assert.equal(applyCommand(s,{id,type:'correct',payload},host,bank),s);assert.throws(()=>cmd(s,'correct'));
 const cell=s.cells.find(c=>!c.owner)!;assert.throws(()=>cmd(s,'select',{cellId:cell.id},{role:'participant',team:'a',participantId:'a'}),/للمضيف فقط/);s=cmd(s,'select',{cellId:cell.id});assert.equal(s.status,'buzzing');
});
test('winning capture awards one round point, ends once, undo restores all counters',()=>{
 let s=createGame({size:4},bank);s=cmd(s,'start');ownedPath(s,[[0,0],[1,0],[2,0]],'a');const last=s.cells.find(c=>c.row===3&&c.col===0)!;s=cmd(s,'select',{cellId:last.id});s=buzz(s);s=cmd(s,'correct');assert.equal(s.status,'roundComplete');assert.equal(s.teams[0].roundWins,1);assert.equal(s.winningPath.length,4);assert.throws(()=>cmd(s,'correct'));assert.throws(()=>cmd(s,'select',{cellId:s.cells[1].id}));s=cmd(s,'undo');assert.equal(s.status,'answering');assert.equal(s.teams[0].roundWins,0);assert.equal(s.teams[0].correctAnswers,0);assert.equal(s.cells.find(c=>c.id===last.id)!.owner,null);
});
test('two boards win a set, two sets win the match, whatever target is requested',()=>{
 let s=cmd(createGame({targetWins:3,automaticVictory:false},bank),'start');
 assert.equal(s.config.targetWins,2);
 s=cmd(s,'declare',{team:'a'});assert.equal(s.status,'roundComplete');assert.equal(s.teams[0].setWins,0);s=cmd(s,'nextRound');
 s=cmd(s,'declare',{team:'b'});s=cmd(s,'nextRound');
 s=cmd(s,'declare',{team:'a'});assert.deepEqual(s.teams.map(t=>[t.roundWins,t.setWins]),[[2,1],[1,0]]);assert.equal(s.setWinner,'a');assert.equal(s.status,'roundComplete');
 s=cmd(s,'nextRound');assert.deepEqual(s.teams.map(t=>[t.roundWins,t.setWins]),[[0,1],[0,0]]);assert.equal(s.set,2);assert.equal(s.setWinner,null);
 s=cmd(s,'declare',{team:'a'});s=cmd(s,'nextRound');s=cmd(s,'declare',{team:'a'});
 assert.equal(s.status,'matchComplete');assert.equal(s.matchWinner,'a');assert.deepEqual(s.teams.map(t=>t.setWins),[2,0]);
 s=cmd(s,'undo');assert.equal(s.teams[0].setWins,1);assert.equal(s.teams[0].roundWins,1);assert.equal(s.matchWinner,null);
});
test('roles cannot score, reveal, change settings or host controls',()=>{
 const s=answering();for(const type of ['correct','incorrect','reveal','open','pause','updateSettings','declare'])assert.throws(()=>cmd(s,type,{}, {role:'participant',participantId:'p',team:'a'}));assert.throws(()=>cmd(s,'select',{}, {role:'display'}));
});
test('question exhaustion does not repeat within relevant pool; active snapshots survive published edits',()=>{
 let s=selected();const ids=[s.current!.question.id];const text=s.current!.question.text;const changed=structuredClone(bank);changed.find(q=>q.id===s.current!.question.id)!.text='نص معدل';assert.equal(s.current!.question.text,text);
 for(let i=0;i<2;i++){s=cmd(s,'replace');ids.push(s.current!.question.id);}assert.equal(new Set(ids).size,3);const before=structuredClone(s);assert.throws(()=>cmd(s,'replace'),/الأسئلة الجديدة/);assert.deepEqual(s,before);const recovered=JSON.parse(JSON.stringify(s));assert.deepEqual(recovered.current,s.current);
});
test('team colors stay green and orange; names can change mid-game',()=>{
 let s=answering();s=cmd(s,'correct');s=cmd(s,'updateSettings',{settings:{colors:['#123456','#abcdef'],teamNames:['النسور','الأسود']}});assert.deepEqual(s.teams.map(t=>t.color),['#45b86b','#ff8d47']);assert.deepEqual(s.teams.map(t=>t.name),['النسور','الأسود']);assert.equal(s.cells[0].owner,'a');
});
test('Arabic normalization preserves spelling while answer validation ignores the definite article',()=>{
 assert.equal(normalizeArabic('  أَسَــد  '),'اسد');assert.notEqual(normalizeArabic('على'),normalizeArabic('علي'));assert.notEqual(normalizeArabic('هبة'),normalizeArabic('هبه'));assert.equal(normalizeArabic('السمك'),'السمك');assert.equal(validateQuestion({...bank[0],letter:'س',answer:'السمك'}).length,0);assert.equal(validateQuestion({...bank[0],answer:'إبرة'}).length,0);
});
test('a definite answer remains selectable on its stem letter and hidden from the audience',()=>{
 const q:Question={...bank[0],id:'article-bird',letter:'ط',text:'ما الطائر الصغير الذي يحلق أمام الأزهار؟',answer:'الطنان',variants:['طنان','طائر الطنان']};
 const pool=[q];let state=createGame({size:4},pool);
 assert.ok(state.cells.every(cell=>cell.letter==='ط'));
 state=applyCommand(state,{id:'article-start',type:'start'},host,pool,1000);
 state=applyCommand(state,{id:'article-select',type:'select',payload:{cellId:state.cells[0].id}},host,pool,1001);
 assert.equal(state.status,'buzzing');assert.equal(state.current!.question.answer,'الطنان');
 assert.equal(publicState(state,'display').current.question.answer,undefined);
 assert.equal(validateQuestion({...q,letter:'ا'}).length>0,true);
 assert.equal(validateQuestion({...q,letter:'ا',text:'الطنان يحلق أمام الأزهار'},'question').length,0);
 assert.equal(validateQuestion({...q,text:'الطنان يحلق أمام الأزهار'},'question').length>0,true);
});
test('hidden letters reveal only selected cells to participants; private answer never in public snapshots',()=>{
 const s=selected(createGame({mode:'hidden'},bank));const view=publicState(s,'participant');assert.equal(view.cells.filter((c:any)=>c.letter).length,1);assert.equal(view.current.question.answer,undefined);assert.equal(view.undoSnapshot,undefined);assert.equal(view.current.question.verificationNote,undefined);
});

test('missing host context IDs and stale host actions after undo are rejected',()=>{let s=answering();assert.throws(()=>applyCommand(s,{id:'missing-ids',type:'correct'},host,bank));const old={questionId:s.current!.id,attemptId:s.current!.attemptId};s=cmd(s,'correct');s=cmd(s,'undo');assert.throws(()=>cmd(s,'correct',old));assert.equal(s.current!.winner!.team,'a');});

test('undo after a palette change keeps ownership, scores and current palette consistent',()=>{let s=cmd(answering(),'correct');s=cmd(s,'updateSettings',{settings:{colors:['#123456','#abcdef'],teamNames:['ألف','باء']}});s=cmd(s,'undo');assert.equal(s.cells[0].owner,null);assert.equal(s.teams[0].correctAnswers,0);assert.equal(s.teams[0].color,s.config.colors[0]);assert.equal(s.teams[0].name,s.config.teamNames[0]);});

test('old question filters are discarded without preventing room setup',()=>{let s=createGame({category:'غير موجود',difficulty:'hard'},bank);assert.equal(s.config.category,'all');assert.equal(s.config.difficulty,'all');s=cmd(s,'updateSettings',{settings:{category:'غير موجود',difficulty:'medium'}});assert.equal(s.config.category,'all');assert.equal(s.config.difficulty,'all');assert.equal(s.status,'waiting');assert.equal(selected(s).status,'buzzing');});
test('board letters are unique when the pool fits and otherwise repeats are minimal and balanced',()=>{
 for(const size of [4,5,6] as const){for(let run=0;run<20;run++){const s=createGame({size});const counts=new Map<string,number>();s.cells.forEach(c=>counts.set(c.letter,(counts.get(c.letter)||0)+1));assert.equal(counts.size,Math.min(size*size,28));assert(Math.max(...counts.values())<=2);if(size===6)assert.equal([...counts.values()].filter(n=>n===2).length,8);}}
});
