import {memo,useState,useEffect,useRef,useId,cloneElement,isValidElement,type ReactElement,type ReactNode} from 'react';
import {io,type Socket} from 'socket.io-client';
import {QRCodeSVG} from 'qrcode.react';
import {Play, Users, ArrowLeft, ArrowRight, Settings, BookOpen, HelpCircle, Info, Volume2, VolumeX, Trophy, Sparkles, House, X, Monitor, Copy, Wifi, WifiOff, Pause, RotateCcw, Check, RefreshCw, Eye, EyeOff, ChevronLeft, UserRound, Radio, Maximize, Timer, LockKeyhole, BellRing, Plus, MoveHorizontal} from 'lucide-react';
import {ServerClock} from './clock';
import {BOARDS_PER_SET,DEFAULT_CONFIG,HINT_EXTRA_SECONDS,cleanConfig,type Config,type TeamId} from '../shared/engine';
import Admin from './Admin';
import {displayLetter,API_ORIGIN} from './display';
import useMusic from './useMusic';

type Session={code:string;token?:string;role:'host'|'player'|'display';team?:TeamId;participantId?:string};
type Page='home'|'setup'|'join'|'room'|'solo'|'admin'|'help'|'about';
const readLocal=(key:string)=>{try{return localStorage.getItem(key);}catch{return null;}};
const writeLocal=(key:string,value:string)=>{try{localStorage.setItem(key,value);}catch{/* Gameplay remains available when browser storage is unavailable. */}};
const removeLocal=(key:string)=>{try{localStorage.removeItem(key);}catch{}};
const savedConfig=():Config=>{
 let stored:Partial<Config>={};
 try{stored=JSON.parse(readLocal('horoof-config')||'{}')||{};}catch{}
 const config=cleanConfig({...DEFAULT_CONFIG,...stored,category:'all',difficulty:'all',transferBehavior:'opponent'});
 // Refresh the previous defaults for returning visitors while preserving custom names.
 if(config.hostName==='أحبابك')config.hostName=DEFAULT_CONFIG.hostName;
 // Team names are typed by the host; the colour-based defaults only remain as a server fallback.
 const placeholders=['فريق الصقور','فريق النمور',...DEFAULT_CONFIG.teamNames];
 config.teamNames=config.teamNames.map(name=>placeholders.includes(name)?'':name) as [string,string];
 return config;
};
const questionCountLabel=(n:number)=>`${digits(n)} ${n>=3&&n<=10?'أسئلة':'سؤالًا'}`;
const commandId=()=>{
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 const bytes=crypto.getRandomValues(new Uint8Array(16));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
};
const pointsLabel=(n:number)=>n===1?'نقطة واحدة':n===2?'نقطتان':`${digits(n)} ${n===0||(n>=3&&n<=10)?'نقاط':'نقطة'}`;
class ApiConnectionError extends Error {connectionFailure=true;}
async function api(path:string,body?:any,options:{signal?:AbortSignal;timeoutMs?:number;token?:string}={}){
 const controller=new AbortController(),abort=()=>controller.abort();
 if(options.signal?.aborted)controller.abort();else options.signal?.addEventListener('abort',abort,{once:true});
 const timeout=setTimeout(abort,options.timeoutMs??12000);
 try {
  let res:Response;
  try{res=await fetch(API_ORIGIN+'/api'+path,{method:body===undefined?'GET':'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json',...(options.token?{Authorization:'Bearer '+options.token}:{})},signal:controller.signal,...(body!==undefined?{body:JSON.stringify(body)}:{})});}
  catch{throw new ApiConnectionError(controller.signal.aborted?'انتهت مهلة الاتصال بالخادم. سنحاول الاتصال مجددًا.':'تعذر الاتصال بالخادم. تحقق من اتصالك ثم حاول مجددًا.');}
  if(!res.headers.get('content-type')?.includes('application/json'))throw new ApiConnectionError('تعذر الوصول إلى خدمة اللعبة. حاول مجددًا بعد قليل.');
  let data:any;try{data=await res.json();}catch{throw new ApiConnectionError('وصل رد غير مكتمل من الخادم. أعد المحاولة.');}
  if(!res.ok)throw Object.assign(new Error(data.error||'تعذر تنفيذ الطلب'),{status:res.status});
  return data;
 }finally{clearTimeout(timeout);options.signal?.removeEventListener('abort',abort);}
}
const digits=(n:number|string)=>String(n);
const normalizeRoomCode=(value:string)=>value.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)-(d>='۰'?1776:1632))).replace(/\D/g,'').slice(0,6);
const phaseNames:Record<string,string>={waiting:'بانتظار انضمام الأصدقاء',selecting:'اختيار الحرف',preQuestion:'اختيار المساعدة قبل السؤال',question:'الأجراس مغلقة مؤقتًا',buzzing:'الأجراس مفتوحة',answering:'فرصة الإجابة',opponent:'فرصة الفريق الآخر',resolved:'انتهت فرص الإجابة',roundComplete:'اكتملت الجولة',matchComplete:'اكتملت المسابقة'};
const categories=['all','معرفة عامة','إسلاميات','اللغة العربية','أمثال شعبية','ألغاز','جغرافيا','علوم','تاريخ','حيوانات وطبيعة','رياضة','الحياة اليومية'];
function Logo({small=false}:{small?:boolean}){return <div className={'game-logo '+(small?'small':'')} aria-label="حروف مع أحبابك"><span className="logo-horoof">حروف</span><span className="logo-with">مع</span><span className="logo-name">أحبابك</span><span className="logo-star star-one">✧</span><span className="logo-star star-two">✦</span></div>}
function Decorations(){return <div className="decorations" aria-hidden="true">{['ض','س','ف','ح','ج','ع','ن','ش','ق','م','و','ب'].map((l,i)=><span className={'deco-hex deco-'+i} key={i}>{l}</span>)}</div>}
function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}){
 const id=useId(),hintId=id+'-hint';
 const native=isValidElement(children)&&typeof children.type==='string'&&['input','select','textarea'].includes(children.type);
 return <div className="field">{native?<label htmlFor={id}>{label}</label>:<span id={id}>{label}</span>}{native?cloneElement(children as ReactElement<any>,{id,'aria-label':label,...(hint?{'aria-describedby':hintId}:{})}):<div role="group" aria-labelledby={id}>{children}</div>}{hint&&<small id={hintId}>{hint}</small>}</div>;
}
function Modal({title,onClose,children,wide=false}:{title:string;onClose:()=>void;children:ReactNode;wide?:boolean}){
 const panel=useRef<HTMLElement>(null),closeRef=useRef(onClose),titleId=useId();
 closeRef.current=onClose;
 useEffect(()=>{
  const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  const focusable=()=>Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')||[]).filter(el=>el.getClientRects().length>0);
  (focusable()[0]||panel.current)?.focus();
  const keyboard=(e:KeyboardEvent)=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeRef.current();}
   if(e.key==='Tab'){
    const items=focusable(),first=items[0],last=items[items.length-1];
    if(!first){e.preventDefault();panel.current?.focus();return;}
    if(e.shiftKey&&(document.activeElement===first||document.activeElement===panel.current)){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&(document.activeElement===last||!panel.current?.contains(document.activeElement))){e.preventDefault();first.focus();}
   }
  };
  document.addEventListener('keydown',keyboard);
  return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',keyboard);if(previous?.isConnected)previous.focus();};
 },[]);
 return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={'modal '+(wide?'wide':'')}><header><h2 id={titleId}>{title}</h2><button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><X/></button></header>{children}</section></div>;
}
function CorrectAnswerResult({result,teams}:{result:any;teams:any[]}){
 const team=teams.find(item=>item.id===result.team);
 return <section className="correct-answer-result" role="status" aria-live="polite" aria-label="إجابة صحيحة" style={{borderColor:team?.color}}><div className="correct-answer-heading"><Check size={22}/><strong>إجابة صحيحة</strong><span className="letter-pill">حرف {displayLetter(result.question.letter)}</span></div><p className="correct-answer-value">{result.question.answer}</p><p className="correct-answer-team">الخلية لـ <b style={{color:team?.color}}>{team?.name||'الفريق'}</b></p></section>;
}
function DirectionLabel({vertical}:{vertical:boolean}){return <span className="direction-label">{vertical?'أعلى':'يسار'}<MoveHorizontal aria-hidden="true" size={12} strokeWidth={1.75} className={vertical?'direction-icon-vertical':undefined}/>{vertical?'أسفل':'يمين'}</span>}
const Board=memo(function Board({state,onSelect,preview=false,disabled=false,pendingId='',compact=false}:{state:any;onSelect?:(id:string)=>void;preview?:boolean;disabled?:boolean;pendingId?:string;compact?:boolean}){const n=state.config.size,R=43,dx=Math.sqrt(3)*R,pad=compact?14:56,W=dx*(n+.5)+pad*2,H=R*1.5*(n-1)+R*2+pad*2;return <svg className={'hex-board '+(preview?'preview-board':'')+(compact?' compact-board':'')} viewBox={`0 0 ${W} ${H}`} aria-label={`لوحة حروف ${n} في ${n}`} style={{direction:'ltr'}}><rect width={W} height={H} fill={state.teams[1].color}/><path d={`M0 0H${W}L${W/2} ${H/2}Z M0 ${H}H${W}L${W/2} ${H/2}Z`} fill={state.teams[0].color}/>{state.cells.map((c:any)=>{const x=pad+dx/2+c.col*dx+(c.row%2)*dx/2,y=pad+R+c.row*R*1.5,selected=c.id===(state.current?.cellId||state.preSelectedCellId||pendingId),winning=state.winningPath?.includes(c.id),hidden=state.config.mode==='hidden'&&!selected;const points=Array.from({length:6},(_,i)=>{const a=(60*i-90)*Math.PI/180;return `${x+R*Math.cos(a)},${y+R*Math.sin(a)}`;}).join(' ');return <g key={c.id} className={'hex-cell '+(winning?'winning':'')+(disabled||c.owner?' disabled':'')} role="button" aria-label={`${c.owner?'حرف '+displayLetter(c.letter)+'، ملك '+state.teams.find((t:any)=>t.id===c.owner)?.name:hidden?'حرف مخفي':'حرف '+displayLetter(c.letter)}، الصف ${digits(c.row+1)}، العمود ${digits(c.col+1)}`} aria-disabled={disabled||!!c.owner} tabIndex={!disabled&&!c.owner?0:-1} onClick={()=>!disabled&&!c.owner&&onSelect?.(c.id)} onKeyDown={e=>{if((e.key==='Enter'||e.key===' ')&&!disabled&&!c.owner){e.preventDefault();onSelect?.(c.id);}}}><polygon className="hex-shadow" points={points} transform="translate(0 3)" fill="#30174f" stroke="#30174f" strokeWidth={winning?7:5.5} strokeLinejoin="round" opacity=".22"/><polygon points={points} fill={selected&&!c.owner?'#ffe16a':c.owner?state.teams.find((t:any)=>t.id===c.owner).color:'#fffdf6'} stroke={winning?'#ffe16a':'#623893'} strokeWidth={winning?7:5.5} strokeLinejoin="round"/>{!c.owner&&<text x={x} y={y+7} textAnchor="middle" dominantBaseline="alphabetic" className={hidden?'hidden-letter':''}>{hidden?'؟':displayLetter(c.letter)}</text>}{winning&&<circle cx={x} cy={y} r="7" fill="#fff8bf"/>}</g>})}</svg>});
function App(){const [page,setPage]=useState<Page>('home'),[config,setConfig]=useState<Config>(savedConfig),[session,setSession]=useState<Session|null>(null),[state,setState]=useState<any>(null),[connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[toast,setToast]=useState(''),[modal,setModal]=useState(''),[stats,setStats]=useState<any>(null),[local,setLocal]=useState(false),[joinCode,setJoinCode]=useState(''),[joinRole,setJoinRole]=useState<'player'|'host'>('player'),[joinTeam,setJoinTeam]=useState<TeamId>('a'),[joinTeamName,setJoinTeamName]=useState(''),[joinPreview,setJoinPreview]=useState<any>(null),[now,setNow]=useState(Date.now()),[solo,setSolo]=useState<any>(null),[answer,setAnswer]=useState(''),[best,setBest]=useState(Number(readLocal('horoof-best')||0)),[copied,setCopied]=useState(''),[helpCategory,setHelpCategory]=useState(''),[fullscreen,setFullscreen]=useState(false),[joinKey,setJoinKey]=useState(''),[pendingCell,setPendingCell]=useState(''),[buzzPending,setBuzzPending]=useState(false),[soloOptions,setSoloOptions]=useState<{count:number;timerSeconds:number;points:number}>(()=>{try{const saved=JSON.parse(readLocal('horoof-solo-options')||'null')||{};return {count:[5,10,20,30].includes(saved.count)?saved.count:10,timerSeconds:[0,15,30,60].includes(saved.timerSeconds)?saved.timerSeconds:0,points:[1,2,3].includes(saved.points)?saved.points:1};}catch{return {count:10,timerSeconds:0,points:1};}});
const activeRef=useRef<any>(null),clock=useRef(new ServerClock()),sessionRef=useRef<Session|null>(session),busyRef=useRef(false),soloExpiryRetryAt=useRef(0);
const soloAnswerRef=useRef<HTMLInputElement>(null),socketRef=useRef<Socket|null>(null),audioRef=useRef<AudioContext|null>(null),buzzAttempt=useRef('');
const acceptedRoom=useRef({code:'',revision:-1,version:-1,serverTime:-1});
activeRef.current=state;sessionRef.current=session;
// Every network path uses the same revision guard, including mutations and polls.
const applyRoomState=(next:any,identity:Session|null=sessionRef.current)=>{
 if(!next||!identity)return false;
 const code=String(next.code||identity.code),accepted=acceptedRoom.current;
 if(code!==identity.code||(accepted.code&&accepted.code!==code))return false;
 const revision=Number.isFinite(next.revision)?Number(next.revision):-1,version=Number(next.version??-1),time=Number(next.serverTime??0);
 if(revision>=0&&accepted.revision>=0?revision<accepted.revision:version<accepted.version)return false;
 if(revision===accepted.revision&&version===accepted.version&&time<accepted.serverTime)return false;
 acceptedRoom.current={code,revision,version,serverTime:time};
 clock.current.heard(Number(next.serverTime));activeRef.current=next;setNow(Date.now());setState(next);
 const member=identity.role==='player'?next.participants?.find((participant:any)=>participant.id===identity.participantId):null;
 if(member&&member.team!==identity.team){
  const adjusted={...identity,team:member.team};sessionRef.current=adjusted;
  setSession(previous=>previous?.code===code&&previous.participantId===identity.participantId&&previous.team!==member.team?adjusted:previous);
  try{writeLocal('horoof-session',JSON.stringify(adjusted));}catch{}
 }
 if(identity.role==='host'){try{writeLocal('horoof-state-'+code,JSON.stringify(next));}catch{}}
 return true;
};
useMusic(config.music,(page==='solo'&&!solo?.state?.done)||(page==='room'&&connected&&!state?.paused&&state?.status!=='waiting'&&!['roundComplete','matchComplete'].includes(state?.status)));
useEffect(()=>{window.scrollTo({top:0,behavior:'auto'});},[page]);
useEffect(()=>{
 const sync=()=>setFullscreen(!!(document.fullscreenElement||(document as any).webkitFullscreenElement));
 document.addEventListener('fullscreenchange',sync);document.addEventListener('webkitfullscreenchange',sync);
 return()=>{document.removeEventListener('fullscreenchange',sync);document.removeEventListener('webkitfullscreenchange',sync);};
},[]);
useEffect(()=>{if(page==='solo'&&!solo?.state?.feedback){soloExpiryRetryAt.current=0;soloAnswerRef.current?.focus();}},[page,solo?.state?.index]);
const notify=(msg:string)=>{setToast(msg);};
useEffect(()=>{
 const p=new URLSearchParams(location.search);
 if(p.get('display')){const s:Session={code:p.get('display')!,role:'display'};setSession(s);setPage('room');}
 else if(p.has('host')||p.has('join')){
  const role=p.has('host')?'host':'player',code=normalizeRoomCode(p.get(role==='host'?'host':'join')||'');
  if(role==='host'&&p.get('key')){setJoinKey(p.get('key')!);history.replaceState({},'',location.pathname+'?host='+code);}
  let prior:any;try{prior=JSON.parse(readLocal('horoof-session')||'null');}catch{}
  if(code.length===6&&prior?.code===code&&prior.role===role&&typeof prior.token==='string'&&prior.token){setSession(prior);setPage('room');}
  else{setJoinRole(role);setJoinCode(code);setPage('join');}
 }
},[]);
useEffect(()=>{writeLocal('horoof-config',JSON.stringify(config));},[config]);
useEffect(()=>{if(page==='home'||page==='about')api('/bank/stats').then(setStats).catch(()=>{});},[page]);
useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),5000);return ()=>clearTimeout(t);},[toast]);
useEffect(()=>{
 if(!session||page!=='room')return;
 const identity=session,key='horoof-state-'+identity.code,url='/rooms/'+identity.code;
 let cancelled=false,polling=false,inFlight=false,failedMessage='',socket:ReturnType<typeof io>|null=null;
 const clockTimers:ReturnType<typeof setTimeout>[]=[];
 let timer:ReturnType<typeof setTimeout>|undefined,fallback:ReturnType<typeof setTimeout>|undefined,heartbeat:ReturnType<typeof setInterval>|undefined,requestController:AbortController|null=null;
 if(acceptedRoom.current.code!==identity.code)acceptedRoom.current={code:identity.code,revision:-1,version:-1,serverTime:-1};
 setConnected(false);
 // A display or participant must never restore a private host snapshot.
 if(identity.role==='host'&&activeRef.current?.code!==identity.code){try{const cached=JSON.parse(readLocal(key)||'null');if(cached){activeRef.current=cached;setState(cached);}}catch{}}
 const update=(next:any)=>{if(!cancelled)applyRoomState(next,identity);};
 const reportFailure=(error:any)=>{
  if(cancelled)return;setConnected(false);
  if([401,403,404].includes(error?.status)){
   cancelled=true;removeLocal('horoof-state-'+identity.code);
   try{if(JSON.parse(readLocal('horoof-session')||'null')?.code===identity.code)removeLocal('horoof-session');}catch{}
   activeRef.current=null;setState(null);setSession(null);setPage('home');
   notify(error.status===404?'انتهت المسابقة أو لم يعد رمزها صالحًا. يمكنك بدء مسابقة جديدة.':'انتهت صلاحية جلسة المسابقة. انضم مجددًا باستخدام الرمز.');return;
  }
  if(error?.message&&failedMessage!==error.message){failedMessage=error.message;notify(error.message);}
 };
 const poll=async()=>{
  if(cancelled||inFlight||!polling)return;
  inFlight=true;requestController=new AbortController();
  try{const next=await api(url,undefined,{signal:requestController.signal,timeoutMs:4000,token:identity.token});if(cancelled)return;update(next);setConnected(true);failedMessage='';}
  catch(error){reportFailure(error);}
  finally{inFlight=false;requestController=null;if(!cancelled&&polling)timer=setTimeout(poll,activeRef.current?.status==='buzzing'?250:750);}
 };
 const setClock=()=>{for(let i=0;i<5;i++)clockTimers.push(setTimeout(()=>{const s=socket;if(cancelled||!s?.connected)return;const sentAt=Date.now();s.timeout(3000).emit('heartbeat',(timedOut:unknown,answer:any)=>{if(cancelled||timedOut)return;clock.current.measured(Number(answer?.serverTime),sentAt);setNow(Date.now());});},i*200));};
 const initialize=()=>{
  // The room request and the socket start together. The socket is the live channel;
  // REST polling only takes over if it cannot connect, for example on a filtered network.
  void api(url,undefined,{timeoutMs:4000,token:identity.token}).then(next=>{if(!cancelled){update(next);setConnected(true);}}).catch(reportFailure);
  {const socketOptions={auth:{code:identity.code,token:identity.token},transports:['websocket','polling'],reconnection:true,reconnectionDelay:300,reconnectionDelayMax:2000};socket=API_ORIGIN?io(API_ORIGIN,socketOptions):io(socketOptions);}
  socketRef.current=socket;
  const startFallback=()=>{clearTimeout(fallback);fallback=setTimeout(()=>{if(!cancelled&&!socket?.connected&&!polling){polling=true;void poll();}},4000);};
  socket.on('state',update);
  socket.on('connect',()=>{if(cancelled)return;setClock();clearTimeout(fallback);polling=false;clearTimeout(timer);setConnected(true);failedMessage='';});
  socket.on('disconnect',()=>{if(cancelled)return;setConnected(false);startFallback();});
  socket.on('removed',()=>reportFailure({status:403}));
  socket.on('connect_error',error=>{if(cancelled)return;if(error.message==='unauthorized')reportFailure({status:401});else if(error.message==='not_found')reportFailure({status:404});else if(!polling)setConnected(false);});
  // A phone's socket can die without any event. A heartbeat that gets no answer within 3 s forces a
  // fresh connection and fetches the latest state over HTTP, so the phone never sits on an old screen.
  heartbeat=setInterval(()=>{const s=socket;if(cancelled||!s?.connected)return;const sentAt=Date.now();s.timeout(3000).emit('heartbeat',(timedOut:unknown,answer:any)=>{if(cancelled)return;if(!timedOut){clock.current.measured(Number(answer?.serverTime),sentAt);return;}s.disconnect();s.connect();void api(url,undefined,{timeoutMs:4000,token:identity.token}).then(update).catch(()=>{});});},4000);
  startFallback();
 };
 const reconnect=()=>{if(cancelled)return;if(socket&&!socket.connected)socket.connect();if(!polling||inFlight)return;clearTimeout(timer);void poll();};
 const disconnected=()=>{if(!cancelled)setConnected(false);};
 const visible=()=>{if(document.visibilityState!=='visible')return;reconnect();setClock();};
 window.addEventListener('online',reconnect);window.addEventListener('offline',disconnected);document.addEventListener('visibilitychange',visible);
 initialize();
 return ()=>{cancelled=true;clockTimers.forEach(clearTimeout);clearTimeout(timer);clearTimeout(fallback);clearInterval(heartbeat);requestController?.abort();socket?.disconnect();socketRef.current=null;window.removeEventListener('online',reconnect);window.removeEventListener('offline',disconnected);document.removeEventListener('visibilitychange',visible);setConnected(false);};
},[session,page]);
useEffect(()=>{
 setJoinPreview(null);
 if(page!=='join'||joinCode.length!==6)return;
 const controller=new AbortController();let active=true;
 const delay=setTimeout(()=>{api('/rooms/'+joinCode,undefined,{signal:controller.signal}).then(next=>{if(active)setJoinPreview(next);}).catch(()=>{if(active)setJoinPreview(null);});},250);
 return()=>{active=false;clearTimeout(delay);controller.abort();};
},[joinCode,page]);
const run=async(fn:()=>Promise<any>)=>{if(busyRef.current)return;busyRef.current=true;setBusy(true);try{return await fn();}catch(e:any){if(e.connectionFailure)setConnected(false);notify(e.message||'تعذر الاتصال بالخادم');}finally{busyRef.current=false;setBusy(false);}};
const saveSession=(s:any)=>{const clean:Session={code:s.code,token:s.token,role:s.role,team:s.team,participantId:s.participantId};writeLocal('horoof-session',JSON.stringify(clean));acceptedRoom.current={code:clean.code,revision:-1,version:-1,serverTime:-1};applyRoomState(s.state,clean);setSession(clean);setPage('room');history.replaceState({},'',location.pathname+'?'+(clean.role==='host'?'host':'join')+'='+clean.code);};
// In an online room each team is named by its first participant; only local play needs names here.
const teamNamesReady=!local||config.teamNames.every(name=>name.trim());
const createRoom=()=>run(async()=>{if(!teamNamesReady)throw new Error('اكتب اسم الفريقين أولًا');saveSession(await api('/rooms',{config:{...config,category:'all',difficulty:'all',transferBehavior:'opponent'},local}));});
// The first participant of a team names it; the placeholder means nobody has yet.
const joinTeamIndex=joinTeam==='a'?0:1;
const joinTeamUnnamed=(joinPreview?.teams?.[joinTeamIndex]?.name??DEFAULT_CONFIG.teamNames[joinTeamIndex])===DEFAULT_CONFIG.teamNames[joinTeamIndex];
const joinRoom=()=>run(async()=>{
 if(!/^[0-9]{6}$/.test(joinCode))throw new Error('أدخل رمز المسابقة المكوّن من 6 أرقام.');
 if(joinRole==='host')saveSession(await api('/rooms/'+joinCode+'/join-host',{hostKey:joinKey.trim()}));
 else{if(joinTeamUnnamed&&!joinTeamName.trim())throw new Error('اكتب اسم فريقك أولًا');saveSession(await api('/rooms/'+joinCode+'/join',{team:joinTeam,...(joinTeamUnnamed?{teamName:joinTeamName.trim()}:{})}));}
});
// Commands use the open socket. If its acknowledgement is lost, the same command id is
// retried over HTTP; the server's idempotency check makes that retry safe.
const viaSocket=(event:string,payload:any):Promise<any>|null=>{
 const socket=socketRef.current;
 if(!socket?.connected)return null;
 return new Promise((resolve,reject)=>socket.timeout(2500).emit(event,payload,(timedOut:any,result:any)=>{
  if(timedOut)reject(new ApiConnectionError('تأخر رد الخادم.'));
  else if(result?.ok)resolve(result.state);
  else reject(Object.assign(new Error(result?.error||'تعذر تنفيذ الطلب'),{status:result?.status}));
 }));
};
const sendReliable=async(event:string,payload:any,http:()=>Promise<any>)=>{
 const sent=viaSocket(event,payload);
 if(sent){try{return await sent;}catch(error:any){if(!error.connectionFailure)throw error;}}
 return http();
};
const action=(type:string,payload:any={})=>run(async()=>{if(!connected)throw new Error('الاتصال منقطع. حُفظت آخر حالة؛ انتظر إعادة الاتصال.');const q=activeRef.current?.current;const command={id:commandId(),type,payload:{...(q?{questionId:q.id,attemptId:q.attemptId}:{}),...payload}};const result=await sendReliable('action',command,()=>api(`/rooms/${session!.code}/action`,{token:session!.token,action:command}));applyRoomState(result);if(config.sound&&['correct','buzz','start'].includes(type))beep(type==='correct'?740:480);return result;});
const toggleFullscreen=()=>{
 const root=document.documentElement as any,page=document as any;
 if(document.fullscreenElement||page.webkitFullscreenElement)(document.exitFullscreen||page.webkitExitFullscreen).call(document);
 else(root.requestFullscreen||root.webkitRequestFullscreen)?.call(root)?.catch?.(()=>notify('هذا المتصفح لا يدعم ملء الشاشة.'));
};
const selectCell=(id:string)=>{setPendingCell(id);void action('select',{cellId:id}).finally(()=>setPendingCell(''));};
const beep=(frequency:number)=>{try{const ctx=audioRef.current||=new AudioContext();void ctx.resume();const o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.frequency.value=frequency;g.gain.setValueAtTime(.06,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.2);o.start();o.stop(ctx.currentTime+.2);}catch{}};
// Both events call this: pointerdown is the fast path, and click covers browsers that send only a click.
// The attempt check makes the second call do nothing. Only a server state can announce a winner.
const pressBuzzer=()=>{
 const q=activeRef.current?.current,identity=sessionRef.current;
 if(!q||!identity||buzzAttempt.current===q.attemptId)return;
 buzzAttempt.current=q.attemptId;
 const payload={questionId:q.id,attemptId:q.attemptId};
 const viaHttp=()=>api('/rooms/'+identity.code+'/buzz',{token:identity.token,...payload},{timeoutMs:5000});
 // A phone's socket can die silently. Rather than wait for its timeout, the same press is also
 // sent over HTTP if the socket has not answered quickly; the server counts it once.
 const sent=viaSocket('buzz',payload);
 // Feedback comes after sending: starting the sound can block a phone for a moment.
 setBuzzPending(true);
 try{navigator.vibrate?.(30);}catch{}
 if(config.sound)beep(580);
 const delivered:Promise<any>=!sent?viaHttp():new Promise((resolve,reject)=>{
  let settled=false,backup:Promise<any>|null=null;
  const finish=(ok:boolean,value:any)=>{if(settled)return;settled=true;(ok?resolve:reject)(value);};
  const sendBackup=()=>{if(settled||backup)return;backup=viaHttp();backup.then(value=>finish(true,value),error=>finish(false,error));};
  const timer=setTimeout(sendBackup,350);
  sent.then(value=>{clearTimeout(timer);finish(true,value);},error=>{clearTimeout(timer);if(error.connectionFailure)sendBackup();else finish(false,error);});
 });
 void delivered
  .then(next=>applyRoomState(next))
  .catch((error:any)=>{
   buzzAttempt.current='';
   if(error.connectionFailure){notify('تعذر إرسال ضغطة الجرس. اضغط مرة أخرى.');return;}
   if(error.status!==409)notify(error.message);
   // A refused press usually means this phone is behind, so bring it up to date.
   void api('/rooms/'+identity.code,undefined,{token:identity.token}).then(next=>applyRoomState(next)).catch(()=>{});
  })
  .finally(()=>setBuzzPending(false));
};
const goHome=()=>{setPage('home');setModal('');history.replaceState({},'',location.pathname);};
const copy=async(text:string)=>{try{await navigator.clipboard.writeText(text);setCopied(text);setTimeout(()=>setCopied(''),2000);}catch{notify('الرابط: '+text);}};
const startSolo=()=>run(async()=>{writeLocal('horoof-solo-options',JSON.stringify(soloOptions));const s=await api('/solo/start',{count:soloOptions.count,timerSeconds:soloOptions.timerSeconds,category:'all',difficulty:'all'});clock.current.heard(Number(s.state.serverTime));const bestKey='horoof-best-'+[s.state.total,soloOptions.timerSeconds,soloOptions.points,'all','all'].join('-');setBest(Number(readLocal(bestKey)||0));setSolo({...s,options:soloOptions,bestKey});setAnswer('');setModal('');setPage('solo');});
const soloStep=(type:string)=>run(async()=>{const next=await api(`/solo/${solo.id}/${type}`,{token:solo.token,questionId:solo.state.question?.id,index:solo.state.index,...(type==='answer'?{answer}: {})});clock.current.heard(Number(next.serverTime));setSolo({...solo,state:next});if(type==='next'){setAnswer('');soloExpiryRetryAt.current=0;}const score=next.correct*(solo.options?.points||1);if(next.done&&score>best){setBest(score);writeLocal(solo.bestKey||'horoof-best',String(score));}});
// One redraw at each whole second of the running countdown, at the same moment on every screen; none while nothing counts.
const countdown:number|null=page==='solo'?(solo?.state?.feedback||solo?.state?.done?null:solo?.state?.deadline??null):page==='room'&&!state?.paused?state?.current?.deadline??null:null;
useEffect(()=>{
 if(!countdown)return;
 let timer:ReturnType<typeof setTimeout>;
 const tick=()=>{setNow(Date.now());timer=setTimeout(tick,clock.current.untilNextSecond(countdown));};
 tick();return()=>clearTimeout(timer);
},[countdown]);
useEffect(()=>{if(page==='solo'&&solo?.state?.deadline&&!solo.state.feedback&&!solo.state.done&&now+clock.current.offset>=solo.state.deadline&&!busyRef.current&&now>=soloExpiryRetryAt.current){soloExpiryRetryAt.current=now+5000;void soloStep('answer');}},[now,solo?.state?.deadline,page]);
const lockedSettings=modal==='roomSettings'&&state?.status!=='waiting';
const field=(label:string,child:ReactNode,hint?:string)=><Field label={label} hint={hint}>{child}</Field>;
const toggle=(label:string,key:keyof Config,hint?:string)=><label className="toggle-row"><span>{label}{hint&&<small>{hint}</small>}</span><input type="checkbox" checked={!!config[key]} onChange={e=>setConfig({...config,[key]:e.target.checked})}/><i/></label>;
const settingsForm=<><div className="form-grid">{field('اسم المضيف',<input value={config.hostName} maxLength={20} onChange={e=>setConfig({...config,hostName:e.target.value})}/>)}{field('اسم المسابقة',<input value={config.competitionName} maxLength={40} onChange={e=>setConfig({...config,competitionName:e.target.value})}/>)}{(local||modal==='roomSettings')&&field('اسم الفريق الأخضر · من أعلى إلى أسفل',<input className="team-name-input green" placeholder="اكتب اسم الفريق" value={config.teamNames[0]} maxLength={30} onChange={e=>setConfig({...config,teamNames:[e.target.value,config.teamNames[1]]})}/>)}{(local||modal==='roomSettings')&&field('اسم الفريق البرتقالي · من اليسار إلى اليمين',<input className="team-name-input orange" placeholder="اكتب اسم الفريق" value={config.teamNames[1]} maxLength={30} onChange={e=>setConfig({...config,teamNames:[config.teamNames[0],e.target.value]})}/>)}{field('حجم اللوحة',<div className="segments">{[4,5,6].map(n=><button type="button" key={n} disabled={lockedSettings} aria-pressed={config.size===n} className={config.size===n?'active':''} onClick={()=>setConfig({...config,size:n as 4|5|6})}>{digits(n)} × {digits(n)}</button>)}</div>)}{field('نمط اللعب',<select disabled={lockedSettings} value={config.mode} onChange={e=>setConfig({...config,mode:e.target.value as any})}><option value="standard">المسابقة الجماعية</option><option value="hidden">تحدي المجهول · اكشف الحرف باختياره</option></select>)}{field('الاختيار الأول',<select value={config.firstChoice} onChange={e=>setConfig({...config,firstChoice:e.target.value as any})}><option value="host">يختار المضيف الحرف الأول</option><option value="random">فريق عشوائي يختار أولًا</option></select>)}{field('وقت الإجابة',<select value={config.timerSeconds} onChange={e=>setConfig({...config,timerSeconds:+e.target.value})}>{[0,15,30,45,60,90].map(n=><option key={n} value={n}>{n?digits(n)+' ثانية':'دون مؤقت'}</option>)}</select>)}</div><p className="rule-note random-questions-note"><Trophy size={17}/> الفريق يكسب الجولة إذا فاز بلعبتين، ويكسب المسابقة إذا فاز بجولتين (2–0 أو 2–1).</p><p className="rule-note"><Sparkles size={17}/> الأسئلة لا تتكرر. لكل فريق تلميح واحد في كل لعبة، يطلبه بعد ضغط الجرس عندما يكون الدور لفريقه.</p><p className="rule-note automatic-turn-note"><Timer size={17}/> عند الخطأ أو انتهاء الوقت، تبدأ فرصة الفريق الآخر تلقائيًا دون ضغط الجرس، ويبدأ مؤقته إذا كان مفعّلًا.</p>{toggle('اكتشاف الفوز تلقائيًا','automaticVictory')}{toggle('عرض السؤال على الشاشة العامة','showQuestion')}{toggle('المؤثرات الصوتية','sound')}{toggle('موسيقى الخلفية','music','نغمة هادئة تُشغّل بعد بدء اللعب')}<p className="rule-note"><Info size={16}/> تظهر الإجابة كاملة، ويُحسب الحرف بعد تجاهل «الـ» التعريف.</p></>;
const [hostSimple,setHostSimple]=useState(()=>{const saved=readLocal('horoof-host-view');return saved?saved==='simple':typeof window!=='undefined'&&window.innerWidth<=700;});
 const setHostView=(simple:boolean)=>{setHostSimple(simple);writeLocal('horoof-host-view',simple?'simple':'full');setModal('');};
 const isHost=session?.role==='host',isPlayer=session?.role==='player',current=state?.current,teams=state?.teams||[],letter=state?.cells.find((c:any)=>c.id===current?.cellId)?.letter;
