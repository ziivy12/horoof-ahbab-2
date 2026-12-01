import { useEffect, useRef, useState } from 'react';
import {API_ORIGIN} from './display';
import { ArrowRight, Search, Plus, X, Check, Upload, Download, LogOut, ShieldCheck, BookOpen, Eye, Pencil, CircleAlert, Ban, RefreshCw } from 'lucide-react';
import './Admin.css';
import {displayLetter} from './display';

type Question = { id?:string; letter:string; text:string; answer:string; variants:string[]; category:string; difficulty:string; status:string; verification:string; createdAt?:string; updatedAt?:string };
type Stats={published:number;draft:number;disabled:number;total:number;target:number;shortfall:number;letters:Record<string,number>;updatedAt:string};
const alphabet='ا ب ت ث ج ح خ د ذ ر ز س ش ص ض ط ظ ع غ ف ق ك ل م ن ه و ي'.split(' ');
const categories=['معرفة عامة','إسلاميات','اللغة العربية','أمثال شعبية','ألغاز','جغرافيا','علوم','تاريخ','حيوانات وطبيعة','رياضة','الحياة اليومية'];
const blank=():Question=>({letter:'ا',text:'',answer:'',variants:[],category:'معرفة عامة',difficulty:'medium',status:'draft',verification:''});
const statusName:Record<string,string>={published:'منشور',draft:'مسودة',disabled:'معطّل'};
const difficultyName:Record<string,string>={easy:'سهل',medium:'متوسط',hard:'صعب'};
const date=(value?:string)=>value?new Date(value).toLocaleDateString('ar',{day:'numeric',month:'long',year:'numeric'}):'—';

const readSession=(key:string)=>{try{return sessionStorage.getItem(key);}catch{return null;}};
const writeSession=(key:string,value:string)=>{try{sessionStorage.setItem(key,value);}catch{}};
const removeSession=(key:string)=>{try{sessionStorage.removeItem(key);}catch{}};
function useDialogFocus(active:boolean,selector:string,onClose:()=>void){
 const closeRef=useRef(onClose);closeRef.current=onClose;
 useEffect(()=>{
  if(!active)return;
  const panel=document.querySelector<HTMLElement>(selector),previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
  if(!panel)return;
  document.body.style.overflow='hidden';
  const items=()=>Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
  (items()[0]||panel).focus();
  const keydown=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();closeRef.current();}
   if(event.key==='Tab'){
    const controls=items(),first=controls[0],last=controls[controls.length-1];
    if(!first){event.preventDefault();panel.focus();return;}
    if(event.shiftKey&&(document.activeElement===first||document.activeElement===panel)){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&(document.activeElement===last||!panel.contains(document.activeElement))){event.preventDefault();first.focus();}
   }
  };
  document.addEventListener('keydown',keydown);
  return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',keydown);if(previous?.isConnected)previous.focus();};
 },[active,selector]);
}

