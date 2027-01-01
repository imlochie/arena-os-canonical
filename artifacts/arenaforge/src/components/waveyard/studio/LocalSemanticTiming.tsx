"use client";
import {useEffect,useRef,useState} from "react";
import type {Stem} from "./types";
type TimingState={status:string;runtimeAvailable?:boolean;error?:string;summary?:{beatCandidates:number;downbeatCandidates:number;uniqueRawLinks:number;model:string;resolutionMs:number;sourceFrames:number;semanticJobId?:string;semanticReceiptSha256?:string;sourceAnalysisId?:string}};
export function LocalSemanticTiming({sourceId,sourceChecksumSha256,sourceAnalysisId,sourceStems,corroborationOwner}:{sourceId:string;sourceChecksumSha256:string;sourceAnalysisId:string;sourceStems:Stem[];corroborationOwner:boolean}){
 const [opened,setOpened]=useState(false),[state,setState]=useState<TimingState|null>(null),[busy,setBusy]=useState(false);
 const url="/api/sources/"+encodeURIComponent(sourceId)+"/semantic-timing";
 const active=state?.status==="queued"||state?.status==="processing";
 useEffect(()=>{
  if(!opened||busy)return;const controller=new AbortController();let checking=false;
  const check=async()=>{if(checking||controller.signal.aborted||document.visibilityState==="hidden")return;checking=true;try{const r=await fetch(url,{signal:controller.signal,cache:"no-store"});const value=await r.json();if(!controller.signal.aborted)setState(r.ok?value:{status:"unavailable",error:value.error});}
   catch{if(!controller.signal.aborted)setState({status:"unavailable"});}finally{checking=false;}};
  void check();const timer=setInterval(check,active?1500:10000);
  window.addEventListener("focus",check);document.addEventListener("visibilitychange",check);
  return()=>{controller.abort();clearInterval(timer);window.removeEventListener("focus",check);document.removeEventListener("visibilitychange",check);};
 },[opened,active,busy,url]);
 async function start(){
  setBusy(true);
  try{const r=await fetch(url,{method:"POST"});const body=await r.json();setState(r.ok?{status:"queued",runtimeAvailable:true}:{status:"unavailable",error:body.error});}
  catch{setState({status:"unavailable"});}finally{setBusy(false);}
 }
 return <section aria-label="Optional local timing candidates">
  {!opened?<button type="button" className="button secondary" onClick={()=>setOpened(true)}>Inspect local timing candidates</button>:<>
   <p>The optional model runs on the Arena device or server using stored audio; it does not necessarily run on your personal device. It estimates beat and bar onset candidates. It does not verify musical meter, phase, or a mashup, and never changes the existing analysis or arrangement.</p>
   {state?.summary&&<p role="status">{state.summary.model} · {state.summary.beatCandidates} beat candidates, {state.summary.downbeatCandidates} downbeat candidates, {state.summary.uniqueRawLinks} unique nearby raw links · {state.summary.resolutionMs}ms model resolution (not timing accuracy).</p>}
   {!state?<p role="status">Checking local timing availability…</p>:active?<p role="status">Analyzing this original source locally…</p>:state.status!=="unverified-model-candidates"?<p role="status">{state.error??(state.status==="stale"?"Prior timing candidates no longer match this source.":state.status==="not-measured"?"Not yet measured.":"Timing candidates unavailable.")}</p>:null}
   {state?.runtimeAvailable&&!active&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void start()}>Analyze original timing locally</button>}
   {state?.runtimeAvailable===false&&<small>Optional verified local timing runtime is not installed or configured.</small>}
   {corroborationOwner&&state?.status==="unverified-model-candidates"&&state.summary?.semanticJobId&&state.summary.semanticReceiptSha256&&state.summary.sourceAnalysisId===sourceAnalysisId&&
    <RhythmCorroboration key={sourceId+":"+sourceChecksumSha256+":"+sourceAnalysisId+":"+state.summary.semanticReceiptSha256+":"+state.summary.semanticJobId}
      url={url+"/corroboration"} sourceId={sourceId} sourceChecksumSha256={sourceChecksumSha256} sourceAnalysisId={sourceAnalysisId}
      semanticJobId={state.summary.semanticJobId} semanticReceiptSha256={state.summary.semanticReceiptSha256}
      stems={sourceStems.filter(s=>s.sourceAssetId===sourceId&&s.stemType==="drums"&&s.codec==="pcm_s16le"&&s.format==="wav"&&s.sampleRate===44100&&s.channels===2&&/^[a-f0-9]{64}$/.test(s.checksumSha256))}/>}

  </>}
 </section>;
}

