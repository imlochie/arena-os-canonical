"use client";
import {useEffect,useState} from "react";
type TimingState={status:string;runtimeAvailable?:boolean;error?:string;summary?:{beatCandidates:number;downbeatCandidates:number;uniqueRawLinks:number;model:string;resolutionMs:number;sourceFrames:number}};
export function LocalSemanticTiming({sourceId}:{sourceId:string}){
 const [opened,setOpened]=useState(false),[state,setState]=useState<TimingState|null>(null),[busy,setBusy]=useState(false);
 const url="/api/sources/"+encodeURIComponent(sourceId)+"/semantic-timing";
 const active=state?.status==="queued"||state?.status==="processing";
 useEffect(()=>{
  if(!opened)return;const controller=new AbortController();
  const check=async()=>{try{const r=await fetch(url,{signal:controller.signal,cache:"no-store"});const value=await r.json();if(!controller.signal.aborted)setState(r.ok?value:{status:"unavailable",error:value.error});}
   catch{if(!controller.signal.aborted)setState({status:"unavailable"});}};
  void check();const timer=active?setInterval(check,1500):undefined;
  return()=>{controller.abort();if(timer!==undefined)clearInterval(timer);};
 },[opened,active,url]);
 async function start(){
  setBusy(true);
  try{const r=await fetch(url,{method:"POST"});const body=await r.json();setState(r.ok?{status:"queued",runtimeAvailable:true}:{status:"unavailable",error:body.error});}
  catch{setState({status:"unavailable"});}finally{setBusy(false);}
 }
 return <section aria-label="Optional local timing candidates">
  {!opened?<button type="button" className="button secondary" onClick={()=>setOpened(true)}>Inspect local timing candidates</button>:<>
   <p>Optional local model estimates beat and bar onset candidates. It does not verify musical meter, phase, or a mashup, and never changes the existing analysis or arrangement.</p>
   {state?.summary&&<p role="status">{state.summary.model} · {state.summary.beatCandidates} beat candidates, {state.summary.downbeatCandidates} downbeat candidates, {state.summary.uniqueRawLinks} unique nearby raw links · {state.summary.resolutionMs}ms model resolution (not timing accuracy).</p>}
   {!state?<p role="status">Checking local timing availability…</p>:active?<p role="status">Analyzing this original source locally…</p>:state.status!=="unverified-model-candidates"?<p role="status">{state.error??(state.status==="stale"?"Prior timing candidates no longer match this source.":state.status==="not-measured"?"Not yet measured.":"Timing candidates unavailable.")}</p>:null}
   {state?.runtimeAvailable&&!active&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void start()}>Analyze original timing locally</button>}
   {state?.runtimeAvailable===false&&<small>Optional verified local timing runtime is not installed or configured.</small>}
  </>}
 </section>;
}
