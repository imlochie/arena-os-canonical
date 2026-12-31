"use client";
import {useEffect,useRef,useState} from "react";
import {compareNativeVocalDirections,keepNativeDirectionReceipt,nativeVocalComparisonPosition,nativeDirectionDecisionEvidence,nativeAuditionFitWarning,nativeVocalRestReviewNotice,strongerVocalDirection,NativeAuditionRequestError,type NativeAuditionBanks,type NativeBalanceChoice,type NativeDirectionOutcome,type NativeDirectionReceipt} from "./native-source-audition";
type Direction="forward"|"reverse";
type Row={outcome:NativeDirectionOutcome;url:string|null;saved:boolean};
type Props={projectId:string;vocalId:string;bedId:string;vocalName:string;bedName:string;banks:NativeAuditionBanks;balance:Exclude<NativeBalanceChoice,"deep-vocal">;disabled:boolean;onBusyChange:(busy:boolean)=>void};
const time=(seconds:number)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,"0")}`;
/** Audition the two complete vocal directions without changing the source
 * picker, current arrangement, bank, or independent stem choices. The only
 * persisted action is Keep on one exact rendered direction. */
export function NativeDirectionAudition({projectId,vocalId,bedId,vocalName,bedName,banks,balance,disabled,onBusyChange}:Props){
 const [rows,setRows]=useState<Row[]>([]),[active,setActive]=useState<Direction|null>(null),[busy,setBusy]=useState<"compare"|"save"|null>(null),[error,setError]=useState<string|null>(null);
 const urls=useRef(new Set<string>()),audios=useRef<Partial<Record<Direction,HTMLAudioElement|null>>>({}),requestRef=useRef<AbortController|null>(null),generation=useRef(0),busyCallback=useRef(onBusyChange);
 busyCallback.current=onBusyChange;
 useEffect(()=>()=>{generation.current++;const pending=requestRef.current;pending?.abort();for(const a of Object.values(audios.current))a?.pause();for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();if(pending)busyCallback.current(false);},[]);
 const url=`/api/waveyard/projects/${projectId}/mashup`;
 function clear(){for(const a of Object.values(audios.current))a?.pause();for(const u of urls.current)URL.revokeObjectURL(u);urls.current.clear();setRows([]);setActive(null);}
 async function compare(){
  if(disabled||busy||requestRef.current)return;clear();setError(null);
  const controller=new AbortController(),id=++generation.current;requestRef.current=controller;setBusy("compare");busyCallback.current(true);
  try{
   await compareNativeVocalDirections({url,vocalId,bedId,banks,balance,signal:controller.signal,request:fetch,onOutcome:outcome=>{
    if(controller.signal.aborted||id!==generation.current)return;
    const objectUrl=outcome.receipt?URL.createObjectURL(outcome.receipt.blob):null;if(objectUrl)urls.current.add(objectUrl);
    setRows(old=>[...old,{outcome,url:objectUrl,saved:false}]);if(objectUrl)setActive(a=>a??outcome.direction);
   }});
  }catch(e){if(!controller.signal.aborted&&id===generation.current)setError(e instanceof Error?e.message:"Both full-song directions could not be auditioned.");}
  finally{if(id===generation.current){requestRef.current=null;setBusy(null);busyCallback.current(false);}}
 }
 async function keep(receipt:NativeDirectionReceipt){
  if(disabled||busy||requestRef.current||rows.find(r=>r.outcome.receipt===receipt)?.saved!==false)return;
  const controller=new AbortController(),id=++generation.current;requestRef.current=controller;setBusy("save");busyCallback.current(true);setError(null);
  try{
   await keepNativeDirectionReceipt({url,receipt,signal:controller.signal,request:fetch});
   if(id===generation.current&&!controller.signal.aborted)setRows(old=>old.map(r=>r.outcome.receipt===receipt?{...r,saved:true}:r));
  }catch(e){if(id===generation.current&&!controller.signal.aborted){
   if(e instanceof NativeAuditionRequestError&&e.status===409){clear();setError("The source banks or arrangement changed. Compare both directions again before keeping.");}
   else setError(e instanceof Error?e.message:"Could not keep this direction.");
  }}
  finally{if(id===generation.current){requestRef.current=null;setBusy(null);busyCallback.current(false);}}
 }
 function pauseOthers(direction:Direction){
  const other=direction==="forward"?"reverse":"forward";audios.current[other]?.pause();
  const current=audios.current[direction];current?.closest('[data-testid="mashup-studio"]')?.querySelectorAll<HTMLAudioElement>("audio").forEach(a=>{if(a!==current&&!a.paused)a.pause();});
  setActive(direction);
 }
 async function hearOther(){
  if(disabled||busy||!active)return;
  const other=active==="forward"?"reverse":"forward",a=audios.current[active],b=audios.current[other];if(!a||!b)return;
  const t=nativeVocalComparisonPosition(a.currentTime,b.duration);
  if(t===null){setError("The other direction does not play at this position. Choose an earlier time.");return;}
  a.pause();b.currentTime=t;setError(null);try{await b.play();pauseOthers(other);}catch{setError("The other direction is not ready to play. Try its play button.");}
 }
 function cueEnding(direction:Direction,frame:number){
  if(disabled||busy)return;
  const audio=audios.current[direction];if(!audio)return;
  const t=nativeVocalComparisonPosition(Math.max(0,frame/44100-1),audio.duration);
  if(t===null){setError("The selected point is not ready to cue. Wait for the audio to load.");return;}
  // A deliberate cue, not a play/keep command. Pause both alternatives
  // and leave the user in control of listening to the repeated section.
  audio.pause();pauseOthers(direction);audio.currentTime=t;setError(null);
 }
 const suggested=strongerVocalDirection(rows.map(r=>r.outcome));
 return <section data-testid="native-direction-audition" className="mashup-plan-summary">
  <button type="button" className="button secondary" disabled={disabled||Boolean(busy)} onClick={()=>void compare()}>{busy==="compare"?"Rendering both complete directions…":"Audition both vocal directions"}</button>
  <small style={{display:"block"}}>Same two complete four-stem banks. Compare the full vocalist in either direction, including verified automatic endings. Neither result is saved automatically or declared the musical winner.</small>
  {error&&<p role="alert">{error}</p>}
  {suggested&&<p role="status" data-testid="native-direction-vocal-presence-suggestion"><b>Start with {suggested==="forward"?vocalName:bedName} as vocals for a vocal-led blend.</b> Its selected vocal stem represents more of the active original recording. Both versions remain playable; this is not a musical compatibility verdict.</p>}
  {rows.map(row=>{
   const {direction,receipt}=row.outcome,forward=direction==="forward",name=forward?`${vocalName} vocals over ${bedName}`:`${bedName} vocals over ${vocalName}`;
   if(!receipt||!row.url)return <div key={direction}><b>{name}</b><p role="status">{row.outcome.error??"Unavailable."}</p></div>;
   const plan=receipt.plan.nativeRolePlan,v=plan.roles.find(r=>r.role==="vocals")!,p=receipt.plan.automaticVocalOutro,evidence=nativeDirectionDecisionEvidence(receipt.plan),restReview=nativeVocalRestReviewNotice(receipt.plan),fitWarning=nativeAuditionFitWarning(receipt.plan);
   return <article key={direction} data-testid={`native-direction-${direction}`} style={{marginTop:8}}>
    <b>{name}</b><div>{time(plan.durationFrames/44100)} · {plan.masterBpm.toFixed(1)} BPM · {evidence.rate??"Vocal speed unverified"}{v.pitchSemitones? ` · ${v.pitchSemitones>0?"+":""}${v.pitchSemitones} semitones`:" · original pitch"}</div>
    {fitWarning&&<p role="alert" data-testid="native-direction-fit-warning"><b>{fitWarning.title}:</b> {fitWarning.message}</p>}
    {evidence.coverage?.status==="sparse"&&<p role="status" data-testid="native-direction-sparse-vocal">Sparse vocal-stem signal: {Math.round(evidence.coverage.fraction*100)}% of active original windows contain measured vocal-role energy. This could be an intentional short vocal or separation residue; audition before keeping.</p>}
    {p&&<p>Complete vocal once, then {Math.round(p.outroFrames/44100)} seconds of original backing.</p>}
    {evidence.vocalRepeat!==null&&<p>Additional vocal repeat begins at {time(evidence.vocalRepeat/44100)}.</p>}
    {evidence.backingRepeat&&<p>All three original backing stems repeat together at {time(evidence.backingRepeat.timelineFrame/44100)} from source {time(evidence.backingRepeat.sourceFrame/44100)}.</p>}
    {restReview&&<div data-testid="native-direction-vocal-rest-review"><p role="status">{restReview.message}</p>
      <button type="button" className="button secondary" disabled={disabled||Boolean(busy)} onClick={()=>cueEnding(direction,restReview.cueFrame)}>Cue vocal rest</button>
    </div>}
    {evidence.tail&&<div data-testid="native-direction-low-vocal-tail">
      <p role="status">The backing repeats for {Math.round(evidence.tail.extensionFrames/44100)} seconds. Only {(evidence.tail.lastQuarterFraction*100).toFixed(1)}% of active original windows in the final source quarter contain measured vocal-role energy. The full voice is preserved; this may be quiet material, an instrumental outro, or separation residue, not confirmed silence.</p>
      <button type="button" className="button secondary" disabled={disabled||Boolean(busy)} onClick={()=>cueEnding(direction,evidence.tail!.repeatFrame)}>Cue repeated ending</button>
    </div>}
    <details data-testid="native-direction-musical-evidence"><summary>Musical fit evidence{evidence.harmony?.warning||evidence.timing?" · fit not fully verified":""}</summary>
     {evidence.harmony&&<p role="status"><b>{evidence.harmony.title}</b>: {evidence.harmony.message} {evidence.harmony.reason}</p>}
     {evidence.timing&&<p role="status"><b>{evidence.timing.title}</b>: {evidence.timing.message}</p>}
     {evidence.warnings.map(w=><p role="status" key={w}>{w}</p>)}
     <small>These are measured plan observations, not a listening score. Compare phrasing and groove before keeping.</small>
    </details>
    <audio data-testid={`audio-native-direction-${direction}`} controls preload="metadata" src={row.url} ref={a=>{audios.current[direction]=a;}} onPlay={()=>pauseOthers(direction)} />
    <button type="button" className="button" disabled={disabled||Boolean(busy)||row.saved} onClick={()=>void keep(receipt)}>{row.saved?"Saved editable remix":"Keep this direction in Studio"}</button>
   </article>;
  })}
  {rows.filter(r=>r.url).length===2&&active&&<button type="button" className="button secondary" disabled={disabled||Boolean(busy)} onClick={()=>void hearOther()}>Hear other direction at same position</button>}
 </section>;
}