const roundOver=['roundComplete','matchComplete'].includes(state?.status),answering=roundOver?null:current?.winner;
const teamTurn=!!answering&&(state?.status==='opponent'||answering.participantId==='team:'+answering.team);
const answeringName=teamTurn?(teams.find((team:any)=>team.id===answering.team)?.name||answering.name):answering?.name;
const lastResult=state?.lastResult?.question?.answer?state.lastResult:null,resultMatchesCurrent=!!lastResult&&lastResult.questionId===current?.id;
const publicAnswer=!!current?.answerRevealed&&current?.question?.answer&&!resultMatchesCurrent?current.question.answer:null;
const categoryHelp=state?.categoryHelp&&state.categoryHelp.round===state.round?state.categoryHelp:{round:state?.round,used:{a:false,b:false},pending:null};
const helpPending=categoryHelp.pending,helpTeam=teams.find((t:any)=>t.id===helpPending?.team);
const helpCategories:string[]=Array.isArray(state?.preQuestionCategories)?state.preQuestionCategories:[];
const helpWindow=!!current&&['buzzing','answering','opponent'].includes(state?.status);
const hintTurn=(team?:TeamId)=>!!team&&['answering','opponent'].includes(state?.status)&&current?.winner?.team===team;
const helpAvailable=helpWindow&&!state?.paused&&!helpPending&&!!current&&!current.hint&&current.hasHint;
const helpRequestContext={round:state?.round,cellId:current?.cellId||state?.preSelectedCellId};
const helpPendingContext=helpPending?{round:categoryHelp.round,requestId:helpPending.requestId,cellId:helpPending.cellId}:{};
const categoryHelpUsed=(team?:TeamId)=>!!(team&&categoryHelp.used?.[team]);
const canRequestHelp=(team?:TeamId)=>!!team&&helpAvailable&&hintTurn(team)&&!categoryHelpUsed(team)&&connected&&!busy;
const helpHint=!helpWindow?'يتاح التلميح بعد ضغط الجرس للفريق صاحب الدور.':current?.hint?'ظهر تلميح هذا السؤال.':!current?.hasHint?'لا يوجد تلميح لهذا السؤال.':state?.paused?'يتاح التلميح بعد استئناف اللعب.':'تظهر للجميع جملة تقرّب الإجابة، ويزيد وقت الفريق 10 ثوانٍ.';
useEffect(()=>{setHelpCategory('');},[helpPending?.requestId]);
useEffect(()=>{if(isHost&&helpPending?.requestId)notify('طلب '+(helpTeam?.name||'الفريق')+' مساعدة اختيار فئة. اختر الفئة المطلوبة من لوحة المساعدة.');},[isHost,helpPending?.requestId]);
const canBuzz=!!current&&state?.status==='buzzing'&&!state?.paused&&!helpPending&&!current?.failedTeams?.includes(session?.team)&&connected;
// The bell stays pressable while a question is up even if this phone has not yet heard that the bells
// opened or its socket is reconnecting: the server decides, and a press it refuses changes nothing.
const buzzTappable=!!current&&['question','buzzing'].includes(state?.status)&&!state?.paused&&!helpPending&&!current?.winner&&!current?.failedTeams?.includes(session?.team);
/** The team the bell is talking about; its colour rings the bell. */
const bellTeam=!canBuzz&&connected?teams.find((t:any)=>t.id===(roundOver?state.matchWinner||state.roundWinner:answering?answering.team:!current?lastResult?.team:null)):null;
const buzzerCopy=(()=>{
 if(!connected)return ['الاتصال منقطع','بانتظار عودة الاتصال'];
 if(buzzPending&&!answering)return ['وصلت ضغطتك…','بانتظار تأكيد الخادم'];
 if(state?.paused)return ['استراحة قصيرة','نعود للتحدي بعد استئناف المسابقة'];
 if(helpPending)return ['بانتظار اختيار المضيف','يظهر سؤال جديد وتُفتح الأجراس بعد اختيار الفئة'];
 if(roundOver)return [teams.find((t:any)=>t.id===(state.matchWinner||state.roundWinner))?.name||'انتهت اللعبة',state.status==='matchComplete'?'أبطال المسابقة!':state.setWinner?'يكسب الجولة!':'يكسب اللعبة!'];
 if(publicAnswer)return [publicAnswer,'هذه هي الإجابة'];
 if(lastResult&&!current)return [lastResult.question.answer,state.chooser===session?.team?'صحيحة! دوركم تختارون':'إجابة صحيحة لـ '+(teams.find((t:any)=>t.id===lastResult.team)?.name||'الفريق')];
 if(canBuzz)return ['اضغط الجرس!','الفرصة الآن لك'];
 if(teamTurn)return ['الدور مع '+answeringName,answering.team===session?.team?'دور فريقك، أجيبوا!':'انتظروا دوركم'];
 if(answering)return ['الجرس مع '+answeringName,answering.participantId===session?.participantId?'أنت الأسرع، أجب!':answering.team===session?.team?'فريقك يجيب الآن':'انتظر دورك'];
 if(state?.status==='selecting')return state.chooser===session?.team?['دوركم تختارون','قولوا للمضيف الحرف اللي تبونه']:['بانتظار الحرف','المضيف يختار الحرف'];
  if(state?.status==='preQuestion')return ['جهّز فريقك','المساعدة متاحة الآن، والجرس يفتح عند ظهور السؤال'];
 if(state?.status==='question')return ['الجرس مغلق مؤقتًا','بانتظار أن يعيد المضيف فتح الجرس'];
 if(state?.status==='resolved')return ['انتهت فرص الإجابة','بانتظار سؤال آخر أو اختيار حرف جديد'];
 if(current?.failedTeams?.includes(session?.team))return ['الفرصة للفريق الآخر','انتهت فرصة فريقك في هذا السؤال'];
 if(state?.status==='opponent')return ['دور الفريق الآخر','تنتقل فرصة الإجابة تلقائيًا دون ضغط الجرس'];
 return ['استعد للتحدي','بانتظار بدء الجولة واختيار حرف'];
})();
const myTeam=teams.find((t:any)=>t.id===session?.team),remaining=roundOver?null:state?.paused&&state?.pauseRemaining!==null&&state?.pauseRemaining!==undefined?Math.ceil(state.pauseRemaining/1000):current?.deadline?Math.min((state.config.timerSeconds||Infinity)+(current.hint?HINT_EXTRA_SECONDS:0),Math.max(0,Math.ceil((current.deadline-(now+clock.current.offset))/1000))):null;
const resultCard=lastResult?<CorrectAnswerResult key={lastResult.questionId} result={lastResult} teams={teams}/>:null;
const categoryHelpPanel=<section className="category-help-panel" aria-labelledby="category-help-heading"><div className="category-help-heading"><HelpCircle size={19}/><h3 id="category-help-heading">تلميح للإجابة</h3></div><p className="category-help-intro">مرة واحدة لكل فريق في كل لعبة، بعد ضغط الجرس للفريق صاحب الدور.</p><div className="category-help-teams">{teams.map((team:any)=>{const used=categoryHelpUsed(team.id);return <div className={'category-help-team '+(used?'used':'')} key={team.id} style={{borderColor:team.color}}><div><b style={{color:team.color}}>{team.name}</b><span className="category-help-credit">{used?'استُخدم في هذه اللعبة':'متاح في هذه اللعبة'}</span></div><button className="pale-btn" disabled={!canRequestHelp(team.id)} onClick={()=>action('useHint',{...helpRequestContext,team:team.id})}><HelpCircle size={15}/>{used?'استُخدم':'إظهار التلميح'}</button></div>;})}</div><p className="category-help-hint">{helpHint}</p></section>;
const hintUsedByMe=categoryHelpUsed(session?.team);
const playerHintButton=current?.hint&&!roundOver?<div className="player-hint-btn shown" role="status" dir="rtl"><p className="answer-hint">تلميح: <b>{current.hint}</b></p></div>:<button className={'player-hint-btn '+(canRequestHelp(session?.team)?'ready':'')} disabled={!canRequestHelp(session?.team)} onClick={()=>action('useHint',helpRequestContext)}><HelpCircle size={20}/><span>{hintUsedByMe?'استخدمتوا التلميح في هذه اللعبة':helpWindow&&!current.hasHint?'لا يوجد تلميح لهذا السؤال':'تلميح'}</span></button>;
 // Simple host view for a phone: board on top, one card with only the next step, a short bar below.
 const hostLocked=busy||state?.paused||!connected||!!helpPending;
 const hostCard=(()=>{
  if(!state)return null;
  if(state.status==='waiting')return <><h2>الجميع جاهز؟</h2>{!state.local&&<button className="hm-code" onClick={()=>setModal('share')}><small>رمز المسابقة</small><b>{session?.code}</b><span>المنضمون {digits(state.participants?.length||0)}</span></button>}<button className="hm-big primary" disabled={busy||!connected} onClick={()=>action('start')}><Play size={22}/> ابدأ الجولة</button></>;
  if(roundOver)return <h2>انتهت اللعبة</h2>;
  if(state.status==='selecting')return <>{lastResult&&<p className="hm-last">إجابة صحيحة · <b>{lastResult.question.answer}</b></p>}<h2>{state.chooser?<>دور <b style={{color:teams.find((t:any)=>t.id===state.chooser)?.color}}>{teams.find((t:any)=>t.id===state.chooser)?.name}</b> يختار الحرف</>:'اختر الحرف الأول'}</h2><p className="hm-note">اضغط الحرف من اللوحة فوق</p></>;
  if(state.status==='preQuestion')return <><h2>الحرف جاهز</h2><button className="hm-big primary" disabled={hostLocked} onClick={()=>action('beginQuestion')}><Eye size={22}/> اعرض السؤال</button><button className="hm-small" disabled={hostLocked} onClick={()=>action('cancel')}><X size={16}/> إلغاء الحرف</button></>;
  if(!current)return null;
  const team=answering&&teams.find((t:any)=>t.id===answering.team);
  return <>
   <div className="hm-qhead"><span className="letter-pill">حرف {displayLetter(letter)}</span>{remaining!==null&&<b className={'hm-timer '+(remaining<=5?'urgent':'')}><Timer size={18}/>{digits(remaining)}</b>}</div>
   <p className="hm-question">{current.question.text}</p>
   <button className="hm-answer" onClick={()=>setModal(modal==='answer'?'':'answer')}>{modal==='answer'?<><small>الإجابة</small><b>{current.question.answer}</b></>:<><EyeOff size={16}/> اضغط لرؤية الإجابة</>}</button>
   {current.hint&&<p className="hm-note">تلميح ظاهر: <b>{current.hint}</b></p>}
   {state.status==='question'&&!answering&&<button className="hm-big primary" disabled={hostLocked} onClick={()=>action('open')}><BellRing size={22}/> افتح الأجراس</button>}
   {state.status==='buzzing'&&<><div className="buzzing-live"><span/> الأجراس مفتوحة</div>{state.local&&<div className="hm-buzz">{teams.filter((t:any)=>!current.failedTeams.includes(t.id)).map((t:any)=><button key={t.id} style={{borderColor:t.color,color:t.color}} disabled={hostLocked} onClick={()=>action('buzz',{team:t.id})}><BellRing size={16}/>{t.name}</button>)}</div>}</>}
   {answering&&<><p className="hm-who" style={{borderColor:team?.color}}>يجيب الآن <b style={{color:team?.color}}>{answeringName}</b></p><div className="hm-judge"><button className="correct-btn" disabled={hostLocked} onClick={()=>action('correct')}><Check size={26}/> صحيحة</button><button className="incorrect-btn" disabled={hostLocked} onClick={()=>action('incorrect')}><X size={26}/> خاطئة</button></div></>}
   {state.status==='resolved'&&<><p className="hm-note">ما أحد جاوب. {current.answerRevealed?'ظهرت الإجابة للجميع.':''}</p>{!current.answerRevealed&&<button className="hm-small" disabled={busy||!connected} onClick={()=>action('reveal')}><Eye size={16}/> اكشف الإجابة للجميع</button>}</>}
   <div className="hm-row"><button className="hm-small" disabled={hostLocked} onClick={()=>action('replace')}><RefreshCw size={16}/> سؤال آخر</button><button className="hm-small" disabled={hostLocked} onClick={()=>action('cancel')}><X size={16}/> إلغاء الحرف</button></div>
  </>;
 })();
 const hostMobileView=state?<main className="host-mobile">
  <div className="hm-score">{teams.map((t:any)=><div key={t.id} style={{borderColor:t.color}}><b style={{color:t.color}}>{t.name}</b><span>{digits(t.roundWins||0)}<small> ألعاب · جولات {digits(t.setWins||0)}</small></span></div>)}</div>
  <div className={'hm-board '+(state.paused?'paused-board':'')}><Board state={state} compact disabled={!isHost||busy||!connected||state.paused||!!helpPending||state.status!=='selecting'} onSelect={selectCell} pendingId={pendingCell}/>{state.paused&&<div className="pause-overlay"><Pause size={34}/><h2>استراحة</h2></div>}</div>
  <section className="hm-card">{hostCard}</section>
  {state.status!=='waiting'&&!roundOver&&<nav className="hm-bar"><button disabled={busy||!connected} onClick={()=>action(state.paused?'resume':'pause')}>{state.paused?<Play size={18}/>:<Pause size={18}/>}<span>{state.paused?'متابعة':'استراحة'}</span></button><button disabled={busy||!connected||!!helpPending} onClick={()=>action('undo')}><RotateCcw size={18}/><span>تراجع</span></button>{!state.local&&<button onClick={()=>setModal('share')}><Users size={18}/><span>المشاركون {digits(state.participants?.length||0)}</span></button>}<button onClick={()=>setModal('options')}><Settings size={18}/><span>المزيد</span></button></nav>}
  <button className="hm-switch" onClick={()=>setHostView(false)}>النسخة الكاملة للمقدم</button>
 </main>:null;

