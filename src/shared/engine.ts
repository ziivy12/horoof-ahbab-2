import {answerInitial} from './questions';

export const LETTERS = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];
export type TeamId = 'a' | 'b';
export type Role = 'host' | 'participant' | 'display';
export type Phase = 'waiting' | 'selecting' | 'preQuestion' | 'question' | 'buzzing' | 'answering' | 'opponent' | 'resolved' | 'roundComplete' | 'matchComplete';
export interface Question {
 id: string; letter: string; text: string; question?: string; answer: string; variants?: string[];
 category: string; difficulty: string; status: 'published' | 'draft' | 'disabled';
 createdAt?: string; updatedAt?: string; verificationNote?: string;
 /** A clue in words; see the useHint command. */
 hint?: string;
}
export interface Config {
 competitionName: string; hostName: string; teamNames: [string,string]; colors: [string,string];
 size: 4 | 5 | 6; targetWins: 1 | 2 | 3; timerSeconds: number; automaticVictory: boolean;
 firstChoice: 'host' | 'random'; transferBehavior: 'opponent' | 'close'; mode: 'standard' | 'hidden';
 showQuestion: boolean; questionRule: 'answer' | 'question'; category: string; difficulty: string; sound: boolean; music: boolean;
}
export interface Cell {id: string; row: number; col: number; letter: string; owner: TeamId | null}
/** roundWins counts boards won in the current set; setWins counts sets. */
export interface Team {id: TeamId; name: string; color: string; roundWins: number; setWins: number; correctAnswers: number}
/** Boards a team must win to take a set, and sets it must win to take the match. */
export const BOARDS_PER_SET = 2;
export const SETS_TO_WIN = 2;
export const TEAM_COLORS: [string,string] = ['#45b86b','#ff8d47'];
/** Optional server-side narrowing of the fresh questions for a cell. Must return a non-empty subset. */
export type QuestionPicker = (candidates: Question[], context: {state: GameState; cell: Cell}) => Question[];
export interface BuzzerWinner {participantId: string; name: string; team: TeamId; acceptedAt: number}
export interface ActiveQuestion {
 id: string; attemptId: string; cellId: string; question: Question; winner: BuzzerWinner | null;
 failedTeams: TeamId[]; deadline: number | null; answerRevealed: boolean; helpCategories?: string[];
 /** The question's clue, shown to everyone once a team uses its hint. */
 hint?: string;
}
export interface CategoryHelpRequest {team:TeamId; requestId:string; questionId:string; attemptId:string; wasBuzzing:boolean; cellId?:string}
export interface CategoryHelpState {round: number; used: Record<TeamId,boolean>; pending: CategoryHelpRequest|null}
export interface QuestionResult {questionId:string;cellId:string;question:Question;team:TeamId;answeredAt:number}
// Help credits and question history are excluded: undo cannot refund a help or unsee a question.
interface UndoSnapshot {preSelectedCellId: string|null; preQuestionCategories: string[]; status: Phase; cells: Cell[]; teams: [Team,Team]; current: ActiveQuestion|null; lastResult:QuestionResult|null; chooser: TeamId|null; winningPath: string[]; roundWinner: TeamId|null; setWinner?: TeamId|null; matchWinner: TeamId|null}
export interface GameState extends UndoSnapshot {
 config: Config; round: number; set?: number; version: number; paused: boolean; pauseRemaining: number|null;
 categoryHelp: CategoryHelpState; preSelectedCellId: string|null; preQuestionCategories: string[]; usedQuestionIds:string[]; usedQuestionFingerprints:string[];
 processedCommandIds: string[]; undoSnapshot: UndoSnapshot|null; createdAt: number; updatedAt: number;
 /** Categories of the latest questions, newest last. Excluded from undo, like question history. */
 recentCategories?: string[];
}
export interface Actor {role: Role; participantId?: string; name?: string; team?: TeamId}
export interface Command {id: string; type: string; payload?: Record<string,any>}
export const DEFAULT_CONFIG: Config = {
 competitionName:'جمعتنا أحلى',hostName:'محمد',teamNames:['الفريق الأخضر','الفريق البرتقالي'],colors:TEAM_COLORS,
 size:5,targetWins:SETS_TO_WIN,timerSeconds:30,automaticVictory:true,firstChoice:'host',transferBehavior:'opponent',mode:'standard',showQuestion:true,
 questionRule:'answer',category:'all',difficulty:'all',sound:true,music:false,
};
export function normalizeArabic(value: string): string {
 return String(value??'').normalize('NFC').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g,'').replace(/\u0640/g,'').replace(/[أإآٱ]/g,'ا').replace(/\s+/g,' ').trim();
}
export function validateQuestion(q: Partial<Question>, rule:'answer'|'question'='answer'): string[] {
 const errors: string[]=[];
 if(!q || typeof q!=='object')return ['بيانات السؤال غير صالحة'];
 if(![q.id,q.text||q.question,q.answer,q.category,q.difficulty].every(value=>typeof value==='string'&&value.trim())) errors.push('أكمل الحقول المطلوبة');
 if(!LETTERS.includes(normalizeArabic(q.letter??''))) errors.push('الحرف غير صالح');
 const start = rule==='question' ? normalizeArabic(q.text??q.question??'').charAt(0) : answerInitial(q.answer??'');
 if(start!==normalizeArabic(q.letter??'')) errors.push(rule==='answer'?'الإجابة لا تبدأ بالحرف المحدد':'السؤال لا يبدأ بالحرف المحدد');
 if(q.variants!==undefined&&!Array.isArray(q.variants))errors.push('بدائل الإجابة يجب أن تكون قائمة نصوص');
 else if(rule==='answer' && (q.variants??[]).some(v=>typeof v!=='string'||answerInitial(v)!==normalizeArabic(q.letter??''))) errors.push('أحد بدائل الإجابة لا يبدأ بالحرف بعد تجاهل «الـ» التعريف');
 if(q.difficulty&&!['easy','medium','hard'].includes(q.difficulty))errors.push('مستوى الصعوبة غير صالح');
 return errors;
}
export function cleanConfig(input: Partial<Config>={}): Config {
 const c={...DEFAULT_CONFIG,...input};
 c.size=([4,5,6].includes(Number(c.size))?Number(c.size):5) as 4|5|6;
 // The match format is fixed: two boards win a set, two sets win the match.
 c.targetWins=SETS_TO_WIN;
 const timer=Number(c.timerSeconds);
 c.timerSeconds=Number.isFinite(timer)?Math.max(0,Math.min(180,timer)):DEFAULT_CONFIG.timerSeconds;
 const name=(value:unknown,fallback:string,limit:number)=>String(value??'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,limit)||fallback;
 c.hostName=name(c.hostName,DEFAULT_CONFIG.hostName,40);
 c.competitionName=name(c.competitionName,DEFAULT_CONFIG.competitionName,80);
 c.firstChoice=c.firstChoice==='random'?'random':'host';c.transferBehavior='opponent';c.mode=c.mode==='hidden'?'hidden':'standard';c.questionRule='answer'; // This release exposes only the answer-initial rule.
 // Persistent play filters are retired; a category help applies to one question only.
 c.category='all';c.difficulty='all';
 for(const key of ['automaticVictory','showQuestion','sound','music'] as const)c[key]=typeof c[key]==='boolean'?c[key]:DEFAULT_CONFIG[key];
 c.teamNames=[name(c.teamNames?.[0],DEFAULT_CONFIG.teamNames[0],40),name(c.teamNames?.[1],DEFAULT_CONFIG.teamNames[1],40)];
 // Team colors are fixed: the first team is always green, the second always orange.
 c.colors=[...TEAM_COLORS];
 return c;
}
export function playableQuestions(questions:Question[], config:Config):Question[] {
 // Ignore category/difficulty retained in older rooms as well as incoming settings.
 return questions.filter(q=>q&&q.status==='published' && !validateQuestion(q,config.questionRule).length);
}
const RECENT_CATEGORY_MEMORY=4;
/** A judgment the host gave as the time ran out may still be on its way to the server, so it counts this long after zero. */
export const JUDGE_GRACE_MS=500;
/** Extra answering time for the team that uses its hint. */
export const HINT_EXTRA_SECONDS=10;
function freshCategoryHelp(round:number):CategoryHelpState {return {round,used:{a:false,b:false},pending:null};}
/** Upgrade a cloned legacy state without touching its active question or help credits. */
function initializeState(s:GameState,questions:Question[]=[]):void {
 s.config.category='all';s.config.difficulty='all';s.config.transferBehavior='opponent';
 s.preSelectedCellId??=null;
 s.preQuestionCategories??=[];
 s.lastResult??=null;
 s.set??=1;s.setWinner??=null;
 s.config.colors=[...TEAM_COLORS];s.config.targetWins=SETS_TO_WIN;
 s.teams.forEach((team,i)=>{team.setWins??=0;team.color=TEAM_COLORS[i];});
 if(!s.categoryHelp)s.categoryHelp=freshCategoryHelp(s.round);
 else {
  s.categoryHelp.round=s.round;
  s.categoryHelp.used={a:s.categoryHelp.used?.a===true,b:s.categoryHelp.used?.b===true};
  s.categoryHelp.pending??=null;
 }
 // Earlier snapshots included IDs. Merge them before undo can restore older state,
 // and learn fingerprints for legacy IDs whenever the bank is available.
 const legacyUndo=s.undoSnapshot as (UndoSnapshot & {usedQuestionIds?:string[];usedQuestionFingerprints?:string[]})|null;
 const strings=(values:unknown)=>Array.isArray(values)?values.filter((value):value is string=>typeof value==='string'&&!!value):[];
 const ids=new Set([...strings(s.usedQuestionIds),...strings(legacyUndo?.usedQuestionIds)]);
 const fingerprints=new Set([...strings(s.usedQuestionFingerprints),...strings(legacyUndo?.usedQuestionFingerprints)]);
 for(const q of [s.current?.question,s.lastResult?.question,legacyUndo?.current?.question,legacyUndo?.lastResult?.question])if(q){ids.add(q.id);const fingerprint=questionFingerprint(q);if(fingerprint)fingerprints.add(fingerprint);}
 for(const q of questions)if(ids.has(q.id)){const fingerprint=questionFingerprint(q);if(fingerprint)fingerprints.add(fingerprint);}
 s.usedQuestionIds=[...ids];s.usedQuestionFingerprints=[...fingerprints];
}
function questionFingerprint(q:Question):string {return normalizeArabic(q.text||q.question||'').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();}
function unseenQuestions(s:GameState,questions:Question[]):Question[] {
 const ids=new Set(s.usedQuestionIds),fingerprints=new Set(s.usedQuestionFingerprints);
 return questions.filter(q=>!ids.has(q.id)&&!fingerprints.has(questionFingerprint(q)));
}
function helpCategoriesForCell(s:GameState,letter:string,questions:Question[]):string[] {
 return [...new Set(unseenQuestions(s,playableQuestions(questions,s.config)).filter(candidate=>normalizeArabic(candidate.letter)===normalizeArabic(letter)).map(candidate=>candidate.category))].sort((a,b)=>a.localeCompare(b,'ar'));
}
function helpCategoriesFor(s:GameState,q:Question,questions:Question[]):string[] {
 return helpCategoriesForCell(s,q.letter,questions);
}
function makeBoard(size:number,round:number,pool:Question[]):Cell[] {
 const available=[...new Set(pool.map(q=>normalizeArabic(q.letter)))];
 const letters=available.length?available:LETTERS;
 const shuffled=(items:string[])=>{const result=[...items];for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;};
 const assigned:string[]=[];while(assigned.length<size*size)assigned.push(...shuffled(letters).slice(0,size*size-assigned.length));
 // Shuffle the complete balanced allocation so the repeated cells do not cluster in the last row.
 const layout=shuffled(assigned);
 return Array.from({length:size*size},(_,i)=>({id:`r${round}-${Math.floor(i/size)}-${i%size}`,row:Math.floor(i/size),col:i%size,letter:layout[i],owner:null}));
}
export function createGame(input:Partial<Config>={},questions:Question[]=[],now=Date.now()):GameState {
 const config=cleanConfig(input);
 assert(!questions.length||playableQuestions(questions,config).length,'لا توجد أسئلة منشورة صالحة لبدء المسابقة');
 return {config,round:1,version:0,status:'waiting',cells:makeBoard(config.size,1,playableQuestions(questions,config)),teams:[{id:'a',name:config.teamNames[0],color:config.colors[0],roundWins:0,setWins:0,correctAnswers:0},{id:'b',name:config.teamNames[1],color:config.colors[1],roundWins:0,setWins:0,correctAnswers:0}],current:null,lastResult:null,chooser:null,winningPath:[],roundWinner:null,setWinner:null,matchWinner:null,set:1,usedQuestionIds:[],usedQuestionFingerprints:[],paused:false,pauseRemaining:null,categoryHelp:freshCategoryHelp(1),preSelectedCellId:null,preQuestionCategories:[],processedCommandIds:[],undoSnapshot:null,createdAt:now,updatedAt:now};
}
/** Odd-r offset coordinates: pointy-top cells, odd rows shifted right by half a cell. */
export function neighbors(row:number,col:number,size:number):{row:number;col:number}[] {
 const diagonal=row%2?[[row-1,col],[row-1,col+1],[row+1,col],[row+1,col+1]]:[[row-1,col-1],[row-1,col],[row+1,col-1],[row+1,col]];
 return [[row,col-1],[row,col+1],...diagonal].filter(([r,c])=>r>=0&&c>=0&&r<size&&c<size).map(([row,col])=>({row,col}));
}
export function winningPath(cells:Cell[],size:number,team:TeamId):string[] {
 const owned=new Map(cells.filter(c=>c.owner===team).map(c=>[`${c.row},${c.col}`,c]));
 const queue=cells.filter(c=>c.owner===team&&(team==='a'?c.row===0:c.col===0));
 const seen=new Map<string,string|null>(queue.map(c=>[c.id,null]));
 for(let i=0;i<queue.length;i++) {
  const c=queue[i];
  if(team==='a'?c.row===size-1:c.col===size-1) {const result:string[]=[];let id:string|null=c.id;while(id){result.unshift(id);id=seen.get(id)??null;}return result;}
  for(const n of neighbors(c.row,c.col,size)){const next=owned.get(`${n.row},${n.col}`);if(next&&!seen.has(next.id)){seen.set(next.id,c.id);queue.push(next);}}
 }
 return [];
}
function snapshot(s:GameState):UndoSnapshot {return structuredClone({preSelectedCellId:s.preSelectedCellId,preQuestionCategories:s.preQuestionCategories,status:s.status,cells:s.cells,teams:s.teams,current:s.current,lastResult:s.lastResult,chooser:s.chooser,winningPath:s.winningPath,roundWinner:s.roundWinner,setWinner:s.setWinner??null,matchWinner:s.matchWinner});}
function assert(ok:unknown,message:string):asserts ok {if(!ok)throw new Error(message);}
function pickQuestion(s:GameState,cell:Cell,questions:Question[],commandId:string,category?:string,excludeQuestionId?:string,picker?:QuestionPicker):void {
 const pool=playableQuestions(questions,s.config).filter(q=>normalizeArabic(q.letter)===normalizeArabic(cell.letter)&&(category===undefined||q.category===category)&&q.id!==excludeQuestionId);
 assert(pool.length,category===undefined?'لا توجد أسئلة منشورة لهذا الحرف. اختر حرفًا آخر.':'لا يوجد سؤال بديل منشور لهذا الحرف في الفئة المختارة');
 const available=unseenQuestions(s,pool);
 assert(available.length,category===undefined?'انتهت الأسئلة الجديدة لهذا الحرف في هذه المسابقة. اختر حرفًا آخر.':'انتهت الأسئلة الجديدة لهذا الحرف في الفئة المختارة. اختر فئة أخرى.');
 // Vary categories: skip the last few when the letter allows it, and always try to
 // avoid the one just shown, so a replaced question comes from a different category.
 const narrowed=picker?.(available,{state:s,cell});
 const fresh=narrowed?.length?narrowed:available;
 const recent=s.recentCategories??[];
 const notRecent=fresh.filter(question=>!recent.includes(question.category));
 const notLast=fresh.filter(question=>question.category!==recent[recent.length-1]);
 const choices=category!==undefined?fresh:notRecent.length?notRecent:notLast.length?notLast:fresh;
 const q=structuredClone(choices[Math.floor(Math.random()*choices.length)]);
 s.recentCategories=[...recent,q.category].slice(-RECENT_CATEGORY_MEMORY);
 s.usedQuestionIds.push(q.id);const fingerprint=questionFingerprint(q);if(fingerprint)s.usedQuestionFingerprints.push(fingerprint);
 s.preSelectedCellId=null;s.preQuestionCategories=[];
 s.current={id:`${s.round}:${commandId}`,attemptId:`${commandId}:0`,cellId:cell.id,question:q,winner:null,failedTeams:[],deadline:null,answerRevealed:false,helpCategories:helpCategoriesFor(s,q,questions)};
 s.preQuestionCategories=s.current.helpCategories??[];
 s.lastResult=null;
 // The question and buzzer are revealed together.
 s.status='buzzing';
}
function finishRound(s:GameState,team:TeamId,path:string[]=[]):void {
 assert(s.status!=='roundComplete'&&s.status!=='matchComplete','انتهت اللعبة بالفعل');
 const winner=s.teams.find(t=>t.id===team)!;
 s.roundWinner=team;s.winningPath=path;winner.roundWins++;s.setWinner=null;
 if(s.current)s.current.deadline=null;
 if(winner.roundWins>=BOARDS_PER_SET){winner.setWins++;s.setWinner=team;}
 if(winner.setWins>=SETS_TO_WIN){s.matchWinner=team;s.status='matchComplete';}else{s.status='roundComplete';}
}
function grantOpponent(s:GameState,now:number,attemptId:string):void {
 const q=s.current!;
 const opponent=q.failedTeams[0]==='a'?'b':'a';
 const team=s.teams.find(team=>team.id===opponent)!;
 q.winner={participantId:'team:'+opponent,name:team.name,team:opponent,acceptedAt:now};
 q.attemptId=attemptId;
 q.deadline=!s.paused&&s.config.timerSeconds?now+s.config.timerSeconds*1000:null;
 if(s.paused)s.pauseRemaining=s.config.timerSeconds?s.config.timerSeconds*1000:null;
 s.status='opponent';
}
function failAnswer(s:GameState,now:number,team:TeamId=s.current!.winner!.team):void {
 const q=s.current!;
 if(!q.failedTeams.includes(team))q.failedTeams.push(team);
 q.winner=null;q.deadline=null;
 if(q.failedTeams.length===1)grantOpponent(s,now,`${q.id}:${s.version+1}:transfer`);
 else {q.answerRevealed=true;s.status='resolved';q.attemptId=`${q.id}:${s.version+1}:resolved`;}
}
export function applyCommand(state:GameState,command:Command,actor:Actor,questions:Question[]=[],now=Date.now(),picker?:QuestionPicker):GameState {
 assert(typeof command.id==='string'&&command.id.trim()&&command.id.length<=200,'معرّف العملية مطلوب');
 assert(actor.role==='host'||actor.role==='participant','هذه العملية للمضيف أو المشارك فقط');
 if(state.processedCommandIds.includes(command.id)) return state;
 if(command.type==='buzz')assert(state.current&&command.payload?.questionId===state.current.id&&command.payload?.attemptId===state.current.attemptId,'طلب جرس قديم: انتهى السؤال أو تغيرت فرصة الإجابة');
 const p=command.payload??{}; const type=command.type;
 // Only the host picks letters; the board is not shown on participants' phones.
 assert(actor.role==='host'||['buzz','requestCategoryHelp','useHint'].includes(type),'هذه العملية للمضيف فقط');
 assert(!state.paused||['resume','undo'].includes(type),'المسابقة متوقفة مؤقتًا');
 const s=structuredClone(state);
 initializeState(s,questions);
 assert(!s.categoryHelp.pending||['applyCategoryHelp','cancelCategoryHelp','pause','resume','updateSettings'].includes(type),'أكمل اختيار فئة المساعدة أو ألغِ الطلب أولًا');
 const active=()=>{assert(s.current,'لا يوجد سؤال نشط');assert(p.questionId===s.current.id,'هذا الطلب يخص سؤالًا سابقًا أو يفتقد معرّف السؤال');assert(p.attemptId===s.current.attemptId,'انتهت فرصة الإجابة هذه أو يفتقد الطلب معرّفها');return s.current;};
 const helpActive=()=>{assert(Number.isInteger(p.round)&&p.round===s.round,'طلب المساعدة يخص جولة سابقة أو يفتقد رقم الجولة');return active();};
 const preHelpCell=()=>{
  // Rooms saved in the older preQuestion phase can still finish their help window.
  const beforeFirstBuzz=s.status==='buzzing'&&!!s.current&&!s.current.winner&&!s.current.failedTeams.length;
  assert((s.status==='preQuestion'&&!!s.preSelectedCellId)||beforeFirstBuzz,'المساعدة متاحة بعد ظهور السؤال وقبل أول ضغطة جرس فقط');
  const cell=s.cells.find(c=>c.id===(s.status==='preQuestion'?s.preSelectedCellId:s.current!.cellId));
  assert(cell&&!cell.owner,'الخلية لم تعد متاحة');
  assert(p.round===s.round&&p.cellId===cell.id,'طلب المساعدة قديم أو لا يخص الخلية المحددة');
  return cell;
 };
 const pendingHelp=()=>{
  const cell=preHelpCell(),pending=s.categoryHelp.pending;
  assert(pending,'لا يوجد طلب مساعدة معلّق');
  assert(p.requestId===pending.requestId&&pending.cellId===cell.id,'طلب المساعدة قديم أو تغيرت الخلية');
  return {cell,pending};
 };
 switch(type){
 case 'start':
  assert(s.status==='waiting','بدأت الجولة بالفعل');s.status='selecting';s.chooser=s.config.firstChoice==='random'?(Math.random()<.5?'a':'b'):null;break;
 case 'select': {
  assert(s.status==='selecting','انتظر انتهاء السؤال الحالي');
  const cell=s.cells.find(c=>c.id===p.cellId);assert(cell&&!cell.owner,'اختر خلية غير مملوكة');
  const candidates=unseenQuestions(s,playableQuestions(questions,s.config)).filter(question=>normalizeArabic(question.letter)===normalizeArabic(cell.letter));
  assert(candidates.length,'انتهت الأسئلة الجديدة لهذا الحرف في هذه المسابقة. اختر حرفًا آخر.');
  // Choosing a letter shows the question and opens the buzzers in one transition.
  pickQuestion(s,cell,questions,command.id,undefined,undefined,picker);break;}
 case 'beginQuestion':{
  assert(s.status==='preQuestion'&&!s.categoryHelp.pending,'اختر الحرف أولًا وأكمل طلب المساعدة قبل ظهور السؤال');
  const cell=s.cells.find(c=>c.id===s.preSelectedCellId);
  assert(cell&&!cell.owner,'الخلية غير متاحة');
  pickQuestion(s,cell,questions,command.id,undefined,undefined,picker);break;}
 case 'requestCategoryHelp':{
  const cell=preHelpCell();
  const team=actor.role==='host'?p.team:actor.team;
  assert(team==='a'||team==='b','حدّد الفريق الذي يطلب المساعدة');
  if(actor.role==='participant'){
   assert(actor.participantId,'هوية المشارك مطلوبة');
   assert(p.team===undefined||p.team===actor.team,'يمكنك طلب المساعدة لفريقك فقط');
  }
  assert(!s.categoryHelp.used[team as TeamId],'استخدم هذا الفريق مساعدة اختيار الفئة في هذه الجولة');
  s.preQuestionCategories=helpCategoriesForCell(s,cell.letter,questions);
  assert(s.preQuestionCategories.length,'لا توجد فئة تحتوي على سؤال جديد لهذا الحرف لم يظهر في هذه المسابقة');
  s.categoryHelp.pending={team,requestId:command.id,questionId:s.current?.id??'',attemptId:s.current?.attemptId??'',wasBuzzing:s.status==='buzzing',cellId:cell.id};
  break;}
 case 'useHint':{
  // Opens once a team has pressed the buzzer (or received the turn), for that team only.
  // Once per team on each board.
  assert(s.current,'التلميح متاح بعد اختيار الحرف وظهور السؤال');
  assert(p.round===s.round&&p.cellId===s.current.cellId,'طلب التلميح قديم أو لا يخص السؤال الحالي');
  const team=actor.role==='host'?p.team:actor.team;
  assert(team==='a'||team==='b','حدّد الفريق الذي يطلب التلميح');
  if(actor.role==='participant')assert(actor.participantId&&(p.team===undefined||p.team===actor.team),'يمكنك طلب التلميح لفريقك فقط');
  const holder=s.current.winner;
  assert(['answering','opponent'].includes(s.status)&&holder?.team===team,'التلميح متاح بعد ضغط الجرس للفريق صاحب الدور');
  assert(!s.categoryHelp.used[team as TeamId],'استخدم هذا الفريق تلميحه في هذه اللعبة');
  assert(!s.current.hint,'ظهر التلميح بالفعل لهذا السؤال');
  const clue=s.current.question.hint?.trim();
  assert(clue,'لا يوجد تلميح لهذا السؤال');
  s.current.hint=clue;
  if(s.current.deadline)s.current.deadline+=HINT_EXTRA_SECONDS*1000;
  else if(s.paused&&s.pauseRemaining)s.pauseRemaining+=HINT_EXTRA_SECONDS*1000;
  s.categoryHelp.used[team as TeamId]=true;break;}
 case 'applyCategoryHelp':{
  const {cell,pending}=pendingHelp();
  assert(!s.categoryHelp.used[pending.team],'استخدم هذا الفريق مساعدة اختيار الفئة في هذه الجولة');
  const categories=helpCategoriesForCell(s,cell.letter,questions);
  assert(typeof p.category==='string'&&categories.includes(p.category),'اختر فئة متاحة تحتوي على سؤال جديد لهذا الحرف لم يظهر في هذه المسابقة');
  pickQuestion(s,cell,questions,command.id,p.category,undefined,picker);
  // Credit is consumed only after a valid replacement has been selected.
  s.categoryHelp.used[pending.team]=true;s.categoryHelp.pending=null;break;}
 case 'cancelCategoryHelp':{
  pendingHelp();
  s.categoryHelp.pending=null;break;}
 case 'open':{
  const q=active();assert(['question','opponent'].includes(s.status)&&!q.winner,'لا يمكن فتح الأجراس أثناء إجابة فريق');q.attemptId=`${q.id}:open:${command.id}`;q.deadline=null;s.status='buzzing';break;}
 case 'close':active();assert(s.status==='buzzing','الأجراس مغلقة بالفعل');s.status=s.current!.failedTeams.length?'opponent':'question';break;
 case 'buzz':{
  const q=active();assert(p.questionId===q.id&&p.attemptId===q.attemptId,'طلب قديم: حدّث حالة السؤال');
  assert(s.status==='buzzing'&&!q.winner,'الأجراس مغلقة أو حُجزت الإجابة');if(actor.role==='host'&&['a','b'].includes(p.team))actor={...actor,team:p.team};assert(actor.team==='a'||actor.team==='b','اختر فريقك أولًا');
  assert(!q.failedTeams.includes(actor.team),'انتقلت فرصة الإجابة إلى الفريق الآخر');
  if(actor.role!=='host')assert(actor.participantId,'هوية المشارك مطلوبة');
  q.winner={participantId:actor.participantId||`host-${actor.team}`,name:actor.name||s.teams.find(t=>t.id===actor.team)!.name,team:actor.team,acceptedAt:now};
  q.deadline=s.config.timerSeconds?now+s.config.timerSeconds*1000:null;
  s.status=q.failedTeams.length?'opponent':'answering';break;}
 case 'correct': {
  const q=active();assert(q.winner&&['answering','opponent'].includes(s.status),'لا يوجد فريق يجيب الآن');
  assert(q.deadline===null||now<q.deadline+JUDGE_GRACE_MS,'انتهى وقت الإجابة؛ لا يمكن احتسابها صحيحة');
  const cell=s.cells.find(c=>c.id===q.cellId)!;assert(!cell.owner,'احتُسبت الخلية مسبقًا');s.undoSnapshot=snapshot(s);
  cell.owner=q.winner.team;s.teams.find(t=>t.id===q.winner!.team)!.correctAnswers++;s.chooser=q.winner.team;q.deadline=null;q.answerRevealed=true;
  s.lastResult={questionId:q.id,cellId:q.cellId,question:structuredClone(q.question),team:q.winner.team,answeredAt:now};
  const path=winningPath(s.cells,s.config.size,q.winner.team);
  if(s.config.automaticVictory&&path.length)finishRound(s,q.winner.team,path);else{s.current=null;s.status='selecting';}break;}
 case 'transfer': {
  const q=active();if(q.winner){assert(['answering','opponent'].includes(s.status),'لا توجد فرصة نشطة');s.undoSnapshot=snapshot(s);failAnswer(s,now);}else{assert(['question','buzzing'].includes(s.status),'لا يمكن نقل الفرصة الآن');assert(p.team==='a'||p.team==='b','حدّد الفريق الذي أخطأ');assert(!q.failedTeams.includes(p.team),'انتهت فرصة هذا الفريق في السؤال');s.undoSnapshot=snapshot(s);failAnswer(s,now,p.team);}break;}
 case 'incorrect': {
  const q=active();assert(q.winner&&['answering','opponent'].includes(s.status),'لا يوجد فريق يجيب الآن');s.undoSnapshot=snapshot(s);failAnswer(s,now);break;}
 case 'replace':{
  const q=active();assert(!['roundComplete','matchComplete'].includes(s.status),'انتهت الجولة');const cell=s.cells.find(c=>c.id===q.cellId)!;assert(!cell.owner,'الخلية مملوكة');pickQuestion(s,cell,questions,command.id,undefined,undefined,picker);break;}
 case 'reveal':{
  const q=active();assert(s.status==='resolved','يمكن كشف الإجابة بعد انتهاء فرص الفريقين فقط');q.answerRevealed=true;break;}
 case 'cancel':
  if(s.status==='preQuestion'){assert(actor.role==='host','إلغاء اختيار الحرف للمضيف فقط');s.categoryHelp.pending=null;}
  else active();
  assert(!['roundComplete','matchComplete'].includes(s.status),'انتهت الجولة');
  s.preSelectedCellId=null;s.preQuestionCategories=[];s.current=null;s.status='selecting';break;
 case 'pause':assert(!s.paused,'متوقفة بالفعل');s.paused=true;s.pauseRemaining=s.current?.deadline?Math.max(0,s.current.deadline-now):null;if(s.current)s.current.deadline=null;break;
 case 'resume':assert(s.paused,'المسابقة مستمرة');s.paused=false;if(s.current&&s.pauseRemaining!==null)s.current.deadline=now+s.pauseRemaining;s.pauseRemaining=null;break;
 case 'nextRound':
  assert(s.status==='roundComplete','لا توجد لعبة تالية؛ ابدأ مسابقة جديدة بعد النتيجة النهائية');
  // A finished set starts the next one from zero boards.
  if(s.setWinner){s.teams.forEach(team=>{team.roundWins=0;});s.set=(s.set??1)+1;s.setWinner=null;}
  s.round++;s.categoryHelp=freshCategoryHelp(s.round);s.cells=makeBoard(s.config.size,s.round,playableQuestions(questions,s.config));s.status='selecting';s.current=null;s.preSelectedCellId=null;s.preQuestionCategories=[];s.lastResult=null;s.winningPath=[];s.roundWinner=null;s.chooser=s.config.firstChoice==='random'?(Math.random()<.5?'a':'b'):null;s.undoSnapshot=null;break;
 case 'declare':
  assert(!s.config.automaticVictory,'عطّل الفوز التلقائي للإعلان اليدوي');assert(['a','b'].includes(p.team),'اختر فريقًا');assert(!['waiting','roundComplete','matchComplete'].includes(s.status),'لا يمكن إعلان الفوز الآن');s.undoSnapshot=snapshot(s);finishRound(s,p.team,winningPath(s.cells,s.config.size,p.team));break;
 case 'undo':
  assert(s.undoSnapshot,'لا توجد عملية قابلة للتراجع');{const old=s.undoSnapshot,usedQuestionIds=s.usedQuestionIds,usedQuestionFingerprints=s.usedQuestionFingerprints;Object.assign(s,old);s.usedQuestionIds=usedQuestionIds;s.usedQuestionFingerprints=usedQuestionFingerprints;s.lastResult=old.lastResult??null;s.setWinner=old.setWinner??null;s.teams.forEach((team,i)=>{team.setWins??=0;team.color=s.config.colors[i];team.name=s.config.teamNames[i];});s.undoSnapshot=null;s.paused=false;s.pauseRemaining=null;if(s.current){s.current.attemptId=`${s.current.id}:undo:${command.id}`;if(s.current.deadline)s.current.deadline=s.config.timerSeconds?now+s.config.timerSeconds*1000:null;}}break;
 case 'updateSettings':{
  const settings=p.settings??p;assert(settings.size===undefined||settings.size===s.config.size||s.status==='waiting','حجم اللوحة يتغير قبل بدء الجولة فقط');
  const updated=cleanConfig({...s.config,...settings});
  assert(updated.targetWins===s.config.targetWins||s.status==='waiting','هدف الفوز يتغير قبل بدء المسابقة فقط');
  if(s.status!=='waiting'){updated.questionRule=s.config.questionRule;updated.mode=s.config.mode;}
  const oldConfig=s.config;const pool=playableQuestions(questions,updated);if(s.status==='waiting')assert(!questions.length||pool.length,'لا توجد أسئلة منشورة تطابق هذه الإعدادات');s.config=updated;s.teams.forEach((t,i)=>{t.name=updated.teamNames[i];t.color=updated.colors[i];});if(s.status==='waiting'&&(oldConfig.size!==updated.size||oldConfig.category!==updated.category||oldConfig.difficulty!==updated.difficulty||oldConfig.questionRule!==updated.questionRule))s.cells=makeBoard(updated.size,s.round,pool);break;}
 default:throw new Error('عملية غير معروفة');
 }
 s.version++;s.updatedAt=now;s.processedCommandIds.push(command.id);s.processedCommandIds=s.processedCommandIds.slice(-1000);return s;
}
export const applyAction=applyCommand;
export function expireDeadline(state:GameState,now=Date.now()):GameState {
 // Persist the old waiting-for-opponent state as one automatic answering turn.
 // A read must not invent a fresh deadline on every poll, including while paused.
 if(state.status==='opponent'&&state.current&&!state.current.winner&&state.current.failedTeams.length===1&&!state.current.answerRevealed){
  const s=structuredClone(state);initializeState(s);
  grantOpponent(s,now,`${s.current!.id}:${s.version+1}:legacy-transfer`);
  s.version++;s.updatedAt=now;return s;
 }
 if(state.paused||!state.current?.deadline||!state.current.winner||now<state.current.deadline)return state;
 return applyCommand(state,{id:`timeout:${state.current.id}:${state.current.attemptId}`,type:'incorrect',payload:{questionId:state.current.id,attemptId:state.current.attemptId}},{role:'host'},[],now);
}
export function publicState(state:GameState,role:Role):any {
 const s:any=structuredClone(state);initializeState(s);delete s.undoSnapshot;delete s.processedCommandIds;delete s.recentCategories;
 const hasHint=!!state.current?.question.hint?.trim();
 if(s.lastResult){
  const result=s.lastResult,q=result.question,text=role==='host'||(role==='display'&&s.config.showQuestion)?(q.text??q.question):'';
  s.lastResult={questionId:result.questionId,cellId:result.cellId,team:result.team,answeredAt:result.answeredAt,question:{id:q.id,letter:q.letter,text,question:text,category:q.category,answer:q.answer,variants:q.variants}};
 }
 if(role!=='host'){
  delete s.usedQuestionIds;delete s.usedQuestionFingerprints;
  if(s.current){
   const q=s.current.question;
   const questionText=role==='display'&&s.config.showQuestion?(q.text??q.question):'';
   s.current.question={id:q.id,letter:q.letter,text:questionText,question:questionText,category:q.category,...(s.current.answerRevealed?{answer:q.answer,variants:q.variants}: {})};
  }
 }
 // Difficulty never leaves the server, not even to the host.
 if(s.current?.question){s.current.hasHint=hasHint;delete s.current.question.difficulty;delete s.current.question.hint;}
 if(s.config.mode==='hidden'&&role!=='host')s.cells=s.cells.map((c:Cell)=>({...c,letter:c.id===s.current?.cellId||c.id===s.preSelectedCellId||c.owner?c.letter:''}));
 return s;
}
