"use client";
import {useEffect,useRef,useState} from "react";
type Selection={nativeSourceId:string;donorSourceId:string;nativeJobId:string;donorJobId:string;bankFingerprint:string;planFingerprint:string};
type Preference="fits"|"does-not-fit";
type Reason="timing-pocket"|"texture"|"section"|"other";
type Row={id:string;nativeSourceId:string;donorSourceId:string;nativeTitle:string;donorTitle:string;planFingerprint:string;preference:Preference;reason:Reason|null;updatedAt:string};
const labels={fits:"Fits for me","does-not-fit":"These drums don't fit this track"};
const reasons={"timing-pocket":"Timing / pocket",texture:"Drum texture",section:"Arrangement / section",other:"Other"};
const validRow=(x:unknown):x is Row=>{
 if(!x||typeof x!=="object")return false;const r=x as Partial<Row>;
 return [r.id,r.nativeSourceId,r.donorSourceId,r.nativeTitle,r.donorTitle,r.updatedAt].every(v=>typeof v==="string")&&
 typeof r.planFingerprint==="string"&&/^[a-f0-9]{64}$/.test(r.planFingerprint)&&typeof r.preference==="string"&&Object.hasOwn(labels,r.preference)&&
 (r.reason===null||typeof r.reason==="string"&&Object.hasOwn(reasons,r.reason));
};
export const nativeDrumFeedbackToken=(response:Response)=>{
 const x=response.headers.get("x-waveyard-native-feedback-receipt");return x&&x.length<=4096&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x)?x:null;
};
/** Private explicit feedback only. Parent supplies the receipt for its exact
 * verified current preview and a real audio onPlaying event, never inferred listening. */
export function NativeDrumAuditionFeedback({projectId,selection,receipt,started,disabled,revision,onChanged}:{projectId:string;selection:Selection;receipt:string|null;started:boolean;disabled:boolean;revision:number;onChanged:()=>void}){
 const [rows,setRows]=useState<Row[]>([]),[choiceReason,setReason]=useState<Reason|"">(""),[busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null);
 const endpoint="/api/waveyard/projects/"+encodeURIComponent(projectId)+"/native-audition-preferences";
 const query=new URLSearchParams(selection).toString(),scope=endpoint+"?"+query;
 const active=useRef<AbortController|null>(null),version=useRef(0);
 const load=async (signal:AbortSignal)=>{
  const response=await fetch(scope,{cache:"no-store",signal}),body=await response.json();
  if(!response.ok||!Array.isArray(body.preferences)||!body.preferences.every(validRow))throw Error(body.error??"Could not load private feedback.");
  return body.preferences as Row[];
 };
 function begin(){active.current?.abort();const controller=new AbortController();active.current=controller;setBusy(true);setMessage(null);return controller;}
 useEffect(()=>{
  const id=++version.current,controller=new AbortController();active.current=controller;setRows([]);setReason("");setMessage(null);setBusy(true);
  void load(controller.signal).then(r=>{if(!controller.signal.aborted&&version.current===id)setRows(r);}).catch(e=>{if(!controller.signal.aborted)setMessage(e instanceof Error?e.message:"Private feedback unavailable.");}).finally(()=>{if(!controller.signal.aborted&&version.current===id)setBusy(false);});
  return ()=>{version.current++;active.current?.abort();};
 },[scope,revision]);
 async function save(preference:Preference){
  if(disabled||busy||!receipt||!started)return;const c=begin();
  try{const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...selection,receipt,preference,reason:choiceReason||null}),signal:c.signal}),body=await response.json();if(!response.ok||!body.ok)throw Error(body.error??"Could not save feedback.");
   if(!c.signal.aborted){setMessage("Private feedback saved. The mix is unchanged.");onChanged();}
  }catch(e){if(!c.signal.aborted)setMessage(e instanceof Error?e.message:"Could not save feedback.");}finally{if(!c.signal.aborted)setBusy(false);}
 }
 async function remove(id:string){if(busy)return;const c=begin();try{const response=await fetch(endpoint+"?id="+encodeURIComponent(id),{method:"DELETE",signal:c.signal}),body=await response.json();if(!response.ok||!body.ok)throw Error(body.error??"Could not erase feedback.");
   if(!c.signal.aborted){setRows(r=>r.filter(x=>x.id!==id));setMessage("Feedback erased.");onChanged();}
  }catch(e){if(!c.signal.aborted)setMessage(e instanceof Error?e.message:"Could not erase feedback.");}finally{if(!c.signal.aborted)setBusy(false);}}
 const current=rows.find(r=>r.planFingerprint===selection.planFingerprint);
 return <section aria-label="Private drum audition feedback">
  <p><b>Drum fit feedback</b> · Private to your account. No automatic changes to playback or recommendations.</p>
  <p>{started&&receipt?"Playback started. You can record your own judgement.":"Start this verified preview to record your own judgement."}</p>
  <label>Optional reason <select aria-label="Drum fit reason" value={choiceReason} disabled={disabled||busy||!receipt||!started} onChange={e=>setReason(e.target.value as Reason|"")}><option value="">No reason</option>{Object.entries(reasons).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  {Object.entries(labels).map(([k,v])=><button key={k} type="button" className="button secondary" disabled={disabled||busy||!receipt||!started} aria-pressed={current?.preference===k} onClick={()=>void save(k as Preference)}>{v}</button>)}
  {rows.map(r=><div key={r.id}><p>{r.planFingerprint===selection.planFingerprint?"This exact plan and source banks":"Earlier plan with these exact source banks"}: {labels[r.preference]}{r.reason?" · "+reasons[r.reason]:""}</p><button type="button" className="button secondary" disabled={busy} onClick={()=>void remove(r.id)}>Erase feedback</button></div>)}
  {message&&<p role="status">{message}</p>}
 </section>;
}

