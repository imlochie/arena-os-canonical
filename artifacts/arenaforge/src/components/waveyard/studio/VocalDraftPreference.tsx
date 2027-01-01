"use client";
import {useEffect,useRef,useState} from "react";
import type {CheckedOffsetProposal} from "./checked-offset-audition";

export type DraftAuditionEvidence={fingerprint:string;cue:number;original:boolean;offset:boolean};
type Preference="original"|"offset"|"neither";
type Reason="timing-pocket"|"breathing-phrasing"|"ending"|"other";
type Saved={id:string;proposalFingerprint:string;auditionStartMs:number;preference:Preference;reason:Reason|null;oldStartMs:number;newStartMs:number;arrangementVersion:number};
const labels={original:"Prefer original",offset:"Prefer checked offset",neither:"Neither sounds right"};
const reasonLabels={"timing-pocket":"Timing / pocket","breathing-phrasing":"Breathing / phrasing",ending:"Ending",other:"Other"};
const isSaved=(x:unknown):x is Saved=>{
 if(!x||typeof x!=="object")return false;
 const a=x as Partial<Saved>;
 return typeof a.id==="string"&&typeof a.proposalFingerprint==="string"&&Number.isSafeInteger(a.auditionStartMs)&&Number.isSafeInteger(a.arrangementVersion)&&
  Number.isSafeInteger(a.oldStartMs)&&Number.isSafeInteger(a.newStartMs)&&typeof a.preference==="string"&&Object.hasOwn(labels,a.preference)&&
  (a.reason===null||typeof a.reason==="string"&&Object.hasOwn(reasonLabels,a.reason));
};
export function VocalDraftPreference({remixId,version,clipId,proposal,evidence,suggestionReceipt,disabled}:{
 remixId:string;version:number;clipId:string;proposal:CheckedOffsetProposal|null;evidence:DraftAuditionEvidence|null;suggestionReceipt:string|null;disabled:boolean;
}){
 const [reason,setReason]=useState<Reason|"">(""),[rows,setRows]=useState<Saved[]>([]),[showHistory,setShowHistory]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null);
 const endpoint="/api/remixes/"+encodeURIComponent(remixId)+"/vocal-draft-preferences";
 const ready=!!proposal&&!!evidence&&proposal.fingerprint===evidence.fingerprint&&evidence.original&&evidence.offset;
 const identity=ready?proposal!.fingerprint+":"+evidence!.cue:null;
 const current=useRef(identity);current.current=identity;
 useEffect(()=>{setReason("");setMessage(null);},[identity]);
 const existing=ready?rows.find(row=>row.proposalFingerprint===proposal!.fingerprint&&row.auditionStartMs===evidence!.cue):undefined;
 async function load(){
  setBusy(true);setMessage(null);
  try{const response=await fetch(endpoint,{cache:"no-store"}),body=await response.json();
   if(!response.ok||!Array.isArray(body.preferences)||!body.preferences.every(isSaved))throw Error(body.error??"Could not load private preferences.");
   setRows(body.preferences);setShowHistory(true);
  }catch(e){setMessage(e instanceof Error?e.message:"Could not load private preferences.");}finally{setBusy(false);}
 }
 async function save(preference:Preference){
  if(disabled||busy||!proposal||!evidence||!ready)return;
  const expected=identity;
  setBusy(true);setMessage(null);
  try{
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({expectedVersion:version,clipId,timelineDeltaMs:proposal.timelineDeltaMs,fingerprint:proposal.fingerprint,...(suggestionReceipt?{suggestionReceipt}:{}),auditionStartMs:evidence.cue,originalAuditionStartMs:evidence.cue,offsetAuditionStartMs:evidence.cue,preference,reason:reason||null})});
   const body=await response.json();if(!response.ok||!isSaved(body.preference)||body.preference.preference!==preference||body.preference.proposalFingerprint!==proposal.fingerprint||body.preference.auditionStartMs!==evidence.cue)throw Error(body.error??"Could not save private preference.");
   const saved=body.preference as Saved;setRows(prior=>[saved,...prior.filter(row=>row.id!==saved.id)]);
   if(current.current===expected)setMessage("Private preference saved. No arrangement changes or automatic learning.");
  }catch(e){if(current.current===expected)setMessage(e instanceof Error?e.message:"Could not save private preference.");}finally{setBusy(false);}
 }
 async function remove(id:string){
  if(busy)return;setBusy(true);setMessage(null);
  try{const r=await fetch(endpoint+"?id="+encodeURIComponent(id),{method:"DELETE"});if(!r.ok)throw Error("Could not remove private preference.");
   setRows(prior=>prior.filter(row=>row.id!==id));setMessage("Private preference removed.");
  }catch(e){setMessage(e instanceof Error?e.message:"Could not remove private preference.");}finally{setBusy(false);}
 }
 return <div className="clip-edit-row" aria-label="Private vocal comparison preferences">
  {ready&&<><span>Optional: after listening to both placements from the same point, record which you prefer. This does not apply the offset.</span>
   <label>Reason <select aria-label="Vocal comparison preference reason" value={reason} disabled={disabled||busy} onChange={e=>setReason(e.target.value as Reason|"")}><option value="">No reason</option>{Object.entries(reasonLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   {Object.entries(labels).map(([key,label])=><button key={key} type="button" className="button secondary" disabled={disabled||busy} aria-pressed={existing?.preference===key} onClick={()=>void save(key as Preference)}>{label}</button>)}
   {existing&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void remove(existing.id)}>Remove this preference</button>}
  </>}
  <button type="button" className="button secondary" disabled={busy} onClick={()=>showHistory?setShowHistory(false):void load()}>{showHistory?"Hide private preferences":"View private listening preferences"}</button>
  {showHistory&&<span>Up to 200 most recent private comparisons in this arrangement.</span>}
  {showHistory&&(rows.length?<ul>{rows.map(row=><li key={row.id}>{labels[row.preference]} · {row.reason?reasonLabels[row.reason]+" · ":""}{row.oldStartMs} → {row.newStartMs} ms · cue {row.auditionStartMs} ms · version {row.arrangementVersion} <button type="button" className="button secondary" disabled={busy} aria-label={"Remove preference "+row.id} onClick={()=>void remove(row.id)}>Remove</button></li>)}</ul>:<span>No explicit preferences saved.</span>)}
  {message&&<span role="status">{message}</span>}
 </div>;
}