const header=<header className="site-header"><button className="brand" onClick={goHome}><span className="brand-hex">ح</span><span>حروف</span></button><div className="header-left"><span className="header-caption">جمعتكم أحلى، والتحدي أقوى</span><button title={config.sound?'كتم المؤثرات':'تفعيل المؤثرات'} aria-label={config.sound?'كتم المؤثرات':'تفعيل المؤثرات'} aria-pressed={config.sound} className="icon-btn" onClick={()=>setConfig({...config,sound:!config.sound})}>{config.sound?<Volume2 size={20}/>:<VolumeX size={20}/>}</button><button title="الإعدادات" aria-label="الإعدادات" className="icon-btn" onClick={()=>setModal('settings')}><Settings size={20}/></button></div></header>;
return <div className={'app page-'+page} dir="rtl"><Decorations/>{page!=='room'&&page!=='admin'&&header}
{page==='home'&&<><main className="home-main"><div className="eyebrow"><span/> المسابقة اللي تجمعنا <Sparkles size={14}/></div><Logo/><h1 className="home-heading">حرف واحد… وحماس ما ينتهي!</h1><p className="home-description">فريقان، حروف، وتحدٍ للآخر.<br className="mobile-break"/> اجمع أحبابك وخلّ المعرفة تصنع طريق الفوز.</p><div className="home-actions"><button className="start-button" onClick={()=>{setLocal(false);setPage('setup');}}><span className="button-icon"><Play size={23} fill="currentColor"/></span><span>بدء مسابقة<small>جهّز الفرق… وانطلقوا!</small></span><ArrowLeft size={22}/></button><button className="join-button" onClick={()=>{setJoinRole('player');setPage('join');}}><Users size={24}/><span>الانضمام إلى مسابقة</span><ArrowLeft size={20}/></button></div><div className="home-features"><span><Users size={15}/> للعائلة والأصدقاء</span><i/><span><Monitor size={15}/> للجوال والشاشة الكبيرة</span><i/><span><span className="tiny-hex">ح</span> 28 حرفًا من الحماس</span></div>{readLocal('horoof-session')&&<button className="resume-link" onClick={()=>{try{const s=JSON.parse(readLocal('horoof-session')!);setState(null);setSession(s);setPage('room');history.replaceState({},'',location.pathname+'?'+(s.role==='host'?'host':'join')+'='+s.code);}catch{}}}><RotateCcw size={15}/> العودة إلى المسابقة السابقة</button>}</main><nav className="home-nav" aria-label="اكتشف اللعبة"><button onClick={()=>setPage('admin')}><span className="nav-icon yellow"><BookOpen/></span><span>بوابة الأسئلة<small>المعرفة تبدأ من هنا</small></span><ChevronLeft size={18}/></button><button onClick={()=>setModal('settings')}><span className="nav-icon turquoise"><Settings/></span><span>الإعدادات<small>مسابقتكم على ذوقكم</small></span><ChevronLeft size={18}/></button><button onClick={()=>setPage('help')}><span className="nav-icon coral"><HelpCircle/></span><span>طريقة اللعب<small>دقيقة وتكونون جاهزين</small></span><ChevronLeft size={18}/></button><button onClick={()=>setPage('about')}><span className="nav-icon lilac"><Info/></span><span>حول اللعبة<small>كل حرف له حكاية</small></span><ChevronLeft size={18}/></button></nav><footer className="home-footer"><span>صُنعت لجمعتكم <span className="heart">♥</span></span><button onClick={()=>setModal('soloSetup')}>جرّب التحدي الفردي <ArrowLeft size={15}/></button><span>جاهزون للتحدي؟</span></footer></>}
{page==='setup'&&<main className="content-page setup-page"><button className="back-link" onClick={goHome}><ArrowRight size={18}/> الرئيسية</button><div className="page-title"><span className="section-icon"><Trophy/></span><div><h1>جهّزوا جمعتكم</h1><p>اختر الإعدادات، وخلّ الحماس يبدأ.</p></div></div><div className="mode-choice"><button aria-pressed={!local} className={!local?'selected':''} onClick={()=>setLocal(false)}><Radio/><span>مسابقة متصلة<small>أجراس حقيقية من جوالات المشاركين</small></span>{!local&&<Check/>}</button><button aria-pressed={local} className={local?'selected':''} onClick={()=>setLocal(true)}><Monitor/><span>لعب محلي<small>المضيف يدير الفريقين من جهاز واحد</small></span>{local&&<Check/>}</button></div><div className="settings-panel">{settingsForm}</div><div className="setup-bottom"><p><LockKeyhole size={16}/> الإجابات تظهر للمضيف فقط</p><button className="primary" disabled={busy||!teamNamesReady} onClick={createRoom}>{busy?'جارٍ إنشاء المسابقة…':teamNamesReady?'إنشاء المسابقة':'اكتب اسم الفريقين'}<ArrowLeft size={20}/></button></div></main>}
{page==='join'&&<main className="narrow-page"><button className="back-link" onClick={goHome}><ArrowRight size={18}/> الرئيسية</button><div className="join-card"><div className="section-icon">{joinRole==='host'?<Settings size={32}/>:<Users size={32}/>}</div><h1>{joinRole==='host'?'الانضمام كمضيف':'مكانك بين أحبابك'}</h1><p>{joinRole==='host'?'أدخل رمز المسابقة لفتح لوحة المضيف على هذا الجهاز.':'أدخل رمز المسابقة، واختر فريقك.'}</p><form onSubmit={e=>{e.preventDefault();void joinRoom();}}>{field('طريقة الانضمام',<div className="segments join-role-choice">{([['player','مشارك'],['host','مضيف']] as const).map(([role,label])=><button key={role} type="button" disabled={busy} aria-pressed={joinRole===role} className={joinRole===role?'active':''} onClick={()=>setJoinRole(role)}>{role==='host'?<Settings size={17}/>:<Users size={17}/>} {label}</button>)}</div>)}{field('رمز المسابقة',<input className="code-input" inputMode="numeric" autoComplete="off" aria-describedby="join-code-hint" placeholder="000 000" value={joinCode} disabled={busy} onChange={e=>setJoinCode(normalizeRoomCode(e.target.value))} required pattern="[0-9]{6}"/>)}{joinRole==='player'?<><p className="field-label">اختر فريقك</p><div className="team-picker">{(['a','b'] as TeamId[]).map((t,i)=><button type="button" key={t} disabled={busy} aria-pressed={joinTeam===t} className={joinTeam===t?'selected':''} onClick={()=>setJoinTeam(t)}><i style={{background:joinPreview?.teams?.[i].color||config.colors[i]}}/>{joinPreview?.teams?.[i].name||DEFAULT_CONFIG.teamNames[i]}{joinTeam===t&&<Check size={17}/>}</button>)}</div>{joinTeamUnnamed&&field('اسم فريقك',<input className="team-name-input" placeholder="اكتب اسم الفريق" value={joinTeamName} disabled={busy} onChange={e=>setJoinTeamName(e.target.value)} maxLength={30} required/>)}</>:<>{field('مفتاح المضيف',<input dir="ltr" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXXXXXX" value={joinKey} disabled={busy} maxLength={8} onChange={e=>setJoinKey(e.target.value.toUpperCase())} required/>)}<p className="host-join-note">مفتاح المضيف يظهر في نافذة المشاركين عند المضيف الحالي. رمز المسابقة وحده لا يكفي لأنه يُشارَك مع اللاعبين، والإجابات تظهر للمضيف فقط. تبقى المسابقة والمضيف الحالي متصلين.</p></>}<button className="primary full" disabled={busy||joinCode.length!==6||(joinRole==='player'?joinTeamUnnamed&&!joinTeamName.trim():!joinKey.trim())}>{busy?'جارٍ الانضمام…':joinRole==='host'?'الانضمام كمضيف':'أنا جاهز للتحدي'}<ArrowLeft size={20}/></button></form><p id="join-code-hint" className="muted small-text">{joinRole==='host'?'أدخل رمز المسابقة المكوّن من 6 أرقام ومفتاح المضيف. ستكمل من الجولة نفسها.':'اطلب الرمز المكوّن من 6 أرقام من المضيف. يمكنكم الانضمام من شبكات مختلفة مع اتصال بالإنترنت.'}</p></div></main>}
{page==='admin'&&<Admin onClose={goHome}/>}
{(page==='help'||page==='about')&&<main className="content-page info-page"><button className="back-link" onClick={goHome}><ArrowRight size={18}/> الرئيسية</button><Logo small/>{page==='help'?<><h1>من أول حرف… إلى طريق الفوز</h1><div className="how-grid">{[['1','كوّنوا فريقين','الفريق الأول يصل أعلى اللوحة بأسفلها، والفريق الثاني يصل اليسار باليمين. يظهر لون كل فريق واتجاهه بجانب اللوحة، ويظل الاتجاه ثابتًا عند تغيير الألوان.'],['2','اختاروا حرفًا','المضيف هو اللي يضغط الحرف على اللوحة. باختيار الحرف يظهر السؤال وتُفتح الأجراس تلقائيًا. بعد الإجابة الصحيحة يقول الفريق الناجح للمضيف الحرف التالي. في تحدي المجهول يظهر الحرف عند اختياره.'],['3','سابقوا إلى الجرس','تُفتح الأجراس تلقائيًا مع ظهور السؤال؛ أسرع ضغطة تصل تحجز فرصة الإجابة. يستطيع المضيف إغلاقها مؤقتًا وإعادة فتحها. قد تؤثر سرعة الاتصال في ترتيب الوصول.'],['4','جاوبوا واربطوا','تظهر الإجابة كاملة، ويُحسب الحرف بعد تجاهل «الـ» التعريف؛ مثلًا «الطنان» لحرف «ط». إجابة صحيحة تعني خلية لفريقكم، وأول طريق متصل من حد إلى الحد المقابل يفوز. يمكن أن يتعرج الطريق؛ التلامس عند الزاوية وحده لا يكفي.']].map(([n,t,d])=><article key={n}><b>{n}</b><h2>{t}</h2><p>{d}</p></article>)}</div><div className="info-box"><h2>كل فرصة لها حساب</h2><p>الضغط على الجرس لا يمنح الخلية. عند الخطأ أو انتهاء الوقت، تنتقل فرصة الإجابة فورًا إلى الفريق الآخر ويبدأ مؤقته إن كان مفعّلًا؛ يجيب الفريق مباشرة دون ضغط الجرس أو انتظار فتحه. عند اعتماد الإجابة الصحيحة، تظهر الإجابة للجميع وتبقى حتى السؤال التالي. إذا أخفق الفريقان تبقى الخلية بيضاء وتظهر الإجابة تلقائيًا؛ ثم يختار المضيف «سؤال آخر» للحرف نفسه فتُفتح الأجراس تلقائيًا، أو يلغي اختيار الحرف. لا يتكرر السؤال خلال المسابقة وجولاتها؛ إذا نفدت أسئلة حرف ما، اختر حرفًا آخر.</p><p>كل لوحة لعبة: أول فريق يكمّل طريقه يكسبها. الفريق اللي يكسب لعبتين يكسب الجولة وتصير النتيجة 1–0، وتبدأ جولة جديدة. أول فريق يكسب جولتين يكسب المسابقة. يحتفظ المضيف بإمكانية التراجع عن آخر حكم.</p><h2>تلميح للإجابة</h2><p>لكل فريق تلميح واحد في كل لعبة. يُطلب بعد ضغط الجرس عندما يكون الدور لفريقك: يضغط أحد أعضاء الفريق «تلميح»، أو يضغطه المضيف نيابة عن الفريق. تظهر للجميع جملة تقرّب الإجابة وتسهّلها، ويزيد وقت الفريق 10 ثوانٍ.</p><h2>التحدي الفردي</h2><p>افتراضيًا 10 أسئلة بلا مؤقت ونقطة لكل إجابة صحيحة. يمكنك تغيير العدد والوقت والنقاط قبل البدء؛ الفئة والصعوبة عشوائيتان. تُقبل في التحدي الفردي الإجابة الكاملة والبدائل المقبولة لها. تحفظ أفضل نتيجة لكل إعداد على هذا الجهاز. تحتاج جميع أوضاع اللعب إلى اتصال بالإنترنت لحفظ تقدمك ومزامنة الإجابات.</p></div><button className="primary" onClick={()=>setPage('setup')}>فهمناها، لنبدأ <Play size={18}/></button></>:<><h1>جمعتكم هي الحكاية</h1><p className="about-lead">تجربة عربية للعائلة والأصدقاء، يجتمع فيها حب المعرفة مع حماس المنافسة. استضافوا المسابقة، اختاروا فرقكم، واصنعوا طريقكم حرفًا حرفًا.</p><div className="info-box"><h2>أسئلة متنوعة لكل جمعة</h2><p>{stats?<><strong>{questionCountLabel(stats.published)} متاح للعب</strong>، موزعة على الحروف العربية.</>:'جارٍ التحقق من عدد الأسئلة المتاحة…'} الفئة والصعوبة عشوائيتان في كل سؤال، لتتنوع المعرفة من الثقافة العامة والعلوم إلى الأمثال الشعبية. ولكل فريق تلميح واحد للإجابة في كل جولة.</p><h2>ثلاث طرق للمشاركة</h2><p>استضف مسابقة بأجراس من هواتف المشاركين، أو أدر الفريقين من جهاز واحد، أو اختبر معرفتك في التحدي الفردي. يمكنك فتح شاشة عرض منفصلة ليراها الجميع.</p><h2>أكملوا التحدي براحتكم</h2><p>احفظوا رابط المسابقة ورمزها للعودة إليها. عند انقطاع الاتصال تتوقف الأوامر إلى أن يعود، وتظهر آخر حالة وصلت. جميع أوضاع اللعب تحتاج إلى الإنترنت، وتُستخدم الأسئلة الجديدة في الاختيارات التالية بعد نشرها.</p></div></>}</main>}
{page==='solo'&&solo&&<main className="narrow-page solo-page"><button className="back-link" onClick={goHome}><ArrowRight size={18}/> الرئيسية</button><div className="solo-top"><span><UserRound size={18}/> التحدي الفردي</span><span><Trophy size={18}/> أفضل نتيجة: {digits(best)} / {digits(solo.state.total*(solo.options?.points||1))}</span></div><section className="solo-card">{solo.state.done?<><span className="result-trophy">🏆</span><h1>تحدٍ جميل!</h1><p>أجبت بشكل صحيح عن</p><strong className="big-result">{digits(solo.state.correct)} <small>/ {digits(solo.state.total)}</small></strong><p>{solo.state.correct/solo.state.total>=.7?'معرفتك تستحق التصفيق 👏':'كل حرف فرصة جديدة للمعرفة!'}</p><p className="muted">رصيدك: {pointsLabel(solo.state.correct*(solo.options?.points||1))}</p><button className="primary full" onClick={startSolo}>تحدٍ جديد <RefreshCw size={18}/></button></>:<><div className="question-meta"><span>السؤال {digits(solo.state.index)} من {digits(solo.state.total)}</span><span>{solo.state.question.category}</span>{solo.state.deadline&&<b className="solo-timer"><Timer size={14}/>{digits(Math.min(solo.options?.timerSeconds||Infinity,Math.max(0,Math.ceil((solo.state.deadline-now-clock.current.offset)/1000))))} ث</b>}</div><div className="progress"><i style={{width:solo.state.index/solo.state.total*100+'%'}}/></div><span className="solo-letter">{displayLetter(solo.state.question.letter)}</span><p className="muted">حرف الإجابة بعد تجاهل «الـ» التعريف: {displayLetter(solo.state.question.letter)}</p><h1>{solo.state.question.text}</h1><form onSubmit={e=>{e.preventDefault();soloStep('answer');}}><input ref={soloAnswerRef} aria-label="إجابتك" maxLength={160} autoComplete="off" placeholder="اكتب إجابتك هنا…" value={answer} onChange={e=>setAnswer(e.target.value)} disabled={!!solo.state.feedback||busy} autoFocus/>{!solo.state.feedback&&<button className="primary full" disabled={busy||!answer.trim()}>تأكيد الإجابة <Check size={19}/></button>}</form>{solo.state.feedback&&<div role="status" aria-live="polite" className={'answer-feedback '+(solo.state.feedback.correct?'right':'wrong')}><b>{solo.state.feedback.correct?'إجابة صحيحة، أحسنت!':'الإجابة الصحيحة هي:'}</b><p>{solo.state.feedback.answer}</p><button className="primary full" disabled={busy} onClick={()=>soloStep('next')}>{solo.state.index===solo.state.total?'عرض النتيجة':'السؤال التالي'}<ArrowLeft size={18}/></button></div>}</>}</section></main>}
{page==='room'&&<>{!state?<div className="loading-screen"><span className="brand-hex">ح</span><h2>نجهّز ساحة الحروف…</h2><p>{connected?'جارٍ تحميل المسابقة':'جارٍ الاتصال بالخادم'}</p><button className="pale-btn" onClick={goHome}>العودة للرئيسية</button></div>:<><header className="room-header"><button className="brand" onClick={goHome}><span className="brand-hex">ح</span><span>حروف</span></button><span className="room-name">{state.config.competitionName} <i/> {state.local?'لعب محلي':'مسابقة متصلة'} <i/> {isHost?'لوحة المضيف':isPlayer?'المشارك':'شاشة العرض'}</span><div className="room-tools"><span className={'connection '+(connected?'online':'offline')}>{connected?<Wifi size={14}/>:<WifiOff size={14}/>} {connected?'متصل':'الاتصال منقطع'}</span>{!state.local&&<button className="room-code" onClick={()=>setModal('share')}>رمز المسابقة <b>{session?.code}</b><Users size={16}/></button>}<button title="ملء الشاشة" aria-label="تبديل ملء الشاشة" className="icon-btn" onClick={toggleFullscreen}><Maximize size={18}/></button>{isHost&&<button className="pale-btn" onClick={()=>{setConfig({...state.config,category:'all',difficulty:'all',transferBehavior:'opponent'});setModal('options');}}><Settings size={16}/> خيارات</button>}</div></header>{!connected&&<div className={'network-warning'+(isPlayer?' floating':'')}><WifiOff size={17}/> انقطع الاتصال. آخر حالة محفوظة؛ الأوامر معلّقة حتى إعادة الاتصال تلقائيًا.</div>}
{isPlayer?<main className="player-screen"><div className="player-top">{remaining!==null&&<span className={'player-timer '+(remaining<=5?'urgent':'')}><Timer size={18}/>{digits(remaining)}</span>}<div className="player-score">{teams.map((t:any)=><span key={t.id}><i style={{background:t.color}}/>{digits(t.roundWins||0)}<small>جولات {digits(t.setWins||0)}</small></span>)}</div><h1 style={{color:myTeam?.color}}>{myTeam?.name}</h1></div><div className="player-board" aria-hidden="true"><Board state={state} disabled compact/></div><button className={'buzzer '+(canBuzz?'ready':'')+(buzzPending?' pending':'')+(bellTeam||publicAnswer?' news':'')} style={bellTeam?{borderColor:bellTeam.color}:undefined} disabled={!buzzTappable} aria-busy={buzzPending} onPointerDown={pressBuzzer} onClick={pressBuzzer}><BellRing size={54}/><strong className={buzzerCopy[0].length>17?'long':''}>{buzzerCopy[0]}</strong><span>{buzzerCopy[1]}</span></button><p className="player-live" role="status">{canBuzz?'':buzzerCopy.join('، ')}</p>{playerHintButton}</main>:isHost&&hostSimple?hostMobileView:<main className="game-layout"><section className="board-column"><div className="board-topline"><span><span className="live-dot"/>{state.config.mode==='hidden'?'تحدي المجهول':'المسابقة الجماعية'} · {state.local?'محلي':'متصل'}</span><span>{state.paused?'متوقفة مؤقتًا':helpPending?'بانتظار اختيار الفئة':phaseNames[state.status]}</span></div><div className={'board-wrap '+(state.paused?'paused-board':'')}><Board state={state} disabled={!isHost||busy||!connected||state.paused||!!helpPending||state.status!=='selecting'} onSelect={selectCell} pendingId={pendingCell}/>{state.paused&&<div className="pause-overlay"><Pause size={44}/><h2>استراحة قصيرة</h2><span>نعود للحماس بعد قليل</span></div>}</div><div className="board-caption"><span className="mini-boundary" style={{background:teams[0]?.color}}/> <b style={{color:teams[0]?.color}}>{teams[0]?.name}</b> <DirectionLabel vertical/> <i/><span className="mini-boundary" style={{background:teams[1]?.color}}/> <b style={{color:teams[1]?.color}}>{teams[1]?.name}</b> <DirectionLabel vertical={false}/> <span className="board-rule">الحرف بعد تجاهل «الـ» التعريف</span></div>{current&&!resultMatchesCurrent&&<section className="public-question"><div className="question-label"><span className="letter-pill">حرف {displayLetter(letter)}</span><span>{current.question.category}</span>{remaining!==null&&<b className={'timer-pill '+(remaining<=5?'urgent':'')}><Timer size={30}/>{digits(remaining)} ث</b>}</div>{(isHost||state.config.showQuestion)&&<h2>{current.question.text}</h2>}{current?.hint&&<p className="answer-hint" dir="rtl">تلميح: <b>{current.hint}</b></p>}{answering&&<div className="buzzer-status" role="status" aria-live="polite" style={{background:teams.find((t:any)=>t.id===answering.team)?.color}}>{teamTurn?<Users size={30}/>:<BellRing size={30}/>}<span>{teamTurn?'الفرصة الآن مع ':'حق الإجابة مع '}<b>{answeringName}</b></span></div>}{publicAnswer&&<div className="revealed-answer" role="status"><span>الإجابة</span><strong>{publicAnswer}</strong></div>}</section>}{!roundOver&&resultCard}{!current&&state.status==='selecting'&&<div className="choose-prompt"><span className="prompt-icon"><Sparkles size={22}/></span><span>{state.chooser?<><b style={{color:teams.find((t:any)=>t.id===state.chooser)?.color}}>{teams.find((t:any)=>t.id===state.chooser)?.name}</b>، اختاروا الحرف التالي</>:<><b>حرفكم الأول… بداية الحماس</b><small>المضيف يختار خلية من اللوحة لبدء التحدي</small></>}</span></div>}</section><aside className="game-sidebar"><div className="round-title"><span>حروف مع أحبابك</span><h1>الجولة <em>{digits(state.set||1)}</em></h1><p>اللعبة {digits(Math.min(teams.reduce((sum:number,t:any)=>sum+(t.roundWins||0),0)+(roundOver?0:1),BOARDS_PER_SET*2-1))} · لعبتان تكسب الجولة، وجولتان تكسب المسابقة</p></div><div className="scoreboard">{teams.map((t:any,i:number)=><div key={t.id} className="team-score"><span className="score-hex" style={{background:t.color}} title="ألعاب الجولة الحالية">{digits(t.roundWins||0)}</span><b>{t.name}</b><small><DirectionLabel vertical={i===0}/></small><span className="set-wins">الجولات <b>{digits(t.setWins||0)}</b></span><span className="score-detail">{digits(state.cells.filter((c:any)=>c.owner===t.id).length)} خلية <i/> {digits(t.correctAnswers)} إجابة صحيحة</span></div>)}</div><div className="sidebar-divider"><span>ساحة التحدي</span></div>
{state.status==='waiting'&&<div className="waiting-panel"><Users size={29}/><h3>الجميع جاهز؟</h3><p>{state.local?'أدر الفريقين من هذا الجهاز. باختيار الحرف يظهر السؤال وتُفتح الأجراس، ثم سجّل الفريق الأسرع.':'دع الأصدقاء ينضمون برمز المسابقة ثم ابدأ الجولة.'}</p>{!state.local&&<button className="room-code-large" onClick={()=>setModal('share')}>{session?.code}<Copy size={17}/></button>}{isHost&&<button disabled={busy||!connected} className="primary full" onClick={()=>action('start')}>ابدأ الجولة <Play size={18}/></button>}</div>}
{!isHost&&state.status!=='waiting'&&<div className="display-status"><span className="status-hex">{current?displayLetter(letter):'ح'}</span><h2>{state.paused?'استراحة قصيرة':helpPending?'اختيار فئة المساعدة':phaseNames[state.status]}</h2><p>{helpPending?'بانتظار اختيار المضيف لفئة '+(helpTeam?.name||'الفريق'):answering?'الفرصة مع '+answeringName:state.status==='buzzing'?'من يسبق إلى الجرس؟':'كل حرف يقرّبكم للفوز'}</p></div>}
{isHost&&current&&!roundOver&&categoryHelpPanel}
{isHost&&state.status==='preQuestion'&&<div className="pre-question-controls"><h3>الحرف جاهز، والسؤال لم يظهر بعد</h3><p>امنح الفريقين فرصة لطلب مساعدة اختيار فئة. بعدها اعرض السؤال لتفتح الأجراس تلقائيًا.</p><button className="primary full" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('beginQuestion')}><Eye size={18}/> عرض السؤال وفتح الأجراس</button><button className="pale-btn full" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('cancel')}><X size={16}/> إلغاء اختيار الحرف</button></div>}
{isHost&&current&&!['roundComplete','matchComplete'].includes(state.status)&&<div className="host-controls"><div className="private-answer"><div><LockKeyhole size={14}/><span>للمضيف فقط</span><button title={modal==='answer'?'إخفاء الإجابة':'إظهار الإجابة'} aria-label={modal==='answer'?'إخفاء الإجابة':'إظهار الإجابة'} aria-pressed={modal==='answer'} className="icon-btn" onClick={()=>setModal(modal==='answer'?'':'answer')}>{modal==='answer'?<EyeOff size={17}/>:<Eye size={17}/>}</button></div><p>{modal==='answer'?current.question.answer:'اضغط العين لعرض الإجابة'}</p></div>{!helpPending&&state.status==='question'&&!answering&&<><p className="control-hint">{current.failedTeams.length?'فرصة حصرية للفريق الآخر':'الأجراس مغلقة مؤقتًا'}</p><button className="primary full" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('open')}><BellRing size={19}/> فتح الأجراس</button></>}{state.status==='buzzing'&&!helpPending&&<><div className="buzzing-live"><span/> الأجراس مفتوحة</div><button className="pale-btn full" disabled={busy||!connected||!!helpPending} onClick={()=>action('close')}>إغلاق الأجراس</button></>}{state.status==='buzzing'&&!helpPending&&<div className="local-buzz-controls"><small>{state.local?'سجّل ضغط الجرس':'جرس المضيف الاحتياطي'}</small><div>{teams.filter((t:any)=>!current.failedTeams.includes(t.id)).map((t:any)=><button key={t.id} style={{borderColor:t.color,color:t.color}} disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('buzz',{team:t.id})}><BellRing size={16}/>{t.name}</button>)}</div></div>}{answering&&<><div className="answering-box" style={{borderColor:teams.find((t:any)=>t.id===answering.team)?.color}}>{teamTurn?<Users size={20}/>:<BellRing size={20}/>}<span>{teamTurn?'دور الفريق تلقائيًا':'يجيب الآن'} <b style={{color:teams.find((t:any)=>t.id===answering.team)?.color}}>{answeringName}</b></span></div><div className="judge-buttons"><button className="correct-btn" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('correct')}><Check/> صحيحة</button><button className="incorrect-btn" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('incorrect')}><X/> خاطئة</button></div>{!current.failedTeams.length&&<button className="text-btn full" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('transfer')}><ArrowLeft size={15}/> نقل الفرصة للفريق الآخر</button>}</>}{state.status==='resolved'&&<div className="failed-panel"><h3>بقي الحرف بانتظاركم</h3><p>{current.answerRevealed?'ظهرت الإجابة تلقائيًا بعد انتهاء فرص الفريقين، ولم تُحتسب الخلية لأي فريق.':'لم تُحتسب الخلية لأي فريق.'}</p>{!current.answerRevealed&&<button className="pale-btn full" disabled={busy||!connected||!!helpPending} onClick={()=>action('reveal')}><Eye size={17}/> كشف الإجابة للجميع</button>}</div>}<div className="question-secondary"><button title="تحميل سؤال آخر وفتح الأجراس تلقائيًا" aria-label="تحميل سؤال آخر وفتح الأجراس تلقائيًا" disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('replace')}><RefreshCw size={15}/> سؤال آخر</button><button disabled={busy||state.paused||!connected||!!helpPending} onClick={()=>action('cancel')}><X size={15}/> إلغاء الحرف</button></div></div>}
{isHost&&state.status!=='waiting'&&!['roundComplete','matchComplete'].includes(state.status)&&<div className="host-bottom"><button className="pale-btn" disabled={busy||!connected} onClick={()=>action(state.paused?'resume':'pause')}>{state.paused?<Play size={16}/>:<Pause size={16}/>} {state.paused?'متابعة':'استراحة'}</button><button className="pale-btn" disabled={busy||!connected||!!helpPending} onClick={()=>action('undo')}><RotateCcw size={16}/> تراجع</button></div>}{isHost&&!state.config.automaticVictory&&!['waiting','roundComplete','matchComplete'].includes(state.status)&&<button className="text-btn full" disabled={busy||!connected||!!helpPending} onClick={()=>setModal('declare')}><Trophy size={16}/> إعلان الفائز يدويًا</button>}{!state.local&&<button className="participants-button" onClick={()=>setModal('share')}><Users size={17}/> المشاركون <b>{digits(state.participants?.length||0)}</b><ChevronLeft size={16}/></button>}{isHost&&!state.local&&<a className="display-link" href={'?display='+session?.code} target="_blank" rel="noreferrer"><Monitor size={16}/> فتح شاشة العرض <ArrowLeft size={14}/></a>}</aside></main>}
{['roundComplete','matchComplete'].includes(state.status)&&!isPlayer&&<div className="victory-overlay"><div className="confetti" aria-hidden="true">{Array.from({length:45},(_,i)=><i key={i} style={{left:(i*37%100)+'%',background:['#ffe169','#ff8d6a','#64d6bb','#b99bea'][i%4],animationDelay:(i%9)*-.4+'s',animationDuration:3+(i%4)*.5+'s'}}/>)}</div><section className="victory-card"><span className="result-trophy">🏆</span><div className="eyebrow">{state.status==='matchComplete'?'يا سلام على الأبطال!':state.setWinner?'جولة محسومة!':'طريق الحروف اكتمل!'}</div><h1 style={{color:teams.find((t:any)=>t.id===(state.matchWinner||state.roundWinner))?.color}}>{teams.find((t:any)=>t.id===(state.matchWinner||state.roundWinner))?.name}</h1><h2>{state.status==='matchComplete'?'أبطال المسابقة':state.setWinner?'يكسبون الجولة '+digits(state.set||1):'يكسبون اللعبة'}</h2>{resultCard}<div className="result-scores">{teams.map((t:any)=><span key={t.id}><b style={{color:t.color}}>{digits(state.setWinner?t.setWins||0:t.roundWins||0)}</b>{t.name}<small>{state.setWinner?'جولات':'ألعاب · الجولات '+digits(t.setWins||0)}</small></span>)}</div>{isHost&&<><button className="primary full" disabled={busy} onClick={()=>state.status==='roundComplete'?action('nextRound'):setPage('setup')}>{state.status==='roundComplete'?(state.setWinner?'الجولة التالية':'اللعبة التالية'):'مسابقة جديدة'}<ArrowLeft size={20}/></button><button className="text-btn" disabled={busy||!connected||!!helpPending} onClick={()=>action('undo')}><RotateCcw size={16}/> تصحيح الحكم الأخير</button></>}</section></div>}</>}</>}
{modal==='soloSetup'&&<Modal title="جهّز تحدّيك الفردي" onClose={()=>setModal('')}><p className="muted solo-setup-note">اختبر معرفتك، واكتب الإجابة كاملة؛ يُحسب الحرف بعد تجاهل «الـ» التعريف. الفئة والصعوبة عشوائيتان. أفضل نتيجة تُحفظ على جهازك بحسب العدد والوقت والنقاط.</p><div className="form-grid">{field('عدد الأسئلة',<select value={soloOptions.count} onChange={e=>setSoloOptions({...soloOptions,count:+e.target.value})}>{[5,10,20,30].map(n=><option key={n} value={n}>{questionCountLabel(n)}</option>)}</select>)}{field('وقت كل سؤال',<select value={soloOptions.timerSeconds} onChange={e=>setSoloOptions({...soloOptions,timerSeconds:+e.target.value})}>{[0,15,30,60].map(n=><option key={n} value={n}>{n?digits(n)+' ثانية':'دون مؤقت'}</option>)}</select>)}{field('نقاط الإجابة الصحيحة',<select value={soloOptions.points} onChange={e=>setSoloOptions({...soloOptions,points:+e.target.value})}>{[1,2,3].map(n=><option key={n} value={n}>{n===1?'نقطة واحدة':n===2?'نقطتان':'3 نقاط'}</option>)}</select>)}</div><button className="primary full" disabled={busy} onClick={startSolo}>بدء التحدي <Play size={17}/></button></Modal>}
{modal==='settings'&&<Modal title="على ذوق جمعتكم" onClose={()=>setModal('')} wide>{settingsForm}<button className="primary full" onClick={()=>{setModal('');notify('حُفظت إعدادات المسابقات الجديدة');}}>حفظ الإعدادات <Check size={18}/></button></Modal>}
{modal==='options'&&<Modal title="خيارات المسابقة" onClose={()=>setModal('')}><div className="option-list"><button onClick={()=>setHostView(!hostSimple)}><Monitor/> {hostSimple?'النسخة الكاملة للمقدم':'نسخة الجوال المبسطة للمقدم'} <ChevronLeft/></button><button onClick={()=>{setModal('roomSettings');}}><Settings/> إعدادات الغرفة الحالية <ChevronLeft/></button><button onClick={()=>{setModal('share');}}><Users/> المشاركون والانضمام <ChevronLeft/></button><button onClick={()=>action(state.paused?'resume':'pause')}><Pause/> {state.paused?'متابعة المسابقة':'إيقاف مؤقت'}</button><button disabled={busy||!connected||!!helpPending} onClick={()=>action('undo')}><RotateCcw/> التراجع عن آخر حكم</button><button onClick={goHome}><House/> العودة للرئيسية وحفظ المسابقة</button></div><p className="muted">حالة المسابقة محفوظة تلقائيًا على الخادم.</p></Modal>}
{modal==='roomSettings'&&<Modal title="إعدادات الغرفة الحالية" onClose={()=>setModal('')} wide>{state?.status!=='waiting'&&<p className="notice">حجم اللوحة والنمط ثابتان بعد بدء المسابقة. تقدر تغيّر أسماء الفريقين في أي وقت.</p>}{settingsForm}<button disabled={busy||!teamNamesReady} className="primary full" onClick={async()=>{const s=await action('updateSettings',{settings:{...config,category:'all',difficulty:'all',transferBehavior:'opponent'}});if(s)setModal('');}}>تطبيق على الغرفة <Check size={18}/></button></Modal>}
{modal==='share'&&session&&<Modal title="الجمعة ما تكمل إلا بكم" onClose={()=>setModal('')}><div className="share-room"><span className="muted">رمز المسابقة</span><strong>{session.code}</strong><div className="qr-code"><QRCodeSVG value={location.origin+'/?join='+session.code} size={148} bgColor="#fffdf7" fgColor="#513080"/></div><p>امسح الرمز أو افتح الرابط من جوالك</p><button className="primary full" onClick={()=>copy(location.origin+'/?join='+session.code)}>{copied===location.origin+'/?join='+session.code?<Check size={18}/>:<Copy size={18}/>} {copied===location.origin+'/?join='+session.code?'تم نسخ الرابط':'نسخ رابط الانضمام'}</button>{isHost&&state?.hostKey&&<><span className="muted">مفتاح المضيف · لا تشاركه مع اللاعبين</span><strong className="host-key" dir="ltr">{state.hostKey}</strong><button className="text-btn full host-join-copy" onClick={()=>copy(location.origin+'/?host='+session.code+'&key='+state.hostKey)}>{copied===location.origin+'/?host='+session.code+'&key='+state.hostKey?<Check size={17}/>:<Copy size={17}/>} {copied===location.origin+'/?host='+session.code+'&key='+state.hostKey?'تم نسخ رابط المضيف':'نسخ رابط الانضمام كمضيف'}</button></>}</div><div className="participants-list"><h3>أهل المسابقة · {digits(state?.participants?.length||0)}</h3>{!state?.participants?.length?<p className="muted">لم ينضم أحد بعد. أرسل الرابط لأحبابك.</p>:state?.participants.map((p:any)=><div key={p.id}><i style={{background:teams.find((t:any)=>t.id===p.team)?.color}}/><b>{p.name}</b>{isHost?<><select aria-label={'فريق '+p.name} disabled={busy||!!helpPending||current?.winner?.participantId===p.id} value={p.team} onChange={e=>run(async()=>applyRoomState(await api(`/rooms/${session.code}/participants/${p.id}`,{token:session.token,team:e.target.value})))}>{teams.map((t:any)=><option key={t.id} value={t.id}>{t.name}</option>)}</select><button className="remove-player icon-btn" title={'إزالة '+p.name} aria-label={'إزالة '+p.name} disabled={busy||!!helpPending||current?.winner?.participantId===p.id} onClick={()=>run(async()=>applyRoomState(await api(`/rooms/${session.code}/participants/${p.id}`,{token:session.token,remove:true})))}><X size={14}/></button></>:<small>{teams.find((t:any)=>t.id===p.team)?.name}</small>}<span className={'presence '+(p.connected?'online':'')}>{p.connected?'متصل':'غير متصل'}</span></div>)}</div><p className="muted small-text">شارك رابط الانضمام مع المشاركين، وافتح شاشة العرض على جهاز منفصل إذا أردت إخفاء إجابات المضيف.</p></Modal>}
{modal==='declare'&&<Modal title="من يستحق فوز الجولة؟" onClose={()=>setModal('')}><p className="muted">سيُحتسب انتصار جولة واحد للفريق المختار. يمكنك التراجع عن هذا الحكم.</p><div className="declare-teams">{teams.map((t:any)=><button key={t.id} className="pale-btn" style={{borderColor:t.color}} disabled={busy||!connected||!!helpPending} onClick={async()=>{await action('declare',{team:t.id});setModal('');}}><Trophy style={{color:t.color}}/>{t.name}</button>)}</div></Modal>}
{toast&&<div className="toast" role="status"><Info size={18}/>{toast}<button aria-label="إغلاق التنبيه" onClick={()=>setToast('')}><X size={16}/></button></div>}
</div>;
}
export default App;
