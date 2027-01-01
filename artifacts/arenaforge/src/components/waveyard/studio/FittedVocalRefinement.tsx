"use client";
import {useEffect,useRef,useState} from "react";
import type {CheckedOffsetProposal} from "./checked-offset-audition";
import type {DraftPlacement} from "./draft-placement";
import {VocalDraftPreference,type DraftAuditionEvidence} from "./VocalDraftPreference";

type SplitProposal={fingerprint:string;expectedVersion:number;clipId:string;splitOffsetMs:number;actualSplitOffsetMs:number;preferQuietCut:boolean;splitTimelineMs:number;leftDurationMs:number;rightDurationMs:number};
type Proposal=CheckedOffsetProposal;
function validProposal(x:Partial<Proposal>,clipId:string,version:number,delta:number):x is Proposal{
 return typeof x.fingerprint==="string"&&/^[a-f0-9]{64}$/.test(x.fingerprint)&&x.clipId===clipId&&x.expectedVersion===version&&x.timelineDeltaMs===delta&&
  (x.edgeContextWarning===undefined||x.edgeContextWarning==="nearby-vocal-activity"||x.edgeContextWarning==="context-unverified")&&typeof x.oldStartMs==="number"&&typeof x.newStartMs==="number"&&x.newStartMs===x.oldStartMs+delta&&typeof x.durationMs==="number";
}
/** A checked, explicitly approved edit; never silently discard measured
 * timing. This is a manual draft timing control, not an automatic recommendation. */