/** Scope-independent entry point for this project's private feedback records.
 * Every row stays erasable even when no current pair, plan or bank exists. */
export function NativeDrumFeedbackHistory({projectId,revision,onChanged}:{projectId:string;revision:number;onChanged:()=>void}){
 const endpoint="/api/waveyard/projects/"+encodeURIComponent(projectId)+"/native-audition-preferences";
 const [open,setOpen]=useState(false),[rows,setRows]=useState<Row[]>([]),[next,setNext]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const active=useRef<AbortController|null>(null);
 async function page(after:string|null,controller:AbortController){
  const response=await fetch(endpoint+"?history=1"+(after?"&after="+encodeURIComponent(after):""),{signal:controller.signal,cache:"no-store"}),body=await response.json();
  if(!response.ok||!Array.isArray(body.preferences)||!body.preferences.every(validRow)||body.nextCursor!==null&&typeof body.nextCursor!=="string")throw Error(body.error??"Could not load private feedback.");
  if(!controller.signal.aborted){setRows(old=>after?[...old,...body.preferences.filter((x:Row)=>!old.some(o=>o.id===x.id))]:body.preferences);setNext(body.nextCursor);}
 }
 function start(){active.current?.abort();const c=new AbortController();active.current=c;setBusy(true);setError(null);return c;}
 async function load(after:string|null){const c=start();try{await page(after,c);}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Could not load history.");}finally{if(!c.signal.aborted)setBusy(false);}}
 useEffect(()=>{if(!open){active.current?.abort();setRows([]);setNext(null);setBusy(false);setError(null);return;}void load(null);return()=>active.current?.abort();},[open,endpoint,revision]);
 async function erase(id:string){const c=start();try{const res=await fetch(endpoint+"?id="+encodeURIComponent(id),{method:"DELETE",signal:c.signal}),body=await res.json();if(!res.ok||!body.ok)throw Error(body.error??"Could not erase feedback.");
  if(!c.signal.aborted){setRows(r=>r.filter(x=>x.id!==id));onChanged();}
 }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Could not erase feedback.");}finally{if(!c.signal.aborted)setBusy(false);}}
 return <section aria-label="Private project drum feedback history">
  <button type="button" className="button secondary" onClick={()=>setOpen(x=>!x)} aria-expanded={open}>{open?"Hide private drum feedback history":"Private drum feedback history"}</button>
  {open&&<>
   <p>Only your recorded drum-fit judgements in this project. Erasing them never changes an arrangement.</p>
   {rows.map(r=><div key={r.id}><p>{r.nativeTitle} × {r.donorTitle}: {labels[r.preference]}{r.reason?" · "+reasons[r.reason]:""}</p><button type="button" className="button secondary" disabled={busy} onClick={()=>void erase(r.id)}>Erase feedback</button></div>)}
   {!busy&&!error&&rows.length===0&&<p>No recorded drum feedback.</p>}
   {next&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void load(next)}>More feedback</button>}
   {error&&<p role="status">{error}</p>}
  </>}
 </section>;
}