export default function Admin({onClose}:{onClose:()=>void}) {
 const [token,setToken]=useState(()=>readSession('horoof-admin')||'');
 const [password,setPassword]=useState('');const [ownerAuth,setOwnerAuth]=useState(false);const [ownerAuthenticated,setOwnerAuthenticated]=useState(false);
 const [stats,setStats]=useState<Stats|null>(null);
 const [questions,setQuestions]=useState<Question[]>([]);
 const [search,setSearch]=useState('');const [letter,setLetter]=useState('');const [status,setStatus]=useState('');
 const [category,setCategory]=useState('');const [difficulty,setDifficulty]=useState('');
 const [editor,setEditor]=useState<Question|null>(null);const [variants,setVariants]=useState('');
 const [errors,setErrors]=useState<string[]>([]);const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(false);
 const [page,setPage]=useState(1);const [importReport,setImportReport]=useState<any>(null);
 const file=useRef<HTMLInputElement>(null);const [importBusy,setImportBusy]=useState(false);
 const busyRef=useRef(false),refreshVersion=useRef(0);const [editorSnapshot,setEditorSnapshot]=useState('');
 useDialogFocus(!!editor,'.admin-editor',()=>{if(!busyRef.current)setEditor(null);});
 useDialogFocus(!!importReport,'.admin-import-report',()=>setImportReport(null));
 async function request(url:string,opts:RequestInit={}) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   let res:Response;
   try{res=await fetch(API_ORIGIN+url,{cache:'no-store',credentials:'same-origin',...opts,signal:controller.signal,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{ }),...opts.headers}});}
   catch{throw new Error(controller.signal.aborted?'انتهت مهلة الاتصال. حاول مجددًا.':'تعذر الاتصال. تحقق من الإنترنت ثم حاول مجددًا.');}
   if(!(res.headers.get('content-type')||'').includes('application/json'))throw new Error('تعذر الوصول إلى بوابة الأسئلة. حاول مجددًا بعد قليل.');
   const data=await res.json();
   if(!res.ok){if(res.status===401&&token){removeSession('horoof-admin');setToken('');}throw Object.assign(new Error(data.error||'تعذر إكمال الطلب'),{errors:data.errors});}
   return data;
  }finally{clearTimeout(timer);}
 }
 async function refreshStats(){try{setStats(await request('/api/bank/stats'));}catch{}}
 async function refresh(){
  if(!token)return;
  const version=++refreshVersion.current;setLoading(true);
  try{const params=new URLSearchParams({search,letter,status,category,difficulty});const d=await request(`/api/admin/questions?${params}`);if(version===refreshVersion.current){setQuestions(d.questions);setPage(1);}}
  catch(e:any){if(version===refreshVersion.current)setNotice(e.message);}
  finally{if(version===refreshVersion.current)setLoading(false);}
 }
 useEffect(()=>{refreshStats();request('/api/health').then(d=>{setOwnerAuth(d.adminAuth==='site-owner');setOwnerAuthenticated(d.ownerAuthenticated===true);}).catch(()=>{});},[]);
 useEffect(()=>{++refreshVersion.current;const timer=setTimeout(refresh,250);return()=>{clearTimeout(timer);++refreshVersion.current;};},[token,search,letter,status,category,difficulty]);
 function edit(q:Question){const copy={...q,variants:[...(q.variants||[])]};setEditor(copy);setVariants(copy.variants.join('\n'));setEditorSnapshot(JSON.stringify(copy));setErrors([]);setNotice('');}
 async function login(e:React.FormEvent){e.preventDefault();if(busyRef.current)return;busyRef.current=true;setBusy(true);setNotice('');try{const r=await request('/api/admin/login',{method:'POST',body:JSON.stringify(ownerAuth?{}:{password})});writeSession('horoof-admin',r.token);setToken(r.token);setPassword('');}catch(e:any){setNotice(e.message);}finally{busyRef.current=false;setBusy(false);}}
 const draft=()=>({...editor,variants:variants.split('\n').map(v=>v.trim()).filter(Boolean)});
 const editorDirty=!!editor&&JSON.stringify(draft())!==editorSnapshot;
 async function save(){if(!editor)return;if(busyRef.current)return;busyRef.current=true;setBusy(true);setErrors([]);try{const q=await request('/api/admin/questions'+(editor.id?`/${editor.id}`:''),{method:editor.id?'PUT':'POST',body:JSON.stringify(draft())});edit(q);setNotice('تم حفظ السؤال. المسودات تحتاج إلى مراجعة ونشر.');await Promise.all([refresh(),refreshStats()]);}catch(e:any){setErrors(e.errors||[e.message]);}finally{busyRef.current=false;setBusy(false);}}
 async function validate(){if(!editor)return;if(busyRef.current)return;busyRef.current=true;setBusy(true);try{const r=await request('/api/admin/validate',{method:'POST',body:JSON.stringify(draft())});setErrors(r.errors);setNotice(r.errors.length?'':'اجتاز السؤال فحص الحرف والتكرار والحقول المطلوبة. راجع المعلومة قبل النشر.');}catch(e:any){setErrors([e.message]);}finally{busyRef.current=false;setBusy(false);}}
 async function changeStatus(q:Question,action:'publish'|'disable'){
  if(busyRef.current)return;busyRef.current=true;setBusy(true);setErrors([]);try{const result=await request(`/api/admin/questions/${q.id}/${action}`,{method:'POST'});if(editor?.id===q.id)edit(result);setNotice(action==='publish'?'نُشر السؤال وأصبح متاحًا للاختيارات الجديدة.':'تم تعطيل السؤال. السؤال الجاري في المسابقة يبقى محفوظًا.');await Promise.all([refresh(),refreshStats()]);}catch(e:any){setErrors(e.errors||[e.message]);setNotice([e.message,...(e.errors||[])].join(' — '));}finally{busyRef.current=false;setBusy(false);}
 }
 async function importFile(f?:File){if(!f)return;setImportBusy(true);setNotice('');try{const r=await request('/api/admin/import',{method:'POST',body:JSON.stringify({format:f.name.toLowerCase().endsWith('.csv')?'csv':'json',content:await f.text()})});setImportReport(r);await Promise.all([refresh(),refreshStats()]);}catch(e:any){setNotice(e.message);}finally{setImportBusy(false);if(file.current)file.current.value='';}}
 async function exportFile(format:'json'|'csv'){
  try{const res=await fetch(`${API_ORIGIN}/api/admin/export?format=${format}`,{headers:{Authorization:`Bearer ${token}`}});if(!res.ok)throw new Error('تعذر التصدير، تحقق من جلسة المشرف');const url=URL.createObjectURL(await res.blob());const a=document.createElement('a');a.href=url;a.download=`horoof-questions.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}catch(e:any){setNotice(e.message);}
 }
 const shown=questions.slice((page-1)*20,page*20);
 return <main className="admin-page" dir="rtl">
  <div className="admin-shell">
   <header className="admin-header"><div className="admin-heading"><span className="admin-brand-icon"><BookOpen size={26}/></span><div><span className="admin-kicker">حروف مع أحبابك · إدارة المحتوى</span><h1>بوابة الأسئلة</h1></div></div><div className="admin-header-actions">{token&&<button className="admin-text-button" onClick={()=>{removeSession('horoof-admin');setToken('');}}><LogOut size={17}/> خروج المشرف</button>}<button className="admin-back" onClick={onClose}><ArrowRight size={19}/> العودة إلى اللعبة</button></div></header>
   <section className="admin-stats" aria-label="إحصاءات بنك الأسئلة">
    <div><span>أسئلة منشورة قابلة للعب</span><strong>{stats?.published.toLocaleString('en')??'—'}</strong><small>العدد الفعلي في البنك</small></div>
    <div><span>بانتظار المراجعة</span><strong>{stats?.draft.toLocaleString('en')??'—'}</strong><small>مسودات غير متاحة للعب</small></div>
    <div><span>الحروف المغطّاة</span><strong>{stats?Object.values(stats.letters).filter(count=>count>0).length.toLocaleString('en'):'—'} <small>/ 28</small></strong><small>حروف لها أسئلة منشورة</small></div>
    <div className="admin-update"><RefreshCw size={22}/><span>آخر تحديث للبنك</span><b>{date(stats?.updatedAt)}</b><small>تحديثات محفوظة على الخادم</small></div>
   </section>
   {notice&&<div className="admin-notice" role="status"><CircleAlert size={18}/><span>{notice}</span><button aria-label="إغلاق الإشعار" onClick={()=>setNotice('')}><X size={16}/></button></div>}
   {!token?<section className="admin-login"><span className="admin-lock"><ShieldCheck size={34}/></span><span className="admin-kicker">مساحة خاصة بالمشرف</span><h2>سؤال جيد… منافسة أجمل</h2><p>سجّل الدخول لإضافة الأسئلة ومراجعتها ونشرها.<br/>تصل التحديثات إلى اختيارات الأسئلة الجديدة تلقائيًا.</p><form onSubmit={login}>{ownerAuth?<p>دخول المشرف مخصص لمالك الموقع بحساب ChatGPT.{!ownerAuthenticated&&<a href="/signin-with-chatgpt?return_to=%2F" target="_top">تسجيل الدخول</a>}</p>:<><label htmlFor="admin-password">كلمة مرور المشرف</label><input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="أدخل كلمة المرور" required/></>}<button className="admin-primary" disabled={busy||(ownerAuth&&!ownerAuthenticated)}>{busy?'جارٍ التحقق…':ownerAuth?'دخول المشرف بحساب ChatGPT':'دخول بوابة الأسئلة'}<ArrowRight size={18}/></button></form><small>{ownerAuth?'تتحقق الاستضافة من هوية مالك الموقع. لا تُمنح صلاحيات الإدارة للمشاركين.':'دخول خاص بمشرف بنك الأسئلة. المشاركون ينضمون برمز المسابقة دون كلمة مرور.'}</small></section>:<>
   <section className="admin-library">
    <div className="admin-library-head"><div><h2>مكتبة الأسئلة</h2><p>اكتب الإجابة كاملة بصياغة عربية سليمة؛ يُحسب الحرف المستهدف بعد تجاهل «الـ» التعريف.</p></div><div className="admin-tools"><button className="admin-primary" onClick={()=>edit(blank())}><Plus size={18}/> إضافة سؤال</button><button className="admin-secondary" disabled={importBusy} onClick={()=>file.current?.click()}><Upload size={17}/>{importBusy?'جارٍ الاستيراد…':'استيراد'}</button><button className="admin-secondary" onClick={()=>exportFile('json')}><Download size={17}/> JSON</button><button className="admin-secondary" onClick={()=>exportFile('csv')}><Download size={17}/> CSV</button><input type="file" accept=".json,.csv,application/json,text/csv" hidden ref={file} onChange={e=>importFile(e.target.files?.[0])}/></div></div>
    <div className="admin-filters"><label className="admin-search"><Search size={19}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث في السؤال أو الإجابة…" aria-label="البحث"/></label><select value={letter} onChange={e=>setLetter(e.target.value)} aria-label="تصفية بالحرف"><option value="">كل الحروف</option>{alphabet.map(l=><option key={l} value={l}>{displayLetter(l)}</option>)}</select><select value={status} onChange={e=>setStatus(e.target.value)} aria-label="حالة النشر"><option value="">كل الحالات</option>{Object.entries(statusName).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><select value={category} onChange={e=>setCategory(e.target.value)} aria-label="التصنيف"><option value="">كل التصنيفات</option>{Array.from(new Set([...categories,...questions.map(q=>q.category)])).map(c=><option key={c}>{c}</option>)}</select><select value={difficulty} onChange={e=>setDifficulty(e.target.value)} aria-label="الصعوبة"><option value="">كل المستويات</option>{Object.entries(difficultyName).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
    <div className="admin-count">{loading?'جارٍ تحميل الأسئلة…':`${questions.length.toLocaleString('en')} سؤال يطابق البحث`}</div>
    <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>الحرف</th><th>السؤال والإجابة</th><th>التصنيف</th><th>الحالة</th><th>آخر تعديل</th><th>إدارة</th></tr></thead><tbody>{shown.map(q=><tr key={q.id}><td><span className="admin-letter">{displayLetter(q.letter)}</span></td><td><button className="admin-question-title" onClick={()=>edit(q)}>{q.text}</button><small className="admin-answer">{q.answer}<span> · {difficultyName[q.difficulty]||q.difficulty}</span></small></td><td>{q.category}</td><td><span className={`admin-status ${q.status}`}>{statusName[q.status]||q.status}</span></td><td className="admin-date">{date(q.updatedAt)}</td><td><div className="admin-row-actions"><button title="مراجعة وتعديل" aria-label="مراجعة وتعديل" onClick={()=>edit(q)}><Pencil size={17}/></button>{q.status!=='published'?<button title="نشر السؤال" aria-label="نشر السؤال" disabled={busy} onClick={()=>changeStatus(q,'publish')}><Check size={18}/></button>:<button title="تعطيل السؤال" aria-label="تعطيل السؤال" disabled={busy} onClick={()=>changeStatus(q,'disable')}><Ban size={17}/></button>}</div></td></tr>)}</tbody></table>{!loading&&!shown.length&&<div className="admin-empty"><Search size={28}/><h3>لا توجد أسئلة مطابقة</h3><p>جرّب كلمة أخرى أو غيّر عوامل التصفية.</p></div>}</div>
    <div className="admin-pagination"><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>السابق</button><span>صفحة {page.toLocaleString('en')} من {Math.max(1,Math.ceil(questions.length/20)).toLocaleString('en')}</span><button disabled={page*20>=questions.length} onClick={()=>setPage(p=>p+1)}>التالي</button></div>
   </section>
   <details className="admin-coverage"><summary>تغطية الحروف وطريقة التحديث</summary><div className="admin-letter-grid">{alphabet.map(l=><div key={l}><b>{displayLetter(l)}</b><span>{(stats?.letters[l]||0).toLocaleString('en')} سؤال</span></div>)}</div><p>الاستيراد والإضافة ينشئان مسودات. راجع الدقة والإجابة والمصدر، ثم انشر السؤال. يتحقق الخادم من التكرار والحرف والحقول. الأسئلة النشطة تُحفظ بنسختها الحالية، وتُستخدم التحديثات في الاختيارات الجديدة. الأسئلة المنشورة هي التي تظهر للاعبين.</p><p>حقول الاستيراد: <code dir="ltr">letter, text, answer, variants, category, difficulty, verification</code>. صيغة variants في JSON مصفوفة، وفي CSV مصفوفة JSON أو قيم مفصولة بعلامة |. صدّر البنك للحصول على نموذج كامل.</p></details>
   </>}
  </div>
  {editor&&<div className="admin-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busyRef.current)setEditor(null);}}><section className="admin-editor" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="admin-editor-title"><header><div><span className="admin-kicker">مراجعة المحتوى</span><h2 id="admin-editor-title">{editor.id?'مراجعة السؤال':'إضافة سؤال جديد'}</h2></div><button aria-label="إغلاق المحرر" disabled={busy} onClick={()=>setEditor(null)}><X size={22}/></button></header><div className="admin-editor-body"><div className="admin-editor-info"><ShieldCheck size={18}/> لا يكفي اجتياز الفحص الآلي؛ تأكد من وضوح السؤال وصحة المعلومة قبل النشر.</div>{errors.length>0&&<div className="admin-errors" role="alert">{errors.map((e,i)=><p key={i}>• {e}</p>)}</div>}<div className="admin-form-row"><label>الحرف المستهدف<select value={editor.letter} onChange={e=>setEditor({...editor,letter:e.target.value})}>{alphabet.map(l=><option key={l} value={l}>{displayLetter(l)}</option>)}</select></label><label>الصعوبة<select value={editor.difficulty} onChange={e=>setEditor({...editor,difficulty:e.target.value})}>{Object.entries(difficultyName).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div><label>نص السؤال<textarea rows={3} value={editor.text} onChange={e=>setEditor({...editor,text:e.target.value})} placeholder="اكتب سؤالًا واضحًا له إجابة محددة…"/></label><label>الإجابة المعتمدة<input value={editor.answer} onChange={e=>setEditor({...editor,answer:e.target.value})} placeholder="الإجابة كاملة، مثل: الطنان"/><small>اكتب الإجابة كاملة؛ يُحسب الحرف بعد تجاهل «الـ» التعريف في بدايتها، مثل «الطنان» لحرف «ط».</small></label><label>إجابات بديلة مقبولة<textarea rows={2} value={variants} onChange={e=>setVariants(e.target.value)} placeholder="كل صيغة مقبولة في سطر مستقل"/></label><label>التصنيف<input list="admin-categories" value={editor.category} onChange={e=>setEditor({...editor,category:e.target.value})}/><datalist id="admin-categories">{categories.map(c=><option key={c}>{c}</option>)}</datalist></label><label>ملاحظة التحقق أو المصدر<textarea rows={2} value={editor.verification} onChange={e=>setEditor({...editor,verification:e.target.value})} placeholder="أضف مرجعًا أو ملاحظة تساعد المراجع"/></label><div className="admin-editor-meta"><span>الحالة: {statusName[editor.status]}</span>{editor.id&&<span>أُنشئ: {date(editor.createdAt)}</span>}</div>{editorDirty&&editor.id&&<p className="admin-unsaved" role="status">توجد تعديلات غير محفوظة. احفظها قبل النشر.</p>}{notice&&<p className="admin-editor-notice" role="status">{notice}</p>}</div><footer><button className="admin-secondary" disabled={busy} onClick={validate}><Eye size={17}/> فحص السؤال</button><button className="admin-primary" disabled={busy} onClick={save}>{busy?'جارٍ الحفظ…':'حفظ التعديلات'}</button>{editor.id&&editor.status!=='published'&&<button className="admin-publish" disabled={busy||editorDirty} title={editorDirty?'احفظ التعديلات قبل نشر السؤال':'نشر السؤال المحفوظ'} onClick={()=>changeStatus(editor,'publish')}><Check size={18}/> نشر النسخة المحفوظة</button>}{editor.id&&editor.status==='published'&&<button className="admin-secondary" disabled={busy} onClick={()=>changeStatus(editor,'disable')}><Ban size={17}/> تعطيل</button>}</footer></section></div>}
  {importReport&&<div className="admin-overlay"><section className="admin-import-report" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="admin-import-title"><button aria-label="إغلاق تقرير الاستيراد" onClick={()=>setImportReport(null)}><X size={22}/></button><span className="admin-lock"><Upload size={30}/></span><h2 id="admin-import-title">اكتمل فحص الاستيراد</h2><p>أُضيف {importReport.imported.toLocaleString('en')} سؤالًا إلى المسودات.</p><p>لم يُنشر أي سؤال تلقائيًا. راجع المحتوى ثم انشره.</p>{importReport.rejected.length>0&&<div className="admin-errors"><b>رُفض {importReport.rejected.length.toLocaleString('en')} سجلًا</b>{importReport.rejected.slice(0,30).map((r:any)=><p key={r.row}>السجل {r.row}: {r.errors.join('، ')}</p>)}{importReport.rejected.length>30&&<p>يُعرض أول 30 سجلًا مرفوضًا.</p>}</div>}<button className="admin-primary" onClick={()=>{setImportReport(null);setStatus('draft');}}>مراجعة المسودات</button></section></div>}
 </main>;
}