export function FittedVocalRefinement({remixId,version,clipId,disabled,onApplied,allowSplit=false,durationMs,clipStartMs,playheadMs,isDraftSlice=false,roughPlacement,onRoughPlacementConsumed,onAudition,onStopAudition}:{
 remixId:string;version:number;clipId:string;disabled:boolean;allowSplit?:boolean;durationMs?:number;clipStartMs?:number;playheadMs?:number;isDraftSlice?:boolean;roughPlacement?:DraftPlacement;onRoughPlacementConsumed?:(placement:DraftPlacement)=>void;
 onApplied:(remixId:string,previousVersion:number)=>Promise<boolean>;
 onAudition?:(proposal:Proposal,mode:"original"|"offset",startMs:number)=>Promise<boolean>;
 onStopAudition?:()=>void;
}){
 const [value,setValue]=useState("-50"),[proposal,setProposal]=useState<Proposal|null>(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null);
 const [suggestionReceipt,setSuggestionReceipt]=useState<string|null>(null);
 const [auditionMode,setAuditionMode]=useState<"original"|"offset"|null>(null);
 const compareOrigin=useRef<number|null>(null),auditionActive=useRef(false),stopRef=useRef(onStopAudition),auditionGeneration=useRef(0),auditionPending=useRef(false);
 const [auditionEvidence,setAuditionEvidence]=useState<DraftAuditionEvidence|null>(null);
 stopRef.current=onStopAudition;
 const stopComparison=()=>{auditionGeneration.current++;if(auditionPending.current){auditionPending.current=false;setBusy(false);}if(auditionActive.current)stopRef.current?.();auditionActive.current=false;compareOrigin.current=null;setAuditionMode(null);};
 useEffect(()=>()=>{auditionGeneration.current++;if(auditionActive.current)stopRef.current?.();},[]);
 useEffect(()=>{if(disabled){stopComparison();setAuditionEvidence(null);}},[disabled]);
 useEffect(()=>{setAuditionEvidence(null);},[proposal?.fingerprint]);
 const [cutValue,setCutValue]=useState(""),[cutProposal,setCutProposal]=useState<SplitProposal|null>(null),[preferQuietCut,setPreferQuietCut]=useState(true);
 const cut=Number(cutValue),validCut=allowSplit&&Number.isSafeInteger(cut)&&cut>=100&&durationMs!==undefined&&cut<=durationMs-100;
 const validSplit=(x:Partial<SplitProposal>):x is SplitProposal=>typeof x.fingerprint==="string"&&/^[a-f0-9]{64}$/.test(x.fingerprint)&&x.expectedVersion===version&&x.clipId===clipId&&x.splitOffsetMs===cut&&x.preferQuietCut===preferQuietCut&&typeof x.actualSplitOffsetMs==="number"&&Math.abs(x.actualSplitOffsetMs-cut)<=(preferQuietCut?250:0)&&typeof x.splitTimelineMs==="number"&&typeof x.leftDurationMs==="number"&&typeof x.rightDurationMs==="number"&&x.leftDurationMs+x.rightDurationMs===durationMs;
 const roughGeneration=useRef(0);
 const liveIdentity=useRef({remixId,version,clipId});liveIdentity.current={remixId,version,clipId};
 useEffect(()=>{
  if(!roughPlacement||!isDraftSlice||disabled||roughPlacement.clipId!==clipId||roughPlacement.version!==version)return;
  roughGeneration.current++;onRoughPlacementConsumed?.(roughPlacement);
  stopComparison();setSuggestionReceipt(null);setValue(String(roughPlacement.deltaMs));setProposal(null);setCutProposal(null);
  setMessage("Rough placement received. Check the offset before saving.");
 },[roughPlacement]);
 const maxOffsetMs=isDraftSlice?5000:150;
 const delta=Number(value),validDelta=Number.isSafeInteger(delta)&&Math.abs(delta)>=10&&Math.abs(delta)<=maxOffsetMs;
 const audition=async(mode:"original"|"offset")=>{
  if(disabled||busy||!proposal||!validProposal(proposal,clipId,version,delta)||!onAudition||!proposal.previewLocalTempoMap)return;
  const start=compareOrigin.current??Math.max(0,Math.round(playheadMs??proposal.oldStartMs)),generation=++auditionGeneration.current;
  compareOrigin.current=start;auditionActive.current=true;auditionPending.current=true;setBusy(true);setMessage(null);
  try{
   const scheduled=await onAudition(proposal,mode,start);
   if(generation!==auditionGeneration.current)return;
   if(!scheduled){stopComparison();setAuditionEvidence(null);setMessage("This comparison did not start. Check the offset, playhead or saved loop and try again.");return;}
   setAuditionMode(mode);
   setAuditionEvidence(prior=>({fingerprint:proposal.fingerprint,cue:start,original:mode==="original"||!!(prior?.fingerprint===proposal.fingerprint&&prior.cue===start&&prior.original),offset:mode==="offset"||!!(prior?.fingerprint===proposal.fingerprint&&prior.cue===start&&prior.offset)}));
   setMessage(null);
  }catch{if(generation===auditionGeneration.current){stopComparison();setAuditionEvidence(null);setMessage("This comparison did not start. Check the offset, playhead or saved loop and try again.");}}
  finally{if(generation===auditionGeneration.current){auditionPending.current=false;setBusy(false);}}
 };
 const request=async(operation:"refine-preview"|"refine-apply")=>{
  if(disabled||busy||!validDelta)return;
  if(operation==="refine-apply"&&(!proposal||!validProposal(proposal,clipId,version,delta)))return;
  const generation=roughGeneration.current;
  stopComparison();setBusy(true);setMessage(null);setCutProposal(null);
  try{
   const response=await fetch(`/api/remixes/${remixId}/clips/batch-edit`,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({operation,clipIds:[clipId],expectedVersion:version,timelineDeltaMs:delta,...(suggestionReceipt?{suggestionReceipt}:{}),
      ...(operation==="refine-apply"?{approved:true,fingerprint:proposal!.fingerprint}:{})})});
   const result=await response.json().catch(()=>({}));
   if(operation==="refine-preview"&&generation!==roughGeneration.current)return;
   if(!response.ok){setProposal(null);if(result.code==="REFINEMENT_SUGGESTION_STALE")setSuggestionReceipt(null);setMessage(result.error??"The fitted vocal could not be moved.");return;}
   if(operation==="refine-preview"){
    if(!validProposal(result,clipId,version,delta)){setMessage("The timing check returned an invalid proposal.");return;}
    setProposal(result);return;
   }
   setProposal(null);setSuggestionReceipt(null);
   const loaded=await onApplied(remixId,version);
   setMessage(loaded?"Saved. Restore ‘Before vocal refinement’ in Versions to undo.":"Saved on the previous arrangement. Reload it to hear the change.");
  }catch{if(operation==="refine-preview"&&generation!==roughGeneration.current)return;setMessage("The timing request did not complete. Reload before trying again.");setProposal(null);}
  finally{setBusy(false);}
 };
 const suggest=async()=>{
  if(disabled||busy||!isDraftSlice||!validDelta)return;
  const generation=roughGeneration.current,rough=delta,stillCurrent=()=>generation===roughGeneration.current&&liveIdentity.current.remixId===remixId&&liveIdentity.current.version===version&&liveIdentity.current.clipId===clipId;stopComparison();setBusy(true);setMessage(null);setProposal(null);setCutProposal(null);setSuggestionReceipt(null);
  try{
   const response=await fetch("/api/remixes/"+remixId+"/clips/batch-edit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"refine-suggest",clipIds:[clipId],expectedVersion:version,timelineDeltaMs:rough})});
   const result=await response.json().catch(()=>({}));if(!stillCurrent())return;
   if(!response.ok){setMessage(result.error??"No independently verified cleanup was found. Your rough placement remains.");return;}
   if(result.expectedVersion!==version||result.clipId!==clipId||result.roughDeltaMs!==rough||!Number.isSafeInteger(result.correctionMs)||Math.abs(result.correctionMs)<10||Math.abs(result.correctionMs)>150||!Number.isSafeInteger(result.suggestedDeltaMs)||result.suggestedDeltaMs!==rough+result.correctionMs||Math.abs(result.suggestedDeltaMs)>maxOffsetMs){setMessage("The cleanup suggestion no longer matches this draft.");return;}
   setSuggestionReceipt(typeof result.suggestionReceipt==="string"?result.suggestionReceipt:null);setValue(String(result.suggestedDeltaMs));setMessage(Math.abs(result.suggestedDeltaMs)<10?"The original placement is closer to the verified groove. No move is necessary.":"Verified rhythmic cleanup: "+(result.correctionMs>0?"+":"")+result.correctionMs+" ms from your rough position. Check the offset and compare before applying.");
  }catch{if(stillCurrent())setMessage("The cleanup check could not complete. Your draft is unchanged.");}finally{setBusy(false);}
 };
 const splitRequest=async(operation:"split-preview"|"split-apply")=>{
  if(disabled||busy||!validCut)return;
  if(operation==="split-apply"&&(!cutProposal||!validSplit(cutProposal)))return;
  const generation=roughGeneration.current;
  stopComparison();setBusy(true);setMessage(null);setProposal(null);setSuggestionReceipt(null);
  try{
   const response=await fetch(`/api/remixes/${remixId}/clips/batch-edit`,{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({operation,clipIds:[clipId],expectedVersion:version,splitOffsetMs:cut,preferQuietCut,
      ...(operation==="split-apply"?{approved:true,fingerprint:cutProposal!.fingerprint}:{})})});
   const result=await response.json().catch(()=>({}));
   if(operation==="split-preview"&&generation!==roughGeneration.current)return;
   if(!response.ok){setCutProposal(null);setMessage(result.error??"The fitted vocal could not be cut.");return;}
   if(operation==="split-preview"){if(!validSplit(result)){setMessage("The cut check returned an invalid proposal.");return;}setCutProposal(result);return;}
   setCutProposal(null);const loaded=await onApplied(remixId,version);
   setMessage(loaded?"Saved two exact fitted clips. Restore Before fitted vocal cut in Versions to undo.":"Saved on the previous arrangement. Reload it to see the cut.");
  }catch{if(operation==="split-preview"&&generation!==roughGeneration.current)return;setCutProposal(null);setMessage("The cut request did not complete. Reload before trying again.");}finally{setBusy(false);}
 };
 return <section className="arrangement-settings" aria-label="Fitted vocal timing">
  <b>Draft timing · preserve fit</b>
  <span>Move this fitted vocal clip without resetting its source timing, pitch, or pauses. Internal cuts can move into confirmed quiet space without changing the performance.</span>
  <label>Offset (ms) <input aria-label="Fitted vocal offset in milliseconds" type="number" min={-maxOffsetMs} max={maxOffsetMs} step={isDraftSlice?1:10} value={value} disabled={disabled||busy}
   onChange={e=>{stopComparison();setSuggestionReceipt(null);setValue(e.target.value);setProposal(null);setMessage(null);}} /></label>
  {isDraftSlice&&clipStartMs!==undefined&&playheadMs!==undefined&&<button type="button" className="button secondary" disabled={disabled||busy||Math.abs(playheadMs-clipStartMs)<10||Math.abs(playheadMs-clipStartMs)>maxOffsetMs} onClick={()=>{stopComparison();setSuggestionReceipt(null);setValue(String(Math.round(playheadMs-clipStartMs)));setProposal(null);setMessage(null);}}>Place at playhead</button>}
  {isDraftSlice&&<button type="button" className="button secondary" disabled={disabled||busy||!validDelta} onClick={()=>void suggest()}>Suggest rhythmic cleanup</button>}
  <button type="button" className="button secondary" disabled={disabled||busy||!validDelta} onClick={()=>void request("refine-preview")}>Check offset</button>
  {proposal&&validProposal(proposal,clipId,version,delta)&&<span role="status">{(proposal.oldStartMs/1000).toFixed(3)}s → {(proposal.newStartMs/1000).toFixed(3)}s. Other clips remain unchanged. A reversible version will be saved.{suggestionReceipt?" Your approval of this suggestion will be saved in the version.":""}</span>}
  {proposal&&proposal.previewLocalTempoMap&&onAudition&&<div className="clip-edit-row"><button type="button" className="button secondary" disabled={disabled||busy} onClick={()=>void audition("original")}>Hear original</button><button type="button" className="button secondary" disabled={disabled||busy} onClick={()=>void audition("offset")}>Hear checked offset</button>{(auditionMode||auditionPending.current)&&<><button type="button" className="button secondary" onClick={stopComparison}>Stop comparison</button><span role="status">{auditionPending.current?"Starting comparison preview":auditionMode==="offset"?"Unsaved offset preview":"Original arrangement preview"}. Both start at the same playhead; nothing is saved.</span></>}</div>}
  <VocalDraftPreference remixId={remixId} version={version} clipId={clipId} proposal={proposal&&validProposal(proposal,clipId,version,delta)?proposal:null} evidence={auditionEvidence} suggestionReceipt={suggestionReceipt} disabled={disabled||busy}/>
  {proposal?.edgeContextWarning&&<span role="alert">{proposal.edgeContextWarning==="nearby-vocal-activity"?"Nearby vocal activity occurs on both sides of this cut. It may split a syllable. Listen to the checked offset before deliberately applying it.":"The wider vocal context could not be verified. Listen to the checked offset before deliberately applying it."}</span>}
  {proposal&&<button type="button" className="button" disabled={disabled||busy||!validProposal(proposal,clipId,version,delta)} onClick={()=>void request("refine-apply")}>{proposal.edgeContextWarning?"Apply offset anyway":"Apply offset"}</button>}
  {proposal&&<button type="button" className="button secondary" disabled={busy} onClick={()=>{stopComparison();setProposal(null);setSuggestionReceipt(null);}}>Cancel</button>}
  {allowSplit&&<div className="clip-edit-row">
   <label>Cut position within clip (ms) <input aria-label="Fitted vocal cut in milliseconds" type="number" min="100" max={Math.max(100,(durationMs??0)-100)} step="1" value={cutValue} disabled={disabled||busy} onChange={e=>{setCutValue(e.target.value);setCutProposal(null);setMessage(null);}}/></label>
   {clipStartMs!==undefined&&playheadMs!==undefined&&<button type="button" className="button secondary" disabled={disabled||busy||playheadMs-clipStartMs<100||playheadMs-clipStartMs>(durationMs??0)-100} onClick={()=>{setCutValue(String(Math.round(playheadMs-clipStartMs)));setCutProposal(null);setMessage(null);}}>Use playhead</button>}
   <label><input aria-label="Prefer nearby quiet cut" type="checkbox" checked={preferQuietCut} disabled={disabled||busy} onChange={e=>{setPreferQuietCut(e.target.checked);setCutProposal(null);setMessage(null);}}/> Prefer nearby quiet pause (within 250ms)</label>
   <button type="button" className="button secondary" disabled={disabled||busy||!validCut} onClick={()=>void splitRequest("split-preview")}>Check cut</button>
   {cutProposal&&validSplit(cutProposal)&&<span role="status">Cut at {(cutProposal.splitTimelineMs/1000).toFixed(3)}s{cutProposal.actualSplitOffsetMs!==cut?(" ("+(cutProposal.actualSplitOffsetMs-cut>0?"+":"")+(cutProposal.actualSplitOffsetMs-cut)+"ms from your cursor)"):""}; both parts preserve the original fitted audio. A reversible version will be saved.</span>}
   {cutProposal&&<button type="button" className="button" disabled={disabled||busy||!validSplit(cutProposal)} onClick={()=>void splitRequest("split-apply")}>Apply cut</button>}
   {cutProposal&&<button type="button" className="button secondary" disabled={busy} onClick={()=>setCutProposal(null)}>Cancel cut</button>}
  </div>}
  {message&&<span role="status">{message}</span>}
  {disabled&&<span>Save the current edits first.</span>}
 </section>;
}