type RhythmIdentity={sourceId:string;sourceChecksumSha256:string;sourceAnalysisId:string;semanticJobId:string;semanticReceiptSha256:string};
type RhythmWindow={startMs:number;endMs:number;pairedAttacks:number;modelCandidates:number;direct:number;midpoint:number;thirdOne:number;thirdTwo:number;status:"insufficient"|"direct-leading"|"tied"|"rival-leading"};
function RhythmCorroboration({stems,url,...identity}:RhythmIdentity&{stems:Stem[];url:string}){
 const [selected,setSelected]=useState("");
 const stem=stems.find(s=>s.id===selected);
 if(!stems.length)return <p>No exact selected Drums asset is available for local comparison.</p>;
 return <div>
  <p>Compare the raw model candidates with measured original and stored Drums attacks on the Arena device or server. This uses stored audio only, with no new audio upload or model inference. Results are snapshots of the explicitly selected Drums asset, not necessarily the playing bank. Refresh your source and compare again after changing stored audio or stems. This does not verify a beat grid, bar, meter, or mashup.</p>
  <label>Selected Drums <select value={selected} onChange={event=>setSelected(event.target.value)}>
   <option value="">Choose a Drums asset</option>{stems.map((s,i)=><option key={s.id} value={s.id}>{s.model} · {s.modelVersion} · asset {i+1}</option>)}
  </select></label>
  {stem&&<RhythmComparison key={stem.id+":"+stem.checksumSha256} url={url} identity={identity} stem={stem}/>}
 </div>;
}
function RhythmComparison({url,identity,stem}:{url:string;identity:RhythmIdentity;stem:Stem}){
 const [windows,setWindows]=useState<RhythmWindow[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function compare(){
  controller.current?.abort();const c=new AbortController();controller.current=c;
  setWindows(null);setBusy(true);setError(false);
  const {sourceId,...sourceBinding}=identity;
  const body={...sourceBinding,stemAssetId:stem.id,stemChecksumSha256:stem.checksumSha256};
  try{
   const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:c.signal});
   const r=await response.json();
   if(c.signal.aborted)return;
   const binding=r?.binding;const rows=r?.windows;
   if(!response.ok||r.version!=="source-local-rhythm-corroboration-v1"||binding?.sourceAssetId!==sourceId||binding?.stemType!=="drums"||
     !Object.entries(body).every(([k,v])=>binding?.[k]===v)||!Array.isArray(rows)||rows.length<1||rows.length>75||
     !rows.every((w:RhythmWindow)=>w&&["insufficient","direct-leading","tied","rival-leading"].includes(w.status)&&
      [w.startMs,w.endMs,w.pairedAttacks,w.modelCandidates,w.direct,w.midpoint,w.thirdOne,w.thirdTwo].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0)))throw Error("Stale comparison.");
   setWindows(rows);
  }catch{if(!c.signal.aborted)setError(true);}finally{if(!c.signal.aborted)setBusy(false);}
 }
 return <div>
  <button type="button" className="button secondary" disabled={busy} onClick={()=>void compare()}>Compare selected stored Drums</button>
  {busy&&<><span role="status">Measuring stored source and selected Drums…</span><button type="button" onClick={()=>{controller.current?.abort();setBusy(false);}}>Cancel</button></>}
  {error&&<p role="status">Exact current source or selected Drums comparison is unavailable. Existing analysis is unchanged.</p>}
  {windows&&<div><p role="status">{windows.length} source windows: {windows.filter(w=>w.status==="insufficient").length} insufficient physical evidence; {windows.filter(w=>w.status==="direct-leading").length} original candidate matches more; {windows.filter(w=>w.status==="rival-leading").length} another subdivision matches more; {windows.filter(w=>w.status==="tied").length} tied. These are not musical confidence scores.</p>
   <details><summary>Measured window counts</summary><ul>{windows.map(w=><li key={w.startMs}>{(w.startMs/1000).toFixed(1)}–{(w.endMs/1000).toFixed(1)}s: {w.pairedAttacks} paired attacks; direct {w.direct}, midpoint {w.midpoint}, thirds {w.thirdOne}/{w.thirdTwo}. {w.status==="insufficient"?"Insufficient physical evidence":w.status==="rival-leading"?"Another subdivision matches more":w.status==="tied"?"Tied":"Original candidate matches more"}.</li>)}</ul></details></div>}
 </div>;
}
