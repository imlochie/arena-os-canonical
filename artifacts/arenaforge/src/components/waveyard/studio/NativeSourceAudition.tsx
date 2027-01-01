import type {NativeRhythmBankComparison,NativeRawBankReconstructionWindow} from "@workspace/arena/lib/waveyard/studio/native-rhythm-bank-comparison";
import type {NativeVocalBankDisagreement} from "@workspace/arena/lib/waveyard/studio/native-vocal-bank-disagreement";
"use client";
import {useEffect,useRef,useState} from "react";
import {localProtectedVocalContext} from "./LocalVocalTranscript";
import {NativeDrumAuditionFeedback,nativeDrumFeedbackToken} from "./NativeDrumAuditionFeedback";
import type {Source,Stem} from "./types";
import type {ProtectedVocalTiming} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing";
import {MANUAL_BACKING_REPEAT_MAX_MS,manualBackingRepeatCueFrames,nativeBackingRepeatCueGeometry} from "@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue-geometry";
import {MANUAL_VOCAL_CUE_MAX_MS,manualVocalCueFrames} from "@workspace/arena/lib/waveyard/studio/native-manual-vocal-cue";
import {NativeRoutingPlayer} from "./NativeRoutingPlayer";
import {NativeDirectionAudition} from "./NativeDirectionAudition";
import {NATIVE_CHOICES,nativeSourceAuditionPayload,type NativeBalanceChoice,type NativeBassPreparationChoice,type NativeRoleChoice,nativeHarmonyNotice,nativeAuditionFitWarning,nativeVocalTimingNotice,nativeWholePocketNotices,nativeVocalCoverageNotice,nativeDirectionDecisionEvidence,nativeChoiceFromStemDecisions,nativeChoicesForBanks,getNativeAuditionBanks,type NativeAuditionBanks,verifyNativeAuditionPlan,verifyProtectedVocalTimingReply,verifyNativeAuditionPreview,withNativeVocalRestReview,nativeVocalRestReviewNotice,planAndRenderNativeAudition,keepVerifiedQuietAudition,NativeAuditionRequestError,type NativeAuditionPlanReply,type NativeBankSelection,type NativeAuditionBankOption,nativeBankOptionLabel,getNativeVocalBankAudit,getNativeRhythmBankAudit,getNativeRawBankAudit,canAuditRawBank,type NativeRawBankAuditReply,nativeRhythmAuditTargets,nativeRhythmAuditSelection,type NativeRhythmAuditTarget,deriveNativePercussionAlternative,independentPercussionWitness,type NativePercussionRepairReply,NATIVE_VOCAL_ARRANGEMENTS,nativeVocalComparisonScope,nativeVocalComparisonPosition,verifiedInstrumentAlternative,verifiedVocalOutroRecommendation,verifiedBackingRepeatCueRecommendation,verifiedBreakdownOpeningRecommendation,type NativeVocalArrangementChoice} from "./native-source-audition";
type Props={projectId:string;vocalsId:string;bedId:string;vocalName:string;bedName:string;localVocalSource?:Source;localVocalStems?:readonly Stem[];disabled?:boolean;stemDecisions?:Readonly<Record<string,"retain"|"replace"|"layer">>;onBusyChange?:(busy:boolean)=>void;feedbackRevision?:number;onFeedbackChanged?:()=>void};
type VocalListeningReference={url:string;scope:string;choice:NativeVocalArrangementChoice;manualCue:number|null;repeatCue:number|null;result:NativeAuditionPlanReply;saved:boolean};
const label=(r:string)=>r==="other"?"Instruments":r[0]!.toUpperCase()+r.slice(1);
const format=(s:number)=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,"0")}`;
function rawSnrLabel(w:NativeRawBankReconstructionWindow):string{
 return w.sourceMeanSquare===0?"no source energy":w.exactSum?"exact sum":w.snrDb===null?"unavailable":w.snrDb.toFixed(1)+" dB";
}
function rawReconstructionLabel(w:NativeRawBankReconstructionWindow):string{
 const residual=w.residualMeanSquare===0?"zero":(10*Math.log10(w.residualMeanSquare)).toFixed(1)+" dBFS RMS";
 const level=w.combinedDeltaDb===null?"unavailable":w.combinedDeltaDb.toFixed(1)+" dB";
 const corr=w.signedCorrelation===null?"unavailable":w.signedCorrelation.toFixed(3);
 return `SNR ${rawSnrLabel(w)}; residual ${residual}; sum level vs original ${level}; signed correlation ${corr}`;
}
/** This is deliberately an independent audition workflow, not a silent
 * replacement for the existing alignment comparison path. Save is enabled
 * only after the exact plan is rendered; backend binds its identity too. */
export function NativeSourceAudition({projectId,vocalsId,bedId,vocalName,bedName,localVocalSource,localVocalStems=[],disabled,stemDecisions,onBusyChange,feedbackRevision=0,onFeedbackChanged}:Props){
 const [banks,setBanks]=useState<NativeAuditionBanks|null>(null);
 const [bankError,setBankError]=useState<string|null>(null);
 const [bankRefresh,setBankRefresh]=useState(0);
 const [bankSelection,setBankSelection]=useState<NativeBankSelection>({});
 const [bankOptions,setBankOptions]=useState<{vocal:readonly NativeAuditionBankOption[];bed:readonly NativeAuditionBankOption[]}>({vocal:[],bed:[]});
 const allowedChoices=nativeChoicesForBanks(banks);
 const currentChoice=stemDecisions&&banks?nativeChoiceFromStemDecisions(stemDecisions,banks):null;
 const [choice,setChoice]=useState<NativeRoleChoice>("bed-vocal");
 const [balance,setBalance]=useState<NativeBalanceChoice>("vocal-space");
 const [bassPreparation,setBassPreparation]=useState<NativeBassPreparationChoice>("auto");
 const [inspectGroove,setInspectGroove]=useState(false);
 const [drumLeadIn,setDrumLeadIn]=useState(false);
 const [vocalEnding,setVocalEnding]=useState<NativeVocalArrangementChoice>("auto");
 const [manualCue,setManualCue]=useState<number|null>(null);
 const [repeatCue,setRepeatCue]=useState<number|null>(null);
 const [result,setResult]=useState<NativeAuditionPlanReply|null>(null);
 const protectedTimingRef=useRef<ProtectedVocalTiming|undefined>(undefined);
 const [preview,setPreview]=useState<string|null>(null);
 const [drumFeedback,setDrumFeedback]=useState<{url:string;receipt:string;planFingerprint:string;started:boolean}|null>(null);
 const [comparison,setComparison]=useState<VocalListeningReference|null>(null);
 const comparisonRef=useRef<VocalListeningReference|null>(null),previewScope=useRef<string|null>(null);
 const activeAudio=useRef<HTMLAudioElement|null>(null),comparisonAudio=useRef<HTMLAudioElement|null>(null);
 const [comparisonError,setComparisonError]=useState<string|null>(null);
 const [busy,setBusy]=useState<"plan"|"render"|"save"|"audit"|null>(null);
 const [error,setError]=useState<string|null>(null);
 const [saved,setSaved]=useState(false);
 const [frequencyOffer,setFrequencyOffer]=useState(false);
 const [frequencyPreview,setFrequencyPreview]=useState<{url:string;ratio:number;quiet?:{earlierMs:number;cycleSeconds:number};outro?:{extensionMs:number;echoSeconds:number};keep?:{payload:ReturnType<typeof nativeSourceAuditionPayload>;plan:NativeAuditionPlanReply;quietPreviewSha256:string;saved:boolean}}|null>(null);
 const frequencyUrl=useRef<string|null>(null),frequencyAudio=useRef<HTMLAudioElement|null>(null);
 const [audit,setAudit]=useState<NativeVocalBankDisagreement|null>(null);
 const [auditError,setAuditError]=useState<string|null>(null);
 const [rawAudit,setRawAudit]=useState<{side:"vocal"|"bed";value:NativeRawBankAuditReply}|null>(null);
 const [rawAuditError,setRawAuditError]=useState<{side:"vocal"|"bed";message:string}|null>(null);
 const [rhythmAudit,setRhythmAudit]=useState<{side:"vocal"|"bed";value:NativeRhythmBankComparison}|null>(null);
 const [rhythmAuditError,setRhythmAuditError]=useState<{side:"vocal"|"bed";message:string}|null>(null);
 const [percussionRepair,setPercussionRepair]=useState<{side:"vocal"|"bed";value:NativePercussionRepairReply}|null>(null);
 const [percussionRepairError,setPercussionRepairError]=useState<string|null>(null);
 const urlRef=useRef<string|null>(null),generation=useRef(0),requestRef=useRef<AbortController|null>(null);
 const detailsRef=useRef<HTMLDetailsElement|null>(null);
 const choiceTouched=useRef(false),fromCurrentChoices=useRef(false);
 const decisionsSignature=stemDecisions?JSON.stringify(Object.entries(stemDecisions).sort()):null;
 const lastDecisions=useRef(decisionsSignature);
 const needsCurrentBank=Boolean(vocalsId&&bedId);
 useEffect(()=>{
  if(!needsCurrentBank||!vocalsId||!bedId||vocalsId===bedId)return;
  const controller=new AbortController();
  setBanks(null);setBankError(null);setAudit(null);setAuditError(null);setRhythmAudit(null);setRhythmAuditError(null);setRawAudit(null);setRawAuditError(null);setPercussionRepair(null);setPercussionRepairError(null);
  void getNativeAuditionBanks(`/api/waveyard/projects/${projectId}/mashup`,vocalsId,bedId,fetch,controller.signal,bankSelection).then(value=>{
   if(!controller.signal.aborted){setBanks(value);setBankOptions({vocal:value.vocalOptions??[],bed:value.bedOptions??[]});}
  }).catch(e=>{if(!controller.signal.aborted)setBankError(e instanceof Error?e.message:"Current separation banks unavailable.");});
  return ()=>controller.abort();
 },[needsCurrentBank,projectId,vocalsId,bedId,bankRefresh,bankSelection]);
 useEffect(()=>{if(currentChoice&&!choiceTouched.current)setChoice(currentChoice);},[currentChoice]);
 useEffect(()=>{if(choice==="bed-vocal-deep"&&(vocalEnding==="auto"||vocalEnding==="opening"||vocalEnding==="breakdown"||balance==="deep-vocal"&&vocalEnding==="once"))setVocalEnding("repeat");},[choice,balance,vocalEnding]);
 useEffect(()=>{if(choice!=="bed-vocal"||vocalEnding==="opening"||vocalEnding==="breakdown")setManualCue(null);},[choice,vocalEnding]);
 useEffect(()=>{if(choice!=="bed-vocal"||vocalEnding!=="repeat")setRepeatCue(null);},[choice,vocalEnding]);
 useEffect(()=>{if(choice!=="vocal-drums")setDrumLeadIn(false);},[choice]);
 useEffect(()=>{setDrumLeadIn(false);},[bankSelection,bankRefresh]);
 const enabled=!disabled&&vocalsId!==bedId&&Boolean(vocalsId&&bedId)&&Boolean(banks?.nativeBankFingerprint);
 const clearComparison=()=>{
  comparisonAudio.current?.pause();
  if(comparisonRef.current){URL.revokeObjectURL(comparisonRef.current.url);comparisonRef.current=null;}
  setComparison(null);setComparisonError(null);
 };
 const invalidate=(preserveComparison=false)=>{
  protectedTimingRef.current=undefined;
  setDrumFeedback(null);
  activeAudio.current?.pause();
  frequencyAudio.current?.pause();if(frequencyUrl.current){URL.revokeObjectURL(frequencyUrl.current);frequencyUrl.current=null;}setFrequencyOffer(false);setFrequencyPreview(null);
  generation.current++;requestRef.current?.abort();requestRef.current=null;
  if(urlRef.current){URL.revokeObjectURL(urlRef.current);urlRef.current=null;}
  previewScope.current=null;
  if(!preserveComparison)clearComparison();
  setAudit(null);setAuditError(null);setRawAudit(null);setRawAuditError(null);setPercussionRepair(null);setPercussionRepairError(null);setResult(null);setPreview(null);setError(null);setBusy(null);setSaved(false);onBusyChange?.(false);
 };
 useEffect(()=>{
  if(lastDecisions.current!==decisionsSignature&&fromCurrentChoices.current){fromCurrentChoices.current=false;invalidate();}
  lastDecisions.current=decisionsSignature;
 },[decisionsSignature]);
 // Component is keyed by source identity in MashupStudio. Dispose async work
 // and object URLs if either selected track changes or the view closes.
 useEffect(()=>()=>{generation.current++;requestRef.current?.abort();if(urlRef.current)URL.revokeObjectURL(urlRef.current);if(comparisonRef.current)URL.revokeObjectURL(comparisonRef.current.url);frequencyAudio.current?.pause();if(frequencyUrl.current)URL.revokeObjectURL(frequencyUrl.current);onBusyChange?.(false);},[onBusyChange]);
 async function run(action:"plan"|"render"|"save",choiceOverride?:NativeRoleChoice,renderAfterPlan=false,endingOverride?:NativeVocalArrangementChoice,manualCueOverride?:number|null,repeatCueOverride?:number|null,drumLeadInOverride?:boolean,protectedTimingOverride?:ProtectedVocalTiming){
  // Freeze the exact selected roles and mix balance for this whole request
  // chain. React state may not update until after the first fetch begins.
  if(!enabled||busy||action!=="plan"&&!result||action==="save"&&(!preview||saved))return;
  const requestedChoice=choiceOverride??choice,requestedEndingRaw=endingOverride??vocalEnding,requestedEnding=requestedChoice!=="bed-vocal"&&(requestedEndingRaw==="auto"||requestedEndingRaw==="breakdown")?"repeat":requestedEndingRaw;
  const requestedCue=requestedChoice==="bed-vocal"&&requestedEnding!=="opening"&&requestedEnding!=="breakdown"?(manualCueOverride!==undefined?manualCueOverride:endingOverride!==undefined&&endingOverride!==vocalEnding?null:manualCue):null;
  const requestedRepeat=requestedChoice==="bed-vocal"&&requestedEnding==="repeat"&&requestedCue===null?(repeatCueOverride!==undefined?repeatCueOverride:endingOverride!==undefined&&endingOverride!==vocalEnding?null:repeatCue):null;
  if(requestedChoice==="bed-vocal-deep"&&(requestedEnding==="opening"||requestedEnding==="once"&&balance==="deep-vocal")){setError("For a Deep instrumental outro choose original levels and Complete vocal once; measured opening is available on Standard backing only.");return;}
  if(!allowedChoices.includes(requestedChoice)){setError("Choose a supported stem arrangement for the selected separation banks.");return;}
  const requestedDrumLeadIn=requestedChoice==="vocal-drums"&&(drumLeadInOverride??drumLeadIn);
  const protectedTiming=action==="plan"?protectedTimingOverride:protectedTimingRef.current;
  if(action!=="plan"&&Boolean(result?.nativeProtectedVocalTimingReceipt)!==Boolean(protectedTiming)){
   setError("The local timing context changed. Re-plan before auditioning.");return;
  }
  const payload={...nativeSourceAuditionPayload(vocalsId,bedId,requestedChoice,balance,banks?.nativeBankFingerprint??undefined,bassPreparation,bankSelection,(requestedEnding==="once"||requestedEnding==="opening"),requestedEnding==="opening",requestedCue,requestedRepeat,(requestedEnding==="auto"||requestedEnding==="breakdown"),requestedEnding==="breakdown",false,false,false,requestedDrumLeadIn,protectedTiming),...(action==="plan"&&inspectGroove?{nativeSourceSubdivisionContext:true}:{})};
  if(action==="plan"){invalidate(Boolean(comparisonRef.current&&comparisonRef.current.scope===nativeVocalComparisonScope(payload)));choiceTouched.current=true;fromCurrentChoices.current=Boolean(choiceOverride);if(choiceOverride)setChoice(choiceOverride);setDrumLeadIn(requestedDrumLeadIn);}
  if(action==="render")setDrumFeedback(null);
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy(action);onBusyChange?.(true);setError(null);
  try{
   const url=`/api/waveyard/projects/${projectId}/mashup`;
   if(action==="plan"&&renderAfterPlan){
    const {blob,plan:renderedPlan,drumFeedbackReceipt}=await planAndRenderNativeAudition({url,payload,signal:controller.signal,request:fetch,onPlan:body=>{
     if(id===generation.current){protectedTimingRef.current=protectedTiming;setResult(body);setBusy("render");}
    }});
    if(id!==generation.current)return;
    protectedTimingRef.current=protectedTiming;setResult(renderedPlan);
    activeAudio.current?.pause();if(urlRef.current)URL.revokeObjectURL(urlRef.current);
    urlRef.current=URL.createObjectURL(blob);previewScope.current=nativeVocalComparisonScope(payload);setPreview(urlRef.current);setSaved(false);
    setDrumFeedback(requestedChoice==="vocal-drums"&&drumFeedbackReceipt?{url:urlRef.current,receipt:drumFeedbackReceipt,planFingerprint:renderedPlan.nativePlanFingerprint,started:false}:null);
    return;
   }
   const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
    body:JSON.stringify({action,...payload,...(action!=="plan"?{nativePlanFingerprint:result!.nativePlanFingerprint}:{})})});
   if(id!==generation.current)return;
   if(!response.ok){
    const body=await response.json().catch(()=>({}));
    if(id!==generation.current)return;
    if(response.status===409){invalidate();setBankRefresh(n=>n+1);setError(body.error??"Plan changed. Re-plan before auditioning.");return;}
    if(body.nativeSelectedVocalFrequencyAvailable===true&&requestedChoice==="bed-vocal")setFrequencyOffer(true);
    throw Error(body.error??"That native-clock candidate is unavailable.");
   }
   if(action==="plan"){
    const body=await verifyProtectedVocalTimingReply(verifyNativeAuditionPlan(await response.json(),payload),payload);
    if(id!==generation.current)return;
    protectedTimingRef.current=protectedTiming;setResult(body);
   }else if(action==="render"){
    const blob=await verifyNativeAuditionPreview(response,result!,controller.signal);if(id!==generation.current)return;
    setResult(withNativeVocalRestReview(response,result!));
    activeAudio.current?.pause();if(urlRef.current)URL.revokeObjectURL(urlRef.current);
    urlRef.current=URL.createObjectURL(blob);previewScope.current=nativeVocalComparisonScope(payload);setPreview(urlRef.current);setSaved(false);
    const receipt=nativeDrumFeedbackToken(response);
    setDrumFeedback(requestedChoice==="vocal-drums"&&receipt?{url:urlRef.current,receipt,planFingerprint:result!.nativePlanFingerprint,started:false}:null);
   }else{
    const body=await response.json();if(id!==generation.current)return;
    if(!body.ok||body.nativePlanFingerprint!==result!.nativePlanFingerprint||JSON.stringify(body.nativeProtectedVocalTimingReceipt??null)!==JSON.stringify(result!.nativeProtectedVocalTimingReceipt??null))throw Error("Could not verify the saved audition.");
    setSaved(true);
   }
  }catch(e){if(id===generation.current&&!controller.signal.aborted){
   if(e instanceof NativeAuditionRequestError&&e.status===409){invalidate();setBankRefresh(n=>n+1);}
   if(e instanceof NativeAuditionRequestError&&e.selectedVocalFrequencyAvailable&&requestedChoice==="bed-vocal")setFrequencyOffer(true);
   setError(e instanceof Error?e.message:"Native audition failed.");
  }}
  finally{if(id===generation.current){setBusy(null);requestRef.current=null;onBusyChange?.(false);}}
 }
 async function tryFrequencyPreview(quietArrangement=false,outroAudition=false){
  if(!frequencyOffer||!enabled||busy||choice!=="bed-vocal"||!banks?.nativeBankFingerprint)return;
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy("plan");onBusyChange?.(true);setError(null);
  try{
   const payload=nativeSourceAuditionPayload(vocalsId,bedId,"bed-vocal","unity",banks.nativeBankFingerprint,"auto",bankSelection,false,false,null,null,false,false,true,quietArrangement,outroAudition);
   const {blob,plan,quietPreviewSha256}=await planAndRenderNativeAudition({url:`/api/waveyard/projects/${projectId}/mashup`,payload,signal:controller.signal,request:fetch,onPlan:()=>{if(id===generation.current)setBusy("render");}});
   if(id!==generation.current||controller.signal.aborted)return;
   const e=plan.nativeRolePlan.nativeSelectedVocalFrequency;if(!e)throw Error("The explicit frequency-only evidence was not returned.");
   frequencyAudio.current?.pause();if(frequencyUrl.current)URL.revokeObjectURL(frequencyUrl.current);
   frequencyUrl.current=URL.createObjectURL(blob);activeAudio.current?.pause();comparisonAudio.current?.pause();
   const quiet=plan.nativeSelectedVocalQuietArrangement;const outro=plan.nativeSelectedVocalOutro;setFrequencyPreview({url:frequencyUrl.current,ratio:e.durationRatio,...(quiet?{quiet:{earlierMs:quiet.trimFrames/44.1,cycleSeconds:quiet.cycleFrames/44100}}:{}),...(outro?{outro:{extensionMs:outro.extensionFrames/44.1,echoSeconds:outro.echoFrames/44100}}:{}),
    ...(quiet&&quietPreviewSha256?{keep:{payload,plan,quietPreviewSha256,saved:false}}:{})});
  }catch(e){if(id===generation.current&&!controller.signal.aborted){if(e instanceof NativeAuditionRequestError&&e.status===409){invalidate();setBankRefresh(n=>n+1);}setError(e instanceof Error?e.message:"Frequency preview failed.");}}
  finally{if(id===generation.current){requestRef.current=null;setBusy(null);onBusyChange?.(false);}}
 }
 async function keepFrequencyPreview(){
  const accepted=frequencyPreview?.keep;
  if(!accepted||accepted.saved||!enabled||busy||choice!=="bed-vocal"||accepted.payload.nativeBankFingerprint!==banks?.nativeBankFingerprint)return;
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy("save");onBusyChange?.(true);setError(null);
  try{
   await keepVerifiedQuietAudition({url:`/api/waveyard/projects/${projectId}/mashup`,...accepted,signal:controller.signal,request:fetch});
   if(id!==generation.current||controller.signal.aborted)return;
   setFrequencyPreview(current=>current?.keep===accepted?{...current,keep:{...accepted,saved:true}}:current);
  }catch(e){if(id===generation.current&&!controller.signal.aborted){
   if(e instanceof NativeAuditionRequestError&&e.status===409){invalidate();setBankRefresh(n=>n+1);}
   setError(e instanceof Error?e.message:"Could not keep the auditioned arrangement.");
  }}finally{if(id===generation.current){setBusy(null);requestRef.current=null;onBusyChange?.(false);}}
 }
 const currentComparisonScope=()=>vocalsId&&bedId&&vocalsId!==bedId&&banks?.nativeBankFingerprint&&(choice==="bed-vocal"||choice==="bed-vocal-deep")?nativeVocalComparisonScope(nativeSourceAuditionPayload(
  vocalsId,bedId,choice,balance,banks?.nativeBankFingerprint??undefined,bassPreparation,bankSelection)):null;
 function retainCurrentVocalReference(scope:string|null){
  if(scope&&previewScope.current===scope&&urlRef.current&&result){
   if(comparisonRef.current){comparisonAudio.current?.pause();URL.revokeObjectURL(comparisonRef.current.url);}
   const ref={url:urlRef.current,scope,choice:vocalEnding,manualCue,repeatCue,result,saved};
   comparisonRef.current=ref;setComparison(ref);urlRef.current=null;
  }
  invalidate(Boolean(scope&&comparisonRef.current?.scope===scope));
 }
 function changeVocalArrangement(next:NativeVocalArrangementChoice,renderImmediately=false){
  if(next===vocalEnding||busy||!enabled)return;
  const scope=currentComparisonScope();
  if(scope&&comparisonRef.current?.scope===scope&&comparisonRef.current.choice===next&&comparisonRef.current.manualCue===null&&comparisonRef.current.repeatCue===null){chooseReference();return;}
  retainCurrentVocalReference(scope);setVocalEnding(next);setManualCue(null);setRepeatCue(null);
  if(renderImmediately)void run("plan",undefined,true,next,null);
 }
 function changeManualCue(next:number|null){
  if(next===manualCue||busy||!enabled||choice!=="bed-vocal"||vocalEnding==="opening"||vocalEnding==="breakdown")return;
  if(next!==null&&manualVocalCueFrames(next)===null){setError("Enter a whole number of milliseconds between 0 and 15000.");return;}
  const scope=currentComparisonScope(),nextEnding=vocalEnding==="auto"?(result?.nativeRolePlan.nativeVocalPlayOnce?"once":"repeat"):vocalEnding;
  if(scope&&comparisonRef.current?.scope===scope&&comparisonRef.current.choice===nextEnding&&comparisonRef.current.manualCue===next&&comparisonRef.current.repeatCue===null){chooseReference();return;}
  retainCurrentVocalReference(scope);setVocalEnding(nextEnding);setManualCue(next);if(next!==null)setRepeatCue(null);
 }
 function changeBackingRepeatCue(next:number|null,renderImmediately=false){
  if(next===0)next=null;
  if(next===repeatCue||busy||!enabled||choice!=="bed-vocal"||(vocalEnding!=="repeat"&&vocalEnding!=="auto"))return;
  if(next!==null&&manualBackingRepeatCueFrames(next)===null){setError("Enter a whole positive number of milliseconds inside the original backing, or clear the cue.");return;}
  const scope=currentComparisonScope();
  if(scope&&comparisonRef.current?.scope===scope&&comparisonRef.current.choice==="repeat"&&comparisonRef.current.repeatCue===next&&comparisonRef.current.manualCue===null){chooseReference();return;}
  retainCurrentVocalReference(scope);setVocalEnding("repeat");setRepeatCue(next);if(next!==null)setManualCue(null);
  if(renderImmediately)void run("plan",undefined,true,"repeat",null,next);
 }
 function chooseReference(){
  const ref=comparisonRef.current,scope=currentComparisonScope();
  if(!enabled||busy||!ref||ref.scope!==scope)return;
  // Promote the exact previous render, not a fresh plan. The normal Keep
  // request still rechecks its bank and fingerprint against the server.
  activeAudio.current?.pause();comparisonAudio.current?.pause();
  const back=urlRef.current&&result&&previewScope.current===scope&&scope&&(vocalEnding!==ref.choice||manualCue!==ref.manualCue||repeatCue!==ref.repeatCue)
   ?{url:urlRef.current,scope,choice:vocalEnding,manualCue,repeatCue,result,saved}:null;
  if(urlRef.current&&!back)URL.revokeObjectURL(urlRef.current);
  comparisonRef.current=back;setComparison(back);urlRef.current=ref.url;previewScope.current=ref.scope;
  generation.current++;requestRef.current?.abort();requestRef.current=null;
  setVocalEnding(ref.choice);setManualCue(ref.manualCue);setRepeatCue(ref.repeatCue);setResult(ref.result);setPreview(ref.url);setSaved(ref.saved);setError(null);setComparisonError(null);
 }
 async function listenAtSamePoint(target:"active"|"reference"){
  const from=target==="active"?comparisonAudio.current:activeAudio.current,to=target==="active"?activeAudio.current:comparisonAudio.current;
  if(!enabled||busy||!from||!to||!comparisonRef.current||comparisonRef.current.scope!==currentComparisonScope())return;
  const position=nativeVocalComparisonPosition(from.currentTime,to.duration);
  if(position===null){setComparisonError("That point is outside the other preview, or its metadata is still loading. Seek within both arrangements and try again.");return;}
  from.pause();to.currentTime=position;setComparisonError(null);
  try{await to.play();}catch{setComparisonError("Playback could not start. Use the audio controls to listen.");}
 }
 const bankName=(id:string)=>{const option=bankOptions.vocal.find(o=>o.jobId===id);return option?nativeBankOptionLabel(option):"Selected bank";};
 async function compareVocalBanks(){
  const a=bankOptions.vocal.find(o=>o.jobId===banks?.vocal.jobId&&o.kind==="four"),b=bankOptions.vocal.find(o=>o.kind==="four"&&o.jobId!==a?.jobId);
  if(!enabled||busy||!a||!b)return;
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy("audit");onBusyChange?.(true);setAudit(null);setAuditError(null);
  try{const value=await getNativeVocalBankAudit(`/api/waveyard/projects/${projectId}/mashup`,vocalsId,a,b,fetch,controller.signal);if(id===generation.current)setAudit(value);}
  catch(e){if(id===generation.current&&!controller.signal.aborted)setAuditError(e instanceof Error?e.message:"Bank comparison failed.");}
  finally{if(id===generation.current){setBusy(null);requestRef.current=null;onBusyChange?.(false);}}
 }

 // Either source can be the native rhythm carrier. Compare exact banks
 // without changing the existing preview or selected arrangement.
 const rawTargets=(["vocal","bed"] as const).flatMap(side=>{
  const b=banks?.[side],current=bankOptions[side].find(o=>o.jobId===b?.jobId&&o.fingerprint===b?.fingerprint&&o.sourceId===b?.sourceId);
  return current&&canAuditRawBank(current)?[{side,current}]:[];
 });
 async function measureRawBank(side:"vocal"|"bed",current:NativeAuditionBankOption){
  if(disabled||busy||!rawTargets.some(t=>t.side===side&&t.current===current))return;
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy("audit");onBusyChange?.(true);setRawAudit(null);setRawAuditError(null);
  try{const value=await getNativeRawBankAudit(`/api/waveyard/projects/${projectId}/mashup`,current,fetch,controller.signal);if(id===generation.current)setRawAudit({side,value});}
  catch(e){if(id===generation.current&&!controller.signal.aborted)setRawAuditError({side,message:e instanceof Error?e.message:"Source reconstruction measure failed."});}
  finally{if(id===generation.current){setBusy(null);requestRef.current=null;onBusyChange?.(false);}}
 }
 const rhythmTargets=nativeRhythmAuditTargets(banks,bankOptions,choice);
 async function compareRhythmBanks(target:NativeRhythmAuditTarget){
  if(!enabled||busy)return;
  const {side,current,alternate}=target;
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy("audit");onBusyChange?.(true);setRhythmAudit(null);setRhythmAuditError(null);
  try{const value=await getNativeRhythmBankAudit(`/api/waveyard/projects/${projectId}/mashup`,current.sourceId,current,alternate,fetch,controller.signal);if(id===generation.current)setRhythmAudit({side,value});}
  catch(e){if(id===generation.current&&!controller.signal.aborted)setRhythmAuditError({side,message:e instanceof Error?e.message:"Separation comparison failed."});}
  finally{if(id===generation.current){setBusy(null);requestRef.current=null;onBusyChange?.(false);}}
 }
 const percussionChoices=(["vocal","bed"] as const).flatMap(side=>{
  const a=bankOptions[side].find(o=>o.jobId===banks?.[side].jobId),b=independentPercussionWitness(a,bankOptions[side]);
  return a&&b?[{side,a,b}]:[];
 });
 async function repairPercussion(side:"vocal"|"bed",a:NativeAuditionBankOption,b:NativeAuditionBankOption){
  if(!enabled||busy)return;
  const id=++generation.current,controller=new AbortController();requestRef.current=controller;setBusy("audit");onBusyChange?.(true);setPercussionRepair(null);setPercussionRepairError(null);
  try{const value=await deriveNativePercussionAlternative(`/api/waveyard/projects/${projectId}/mashup`,a.sourceId,a,b,fetch,controller.signal);
   if(id!==generation.current||controller.signal.aborted)return;
   setPercussionRepair({side,value});const candidate=value.bank;
   if(candidate)setBankOptions(old=>({...old,[side]:[candidate,...old[side].filter(x=>x.jobId!==candidate.jobId)]}));
  }catch(e){if(id===generation.current&&!controller.signal.aborted)setPercussionRepairError(e instanceof Error?e.message:"Percussion repair failed.");}
  finally{if(id===generation.current){setBusy(null);requestRef.current=null;onBusyChange?.(false);}}
 }
 const name=(id:string)=>id===vocalsId?vocalName:bedName;
 const plan=result?.nativeRolePlan;
 const fitWarning=result?nativeAuditionFitWarning(result):null;
 const harmonyNotice=plan?nativeHarmonyNotice(plan.roles,result?.harmony):null;
 const instrumentAlternative=choice==="vocal-drums-other"&&allowedChoices.includes("vocal-drums")?verifiedInstrumentAlternative(result):null;
 const vocalTimingNotice=plan?nativeVocalTimingNotice(plan.roles):null;
 const coverage=result?nativeVocalCoverageNotice(result):null;
 const restReview=nativeVocalRestReviewNotice(result);
 function cueRest(){
  if(!restReview||!preview||busy)return;const a=activeAudio.current;if(!a)return;
  const t=nativeVocalComparisonPosition(Math.max(0,restReview.cueFrame/44100-1),a.duration);
  if(t===null){setError("The vocal rest is not ready to cue. Wait for the audio to load.");return;}
  a.pause();comparisonAudio.current?.pause();a.currentTime=t;setError(null);
 }
 const lateTail=result?nativeDirectionDecisionEvidence(result).tail:null;
 function cueLateTail(){
  if(!lateTail||!preview||busy)return;const a=activeAudio.current;if(!a)return;
  const t=nativeVocalComparisonPosition(Math.max(0,lateTail.repeatFrame/44100-1),a.duration);
  if(t===null){setError("The ending is not ready to cue. Wait for the audio to load.");return;}
  a.pause();comparisonAudio.current?.pause();a.currentTime=t;setError(null);
 }
 const recommendedOutro=(choice==="bed-vocal"||choice==="bed-vocal-deep"&&balance!=="deep-vocal")&&(vocalEnding==="repeat"||vocalEnding==="auto")?verifiedVocalOutroRecommendation(result):null;
 const repeatGeometry=plan?nativeBackingRepeatCueGeometry(plan,plan.nativeBackingRepeatCue?.sourceStartFrame??0):null;
 const recommendedBreakdown=choice==="bed-vocal"&&vocalEnding==="auto"?verifiedBreakdownOpeningRecommendation(result):null;
 const recommendedRepeat=choice==="bed-vocal"&&(vocalEnding==="repeat"||vocalEnding==="auto")&&manualCue===null&&repeatCue===null?verifiedBackingRepeatCueRecommendation(result):null;

 return <section className="mashup-plan-summary" style={{marginTop:12,padding:12}} aria-label="Source-clock audition">
  {stemDecisions&&!banks&&!bankError&&<p><small>Checking the current separation banks…</small></p>}
  {(bankOptions.vocal.length>1||bankOptions.bed.length>1||bankSelection.nativeVocalBankJobId||bankSelection.nativeBedBankJobId)&&<div className="mashup-pickers" data-testid="native-bank-selectors">
    {([["vocal","nativeVocalBankJobId",vocalName],["bed","nativeBedBankJobId",bedName]] as const).map(([side,key,name])=>
      <label key={key}>{name} separation <select aria-label={side==="vocal"?"Vocal source separation bank":"Backing source separation bank"} value={bankSelection[key]??""} disabled={Boolean(busy)} onChange={e=>{
        invalidate();setBanks(null);choiceTouched.current=false;fromCurrentChoices.current=false;
        const id=e.target.value;setBankSelection(old=>{const next={...old};if(id)next[key]=id;else delete next[key];return next;});
      }}><option value="">Latest original bank</option>{bankOptions[side].map((option,index)=><option key={option.jobId} value={option.jobId}>{nativeBankOptionLabel(option)} (pass {bankOptions[side].length-index})</option>)}</select></label>)}
    <small>Choose a complete separation without replacing the song or changing an existing arrangement. Re-plan after switching.</small>
  </div>}
  {bankError&&<p role="status"><small>{bankError} <button type="button" disabled={Boolean(busy)} onClick={()=>setBankRefresh(n=>n+1)}>Retry bank check</button></small></p>}
  {banks?.vocal.kind==="four"&&bankOptions.vocal.filter(o=>o.kind==="four").length>1&&<div data-testid="native-vocal-bank-audit-control" style={{marginBottom:8}}>
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void compareVocalBanks()}>Compare vocal separation banks</button>
    <small style={{display:"block"}}>Checks the selected vocal song's current four-stem bank against another completed four-stem bank. Read-only; the current blend stays unchanged.</small>
    {auditError&&<p role="alert">{auditError}</p>}
    {audit&&<div data-testid="native-vocal-bank-audit-result" role="status"><p><b>{audit.status==="role-disagreement"?"Separation disagreement":audit.status==="unverified"?"Comparison unverified":"No sustained disagreement found"}</b>: {audit.reason}</p>
      {audit.spans.map(s=><p key={s.startFrame+"-"+s.strongerVocalJobId}>{format(s.startFrame/44100)}–{format(s.endFrame/44100)}: {bankName(s.strongerVocalJobId)} retains more vocal-like signal ({s.medianVocalDifferenceDb.toFixed(1)} dB); {bankName(s.otherAssignmentJobId)} has correlated Instruments energy.</p>)}
    </div>}
  </div>}

  {rawTargets.map(({side,current})=>{
    const value=rawAudit?.side===side&&rawAudit.value.jobId===current.jobId&&rawAudit.value.fingerprint===current.fingerprint&&rawAudit.value.reconstruction.sourceChecksumSha256===current.sourceChecksumSha256?rawAudit.value:null;
    return <div key={"raw-"+side} data-testid={"native-single-bank-raw-audit-"+side}>
    <button type="button" className="button secondary" disabled={Boolean(disabled)||Boolean(busy)} onClick={()=>void measureRawBank(side,current)}>Measure source reconstruction: {side==="vocal"?vocalName:bedName}</button>
    <small style={{display:"block"}}>Owner-only measure of stored source and selected stems on this device/server (up to 15 minutes). No upload or new separation. Reports a verified captured snapshot, not live playback, isolated stem quality or musical fit. Raw primary sum at stored levels; excludes correction residual.</small>
    {rawAuditError?.side===side&&<p role="alert">{rawAuditError.message}</p>}
    {value&&<p role="status">{rawReconstructionLabel(value.reconstruction.full)}. Quarter SNR: {value.reconstruction.quarters.map(rawSnrLabel).join(" / ")}. Raw sum peak {value.rawBankPeak.toFixed(3)}; {value.overRangeSamples} samples beyond full scale (before playback gain).</p>}
    </div>;
  })}
  {rhythmTargets.map(target=>{
    const {side,current,alternate}=target,report=rhythmAudit?.side===side?rhythmAudit.value:null;
    const recommended=Boolean(report?.recommendedJobId===alternate.jobId&&report.banks[0].jobId===current.jobId);
    const selection=report?nativeRhythmAuditSelection(banks,target,choice,report):null;
    const suffix=side==="bed"?"":"-vocal";
    return <div key={side} data-testid={"native-rhythm-bank-audit-control"+suffix} style={{marginBottom:8}}>
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void compareRhythmBanks(target)}>{side==="bed"?"Compare backing separation banks":`Compare separation banks: ${vocalName}`}</button>
    <small style={{display:"block"}}>Measures whole-bank reconstruction, low-end recovery and, for exact four-role banks, upper-frequency fidelity for {side==="vocal"?vocalName:bedName} against the unchanged original. No stem, level, or saved blend is changed.</small>
    {rhythmAuditError?.side===side&&<p role="alert">{rhythmAuditError.message}</p>}
    {report&&<div data-testid={"native-rhythm-bank-audit-result"+suffix} role="status">
      <p><b>{recommended?(report.status==="alternate-retains-upper-spectrum"?"Alternate complete bank retains more upper spectrum":report.status==="alternate-preserves-upper-waveform"?"Alternate complete bank better preserves upper waveform":"Alternate complete bank retains more low end"):report.status==="unverified"?"Comparison unverified":"No verified alternate recovery"}</b>: {report.reason}</p>
      {report.banks.map(row=><p key={row.jobId}>{(bankOptions[side].find(o=>o.jobId===row.jobId)?nativeBankOptionLabel(bankOptions[side].find(o=>o.jobId===row.jobId)!):"Compared bank")}: {row.budget.halves?row.budget.halves.map(h=>`${h.combinedDeltaDb.toFixed(1)} dB`).join(" / ")+" relative to the original (first / second half). Rhythm lanes alone: "+row.budget.halves.map(h=>`${h.rhythmDeltaDb.toFixed(1)} dB`).join(" / "):"insufficient evidence."}</p>)}
      {report.banks.map(row=>row.high&&<p key={row.jobId+"-upper"}>{(bankOptions[side].find(o=>o.jobId===row.jobId)?nativeBankOptionLabel(bankOptions[side].find(o=>o.jobId===row.jobId)!):"Compared bank")} upper spectrum: {row.high.halves.map(h=>h.combinedDeltaDb.toFixed(1)+" dB").join(" / ")} relative to the original; gain-aligned residual {row.high.halves.map(h=>h.gainAlignedResidualDb.toFixed(1)+" dB").join(" / ")}. Lower residual is more faithful complete-bank waveform, not proof of isolated drum quality.</p>)}
      {report.banks.some(row=>row.reconstruction)&&<div data-testid={"native-raw-bank-reconstruction"+suffix}>
       <small>Whole-bank reconstruction, not individual stem quality. Uses raw stereo primary stem sum at stored levels; hidden correction residual excluded. Common storage gain can change these measurements. No gain alignment or recommendation change.</small>
       {report.banks.map(row=>row.reconstruction&&<p key={row.jobId+"-raw"}>{(bankOptions[side].find(o=>o.jobId===row.jobId)?nativeBankOptionLabel(bankOptions[side].find(o=>o.jobId===row.jobId)!):"Compared bank")}: {rawReconstructionLabel(row.reconstruction.full)}. Quarter SNR (first to last): {row.reconstruction.quarters.map(rawSnrLabel).join(" / ")}.</p>)}
      </div>}
      {selection&&<button type="button" className="button secondary" disabled={Boolean(busy)} onClick={()=>{
        invalidate();setBanks(null);choiceTouched.current=true;fromCurrentChoices.current=false;
        setBankSelection(selection);
      }}>Select alternate bank for a new audition</button>}
      {recommended&&!selection&&<small>This alternate does not support the current exact stem layout. Choose another arrangement explicitly to use it.</small>}
    </div>}
  </div>})}
  {percussionChoices.length>0&&<div data-testid="native-percussion-bank-repair-control" style={{marginBottom:8}}>
   {percussionChoices.map(({side,a,b})=><button key={side} type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void repairPercussion(side,a,b)}>Prepare percussion cleanup: {side==="vocal"?vocalName:bedName}</button>)}
   <small style={{display:"block"}}>Uses two complete separation models to check for isolated drum leakage into Instruments. Creates a separate audition bank only if corroborated; your current mix and original banks remain unchanged.</small>
   {percussionRepairError&&<p role="alert">{percussionRepairError}</p>}
   {percussionRepair&&<div role="status" data-testid="native-percussion-bank-repair-result">
    <p>{percussionRepair.value.report.reason}</p>
    {percussionRepair.value.bank&&<><small>{percussionRepair.value.report.events.length} corroborated drum events; complete PCM sum preserved.</small>
     <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={()=>{const candidate=percussionRepair.value.bank;if(!candidate)return;const side=percussionRepair.side;invalidate();setBanks(null);choiceTouched.current=false;fromCurrentChoices.current=false;setBankSelection(old=>({...old,[side==="vocal"?"nativeVocalBankJobId":"nativeBedBankJobId"]:candidate.jobId}));}}>Select cleanup bank for a new audition</button></>}
   </div>}
  </div>}
  {currentChoice&&<div style={{marginBottom:8}}>
   <button type="button" className="button" data-testid="native-audition-current-choices" disabled={!enabled||Boolean(busy)}
    onClick={()=>{if(detailsRef.current)detailsRef.current.open=true;void run("plan",currentChoice,true);}}>{busy?"Preparing blend…":"Audition my current stem choices"}</button>
   <small style={{display:"block"}}>Uses your current Studio stem picks: {NATIVE_CHOICES.find(p=>p.id===currentChoice)?.label}. Nothing is saved automatically.</small>
  </div>}
  {currentChoice==="bed-vocal"&&choice==="bed-vocal"&&banks?.vocal.kind==="four"&&banks?.bed.kind==="four"&&balance!=="deep-vocal"&&
   <NativeDirectionAudition key={`${vocalsId}:${bedId}:${banks.nativeBankFingerprint}:${balance}`} projectId={projectId} vocalId={vocalsId} bedId={bedId} vocalName={vocalName} bedName={bedName}
    banks={banks} balance={balance} disabled={!enabled||Boolean(busy)} onBusyChange={value=>{setBusy(value?"audit":null);onBusyChange?.(value);}}/>}
  <details ref={detailsRef} data-testid="native-source-audition">
  <summary><b>Source-clock audition (experimental)</b></summary>
  <p>Keep one song on its own clock and fit only selected stems. Use two complete four-stem separations or the explicit six-lane Deep backing preset; Unsupported source-clock fits are refused; playable plans can still have unverified musical timing, harmony or endings. Deep backing keeps its original levels and pitch; the incoming vocalist can be fitted only when independently corroborated. Optional vocal lift is verified separately. The normal alignment options above stay unchanged.</p>
  {stemDecisions&&banks&&!currentChoice&&<p data-testid="native-current-choice-unavailable"><small>The current separation banks and stem picks do not support an exact source-clock preview. No role will be silently dropped or replaced.</small></p>}
  {banks?.vocal.kind==="four"&&banks?.bed.kind==="four"&&choice!=="bed-vocal-deep"&&<NativeRoutingPlayer choice={choice} vocalName={vocalName} bedName={bedName} disabled={!enabled||Boolean(busy)} onChoice={next=>{invalidate();choiceTouched.current=true;fromCurrentChoices.current=false;setChoice(next);if(balance==="deep-vocal")setBalance("vocal-space");}} onAudition={()=>void run("plan",undefined,true)}/>}
  <div className="mashup-pickers">
   <label>Stem choices <select aria-label="Native audition roles" value={choice} disabled={Boolean(busy)||!allowedChoices.length} onChange={e=>{invalidate();choiceTouched.current=true;fromCurrentChoices.current=false;setChoice(e.target.value as NativeRoleChoice);if(e.target.value==="bed-vocal-deep"&&(vocalEnding==="opening"||vocalEnding==="auto"||vocalEnding==="breakdown"))setVocalEnding("repeat");if(e.target.value!=="bed-vocal-deep"&&balance==="deep-vocal")setBalance("vocal-space");}}>
    {NATIVE_CHOICES.map(p=><option key={p.id} value={p.id} disabled={!allowedChoices.includes(p.id)}>{p.label}</option>)}
   </select></label>
   {banks&&!allowedChoices.includes(choice)&&<p role="status" data-testid="native-bank-role-unavailable"><small>These separation banks do not support the selected arrangement. {allowedChoices.length?"Choose an available stem arrangement above.":"Choose compatible complete separation banks."} Nothing has been changed.</small></p>}
   <label>Mix balance <select aria-label="Native audition balance" value={balance} disabled={Boolean(busy)} onChange={e=>{invalidate();setBalance(e.target.value as NativeBalanceChoice);if(e.target.value==="deep-vocal"&&vocalEnding!=="repeat")setVocalEnding("repeat");}}>
    <option value="vocal-space">Vocal space (measured overlap)</option><option value="source-level">Match source role levels</option><option value="unity">Original stem levels</option><option value="deep-vocal" disabled={choice!=="bed-vocal-deep"}>Deep: lift buried vocal only</option>
   </select></label>
   {choice==="vocal-drums"&&<label><input type="checkbox" aria-label="Keep original drum lead-in when incoming drums are quiet" checked={drumLeadIn} disabled={!enabled||Boolean(busy)} onChange={e=>{invalidate();setDrumLeadIn(e.target.checked);}}/> Keep original drum lead-in when incoming drums are quiet <small>(separate editable lane; only if actual donor silence is measured)</small></label>}
   {choice==="vocal-drums-bass"&&<label>Bass preparation <select aria-label="Native bass preparation" value={bassPreparation} disabled={Boolean(busy)} onChange={e=>{invalidate();setBassPreparation(e.target.value as NativeBassPreparationChoice);}}>
    <option value="auto">Automatic (verified timing)</option><option value="legacy">Original preparation (compare)</option>
   </select></label>}
   {(choice==="bed-vocal"||choice==="bed-vocal-deep")&&<label>Vocal arrangement <select aria-label="Native vocal arrangement" value={vocalEnding} disabled={!enabled||Boolean(busy)} onChange={e=>changeVocalArrangement(e.target.value as NativeVocalArrangementChoice)}>
    {choice==="bed-vocal"&&<option value="auto">Automatic ending (avoid a cut-off vocal repeat when verified)</option>}<option value="repeat">Repeat vocal to fill backing (verified quiet ending when possible)</option><option value="once" disabled={choice==="bed-vocal-deep"&&balance==="deep-vocal"}>Play complete vocal once, then instrumental outro</option>{choice==="bed-vocal"&&<option value="opening">Fit complete vocal to measured backing opening</option>}{choice==="bed-vocal"&&(recommendedBreakdown||vocalEnding==="breakdown")&&<option value="breakdown">Wait for the full backing after breakdown</option>}
   </select><small>Keep the full singer and original backing. {choice==="bed-vocal"?"Optionally wait for a verified bass-and-instruments opening.":"All five Deep backing lanes stay intact; measured opening needs Standard backing."}</small></label>}
   {choice==="bed-vocal"&&vocalEnding!=="opening"&&vocalEnding!=="breakdown"&&<div data-testid="native-vocal-manual-cue">
    <label>Whole-vocal start cue <input type="number" aria-label="Manual whole-vocal start cue in milliseconds" min={0} max={MANUAL_VOCAL_CUE_MAX_MS} step={1}
      placeholder="Auto" value={manualCue??""} disabled={!enabled||Boolean(busy)} onChange={e=>changeManualCue(e.target.value===""?null:Number(e.target.value))}/> ms</label>
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)||manualCue===null} onClick={()=>changeManualCue(null)}>Auto cue</button>
    <small style={{display:"block"}}>Leave blank for automatic placement. Enter the complete vocal file's start, not its first audible lyric. A manual cue retains the entire performance and original backing clock; a new audition checks harmony and levels at your chosen spot. If the singer repeats, choose Complete vocal once first.</small>
   </div>}
   {choice==="bed-vocal"&&(vocalEnding==="repeat"||vocalEnding==="auto"&&!plan?.nativeVocalPlayOnce)&&<div data-testid="native-backing-repeat-cue">
    <label>Backing repeat source start <input type="number" aria-label="Backing repeat source start in milliseconds" min={0} max={repeatGeometry?Math.floor((repeatGeometry.repeatStartFrame-repeatGeometry.repeatFrames)/44.1):MANUAL_BACKING_REPEAT_MAX_MS} step={1} placeholder="Beginning (0)" value={repeatCue??""} disabled={!enabled||Boolean(busy)} onChange={e=>changeBackingRepeatCue(e.target.value===""?null:Number(e.target.value))}/> ms</label>
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)||repeatCue===null} onClick={()=>changeBackingRepeatCue(null)}>Repeat from beginning</button>
    <small style={{display:"block"}}>When the backing is shorter than the singer, move all three native backing layers together from a chosen position for the final repeat. The complete first backing pass and vocal stay intact. This does not verify groove or harmony. Separate from a manual vocal cue.</small>
   </div>}
   <label><input type="checkbox" aria-label="Check source groove context on next plan" checked={inspectGroove} disabled={Boolean(busy)} onChange={e=>setInspectGroove(e.target.checked)}/> Check source groove context on next plan <small>(extra analysis; never changes the arrangement)</small></label>
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)||!allowedChoices.includes(choice)} onClick={()=>void run("plan")}>{busy==="plan"?"Checking source clocks…":"Plan this blend"}</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {frequencyOffer&&choice==="bed-vocal"&&<div data-testid="native-selected-vocal-frequency-offer" role="status">
   <p>The isolated vocalist suggests a separate playback frequency. Audition it at original pitch and levels, with no automatic entry or loop correction.</p>
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void tryFrequencyPreview()}>Audition selected vocal rate</button>
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void tryFrequencyPreview(true)}>Audition drum-anchored vocal and quiet-tail repeat</button>
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void tryFrequencyPreview(true,true)}>Audition vocal release and echo outro</button>
   {frequencyPreview&&<div><p>{frequencyPreview.quiet? <>Drum-anchor and quiet-tail trial · {frequencyPreview.quiet.earlierMs.toFixed(0)} ms earlier entry; {frequencyPreview.quiet.cycleSeconds.toFixed(2)}s vocal cycle. Only verified quiet regions are shortened. Bass pocket, harmony and musical phase remain unverified.</>:<>Frequency-only preview · {frequencyPreview.ratio.toFixed(4)}× duration. Musical phase and harmony are unverified.</>} {frequencyPreview.outro? <> Ending extends the actual vocal by {frequencyPreview.outro.extensionMs.toFixed(0)}ms, then adds a {frequencyPreview.outro.echoSeconds.toFixed(1)}s echo. Check the word release by ear.</>:null} {frequencyPreview.keep?" If you like this exact audition, you can retain it with independent vocal passes, backing and echo.":" Preview only, not a Keep option."}</p>
    <audio ref={frequencyAudio} aria-label="Selected vocal frequency preview" controls src={frequencyPreview.url} preload="metadata" onPlay={e=>{activeAudio.current?.pause();comparisonAudio.current?.pause();e.currentTarget.closest('[data-testid=mashup-studio]')?.querySelectorAll<HTMLAudioElement>('audio').forEach(a=>{if(a!==e.currentTarget&&!a.paused)a.pause();});}}/>
    {frequencyPreview.keep&&<><button type="button" className="button" data-testid="native-selected-vocal-quiet-keep" disabled={!enabled||Boolean(busy)||frequencyPreview.keep.saved} onClick={()=>void keepFrequencyPreview()}>{busy==="save"?"Saving…":frequencyPreview.keep.saved?"Saved editable arrangement":"Keep this exact arrangement in Studio"}</button>
     {frequencyPreview.keep.saved&&<p role="status">Saved with original backing, vocal passes and optional independent echo. Open the arrangement list to refine levels.</p>}</>}
   </div>}
  </div>}
  {plan&&<div data-testid="native-source-plan">
   {choice==="bed-vocal"&&vocalEnding==="auto"&&result?.nativeProtectedVocalTimingBinding&&<div data-testid="native-protected-vocal-timing">
    <p>Local timing context can protect automatic partial vocal endings. It uses anonymous phrase time ranges, not lyric text, and does not confirm exact words or musical sync.</p>
    {result.nativeProtectedVocalTimingReceipt&&<p role="status">Initial arrangement protected using {result.nativeProtectedVocalTimingReceipt.origin==="acoustic-continuity-context"?"measured acoustic phrase continuity":result.nativeProtectedVocalTimingReceipt.origin==="user-subtitle-context"?"coarse local subtitle context":"locally estimated transcript context"}. Future edits are your choices.</p>}
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)||!localVocalSource} onClick={()=>{
      const identity=result.nativeProtectedVocalTimingBinding!,stem=localVocalStems.find(s=>s.id===identity.stemAssetId);
      if(!stem||!localVocalSource){setError("Open the exact selected vocal stem and prepare its local timing analysis first.");return;}
      const context=localProtectedVocalContext(localVocalSource,stem,identity,key=>window.localStorage.getItem(key));
      if(!context){setError("No current local timing evidence for this selected vocal stem. Open its analysis and prepare a timestamped transcript or measured acoustic phrases.");return;}
      void run("plan",undefined,true,undefined,undefined,undefined,undefined,context);
     }}>Use local vocal timing to protect the ending</button>
   </div>}
   {fitWarning&&<p role="alert" data-testid="native-musical-fit-warning"><b>{fitWarning.title}:</b> {fitWarning.message}</p>}
   <p><b>{name(plan.leadSourceId)}</b> clock at {plan.masterBpm.toFixed(2)} BPM · complete {format(plan.durationFrames/44100)} arrangement</p>
   <ul>{plan.roles.map(r=><li key={r.role}>{label(r.role)} from {name(r.sourceId)} · {r.native?"native timing":`${r.durationRatio.toFixed(3)}× duration, enters ${(r.entryFrame/44100).toFixed(3)}s`} · {r.pitchSemitones} semitones · {(20*Math.log10(plan.groupBalance?.volume[r.role]??1)).toFixed(1)} dB fader · {r.passes.length} pass{r.passes.length===1?"":"es"}</li>)}</ul>
   {plan.nativeDeepPhysicalRate&&<p role="status" data-testid="native-deep-physical-rate">Measured source pulse frequencies corrected the vocal duration from {plan.nativeDeepPhysicalRate.previousRatio.toFixed(3)}× to {plan.nativeDeepPhysicalRate.durationRatio.toFixed(3)}×. Entry phase and meter are unverified; the original backing stays unchanged.</p>}
   {plan.nativeManualVocalCue&&<p data-testid="native-manual-vocal-cue-result" role="status">Manual complete-vocal file start: {(plan.nativeManualVocalCue.entryMs/1000).toFixed(3)}s. This is your chosen cue, not verified musical timing.</p>}
   {plan.nativeBackingRepeatCue&&<p data-testid="native-backing-repeat-cue-result" role="status">Backing repeat starts from {(plan.nativeBackingRepeatCue.sourceStartMs/1000).toFixed(3)}s of the original, at the unchanged arrangement time {(plan.nativeBackingRepeatCue.repeatStartFrame/44100).toFixed(3)}s. All three native roles stay together. Audition rhythm and harmony.</p>}
   {recommendedRepeat&&<div data-testid="native-backing-repeat-suggestion" role="status">{recommendedRepeat.version==="backing-rhythm-body-audition-v1"?<p>The original repeat has {recommendedRepeat.activity.originalQuietRhythmVocalSeconds!.toFixed(1)}s of vocal activity with quiet Bass and Drums. A measured sustained rhythm entrance around {(recommendedRepeat.sourceStartMs/1000).toFixed(2)}s restores all three backing roles in {recommendedRepeat.activity.candidateFullRhythmBodyVocalSeconds!.toFixed(1)}s of those windows. This is activity evidence, not a verified pocket.</p>:<p>The original repeat has {recommendedRepeat.activity.originalBasslessVocalDrumSeconds.toFixed(1)}s of bass-sparse vocal/drum overlap. A measured bass and Instruments expansion around {(recommendedRepeat.sourceStartMs/1000).toFixed(2)}s could restore bass and drums in {recommendedRepeat.activity.candidateBassDrumVocalSeconds.toFixed(1)}s of those windows. This is activity evidence, not a verified pocket.</p>}<button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>changeBackingRepeatCue(recommendedRepeat.sourceStartMs,true)}>{recommendedRepeat.version==="backing-rhythm-body-audition-v1"?"Audition fuller rhythm repeat":"Audition backing expansion"}</button></div>}

   {recommendedBreakdown&&<div role="status" data-testid="native-breakdown-opening-suggestion"><p>The first sustained vocal crosses a sparse backing breakdown. Waiting for the complete backing at {(recommendedBreakdown.openingFrame/44100).toFixed(2)}s increases measured drum, bass and instrument support throughout all four quarters without cutting the singer. Rhythm phase and harmony still need listening.</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>changeVocalArrangement("breakdown",true)}>Audition after breakdown</button></div>}
   {plan.nativeVocalBreakdownOpening&&<div role="status" data-testid="native-breakdown-opening-result"><p>The intact vocal enters after the measured breakdown. The original backing and faders are unchanged.</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>changeVocalArrangement("auto",true)}>Compare automatic ending</button></div>}
   {result?.automaticVocalOutro&&<div role="status" data-testid="native-automatic-vocal-outro"><p>Automatic ending: the repeated vocal would end mid-delivery. {result.automaticVocalOutro.version==="automatic-vocal-complete-passes-v2"?`All ${result.automaticVocalOutro.completePasses} complete vocal performances remain; only the partial repeat is omitted. Consider the once-only option if the repetitions feel crowded.`:"The complete first vocal ends quietly."} Leaving {(result.automaticVocalOutro.outroFrames/44100).toFixed(1)}s of the original backing. Your pitch, timing and backing choices are retained.</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>changeVocalArrangement("repeat",true)}>Audition the repeated vocal instead</button></div>}
   {plan.nativeVocalPlayOnce&&<p data-testid="native-vocal-play-once">Complete vocal plays once. The original backing continues to its ending; no repeated vocal is added.</p>}
   {plan.nativeVocalGrooveOpening&&<p role="status" data-testid="native-vocal-groove-opening">Sustained vocal-stem activity begins near the measured backing expansion at {(plan.nativeVocalGrooveOpening.backingOpeningFrame/44100).toFixed(2)}s, with a +{((plan.nativeVocalGrooveOpening.entryFrame-plan.nativeVocalGrooveOpening.previousEntryFrame)/44100).toFixed(2)}s complete-source entry shift. Both backing lanes rose by at least 10 dB; the original backing and singer performance stay intact. Audition the whole-song pocket before keeping.</p>}
   {plan.nativeExtendedVocalEntry&&<p data-testid="native-extended-vocal-entry">Measured coarse vocal entry: {(plan.nativeExtendedVocalEntry.entryFrames/44.1).toFixed(0)} ms later. Source beats and voiced attacks agreed in measured and withheld sections, and the complete vocal and original backing clock remain intact. Fine phrase timing still needs auditioning.</p>}
   {plan.nativeMeterAlias&&<p data-testid="native-meter-alias-proof">Verified alternate native pulse: {plan.nativeMeterAlias.nominalLeadBpm.toFixed(1)} → {plan.nativeMeterAlias.leadBpm.toFixed(1)} BPM without changing the backing. Full incoming singer and drums stay together. The original backing restarts after {(plan.nativeMeterAlias.backingRestart.gapFrames/44.1).toFixed(0)} ms of additional quiet space; audition for musical feel.</p>}
   {plan.nativeSharedClockDrumRestart&&<p data-testid="native-shared-clock-drum-proof">Independently verified source pulse: {plan.nativeSharedClockDrumRestart.sourceBpm.toFixed(2)} BPM. Incoming drums and the complete backing restart have measured pocket support. Audition for musical feel.</p>}
   {plan.nativeDrumPhysicalClock&&<p data-testid="native-physical-drum-proof">Verified drum clock: {plan.nativeDrumPhysicalClock.leadBpm.toFixed(2)} BPM from the actual native drum and retained bass pulse. The full original backing restarts together after {(plan.nativeDrumPhysicalClock.backingRestart.gapFrames/44.1).toFixed(0)} ms of measured space. Audition for musical feel.</p>}
   {plan.nativeMelodicRestart&&<p data-testid="native-melodic-restart-proof">The complete original drum performance restarts on the {plan.nativeMelodicRestart.kind==="measured-triplet-grid-v1"?"measured triplet source clock":"measured lead pulse"}, after {(plan.nativeMelodicRestart.gapFrames/44.1).toFixed(0)} ms of verified space. The singer plays once and the original drum entrance is preserved.</p>}
   {plan.nativeMelodicGroupClock&&<p data-testid="native-melodic-group-proof">Verified Bass + Instruments as a coherent pair: actual prepared timing, pitch, level and repeat phase checked; original vocalist and drums stay on their own clock. Audition for musical feel.</p>}
   {plan.nativeVariableDrumProof&&<p data-testid="native-variable-drum-proof">Independently measured variable drum tempo and tested withheld groove sections, including repeat. The complete original stem remains editable.</p>}
   {plan.nativeDrumAttackProof&&<p data-testid="native-drum-attack-proof">Drum attack timing and strength independently checked with a saved preparation version. Groove still needs auditioning.</p>}
   {plan.nativeFusedVocal&&<p data-testid="native-fused-vocal-proof">The incoming vocal passed the single-pass tempo and pitch comparison. Its measured phrase edges improved while the source pitch and pauses remained verified. Audition for musical feel.</p>}
   {(plan.nativeMelodicGroupClock?.bassRenderMode==="bass-source-envelope-v1"||plan.nativeMelodicGroupClock?.bassRenderMode==="bass-source-envelope-v2")&&<p data-testid="native-melodic-bass-envelope-proof">Source Bass dynamics restored within bounded gain; the original level and paired attack checks passed. Audition for musical feel.</p>}
   {plan.nativeMelodicGroupClock?.bassTransientLevels&&<p data-testid="native-melodic-bass-transient-proof">Short Bass notes verified separately: original note pitch and energy preserved, with the actual paired attacks and quiet intervals checked.</p>}
   {plan.nativeRhythmSourceBudget?.status==="measured-loss"&&<div role="alert" data-testid="native-rhythm-source-budget-warning"><p><b>Low-end source loss:</b> {name(plan.nativeRhythmSourceBudget.sourceId)} loses {plan.nativeRhythmSourceBudget.halves?.map(h=>Math.abs(h.combinedDeltaDb).toFixed(1)).join(" / ")} dB in the separated original's two halves, before tempo or pitch fitting.</p><small>Try a complete Deep separation or a different source. Simply raising Bass may also raise bleed; the current stem choices and levels remain unchanged.</small></div>}
   {plan.nativeRhythmSourceBudget?.deepInstrumentSupport?.length? <div role="status" data-testid="native-deep-instrument-low-support"><p><b>Keep the full backing:</b> The Guitar/Piano lanes contribute measurable low end together in {plan.nativeRhythmSourceBudget.deepInstrumentSupport.map(h=>h.half===0?"the first half":"the second half").join(" and ")}. Leaving those two lanes out would reduce the backing low end by {plan.nativeRhythmSourceBudget.deepInstrumentSupport.map(h=>h.contributionDb.toFixed(1)).join(" / ")} dB.</p><small>All five backing lanes are retained on their original clock. This is source energy evidence, not a Bass note or pitch judgment.</small></div>:null}
   {plan.nativeFusedBass&&<p data-testid="native-fused-bass-proof">Automatic bass preparation verified pitch, matched drum and bass attacks throughout the complete source, and checked quiet intervals before fitting. Audition for musical feel.</p>}
   {result.recommendedDrumLeadIn&&<div role="status" data-testid="native-drum-lead-in-recommendation"><p><b>Try a native drum lead-in:</b> The incoming Drums remain quiet until {format(result.recommendedDrumLeadIn.lanes[0]!.cutoffMs/1000)} while the original groove is active. Your drum selection is unchanged.</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void run("plan",undefined,true,undefined,undefined,undefined,true)}>Audition measured drum lead-in</button></div>}
   {plan.nativeDrumLeadIn&&<div role="status" data-testid="native-drum-lead-in-result"><p>The original Drums fade out before the incoming drummer enters at {format(plan.nativeDrumLeadIn.lanes[0]!.cutoffMs/1000)}. Both are separately editable; the full incoming performance and later timing stay unchanged.</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void run("plan",undefined,true,undefined,undefined,undefined,false)}>Audition incoming drums alone</button></div>}
   {plan.nativeDrumEntry&&<p data-testid="native-drum-entry">Measured drum pocket correction: {(plan.nativeDrumEntry.entryAdjustmentFrames/44.1).toFixed(0)} ms entry adjustment. Independently checked rendered drum timing against the native pulse and bass in every quarter; audition for musical feel.</p>}
   {!plan.nativeDrumEntry&&plan.roles.some(r=>r.role==="drums"&&!r.native)&&<p role="status" data-testid="native-drum-entry-unverified">No independently verified drum-pocket correction was selected. Audition the fitted drums against the retained groove before saving.</p>}
   {plan.nativeBackingRestart&&<p data-testid="native-backing-restart">Measured backing restart: {(plan.nativeBackingRestart.gapFrames/44.1).toFixed(0)} ms of additional quiet space before all five backing stems restart together. The full first pass and incoming vocal are preserved.</p>}
   {plan.bassRestartTiming&&<p data-testid="native-bass-restart-timing">Measured bass restart: {(plan.bassRestartTiming.gapFrames/44.1).toFixed(0)} ms of quiet space before the second pass. Actual prepared edges, source beats, attacks and note starts were checked. The complete first bass performance, pitch, tempo and retained stems stay intact.</p>}
   {plan.vocalRestartTiming&&<p data-testid="native-vocal-restart-timing">Measured vocal restart: {(plan.vocalRestartTiming.gapFrames/44.1).toFixed(0)} ms extra quiet space between passes to retain the original pulse phase. The first complete vocal and backing stay intact.</p>}
   {plan.groupBalance&&<p>{plan.groupBalance.reason}</p>}{plan.deepVocalBalance&&<p>{plan.deepVocalBalance.reason}{plan.deepVocalBalance.status==="applied"?" The saved Studio vocal automation is editable.":""}</p>}
   {harmonyNotice&&<div data-testid="native-harmony-notice" role={harmonyNotice.warning?"alert":"status"}><p><b>{harmonyNotice.title}</b>: {harmonyNotice.message}</p>{harmonyNotice.reason&&<p><small>{harmonyNotice.reason}</small></p>}</div>}
   {instrumentAlternative&&<div role="status" data-testid="native-instrument-alternative"><p><b>Try drums only</b>: {instrumentAlternative.kind==="retain-original-instruments"?"The original Instruments match the retained bass more strongly in both halves, without a material measured loss of vocal compatibility.":"The original Instruments offer stronger bass support, but vocal compatibility is mixed. Compare rather than assume either is better."} Your current selection has not changed.</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void run("plan","vocal-drums",true)}>Audition drums only</button></div>}
   {coverage?.status==="sparse"&&<p role="status" data-testid="native-vocal-sparse-role">Sparse vocal-stem signal: {Math.round(coverage.fraction*100)}% of active original windows contain measured vocal-role energy. This could be a deliberately short vocal or separation residue, not proof that the song has no vocals. Audition the chosen bank.</p>}
   {vocalTimingNotice&&<div role="status" data-testid="native-vocal-timing-notice"><p><b>{vocalTimingNotice.title}</b>: {vocalTimingNotice.message}</p></div>}
   {nativeWholePocketNotices(result?.warnings).map(w=><p role="status" data-testid="native-whole-vocal-pocket-notice" key={w}>{w}</p>)}
   {plan.nativeDrumQuietTail&&<p role="status" data-testid="native-drum-quiet-tail">Preserved the lead's verified quiet ending by skipping only a {(plan.nativeDrumQuietTail.gapFrames/44.1).toFixed(0)} ms new drum repeat. The complete fitted drum performance and original lead length stay intact.</p>}
   {plan.nativeVocalEnding&&<p role="status" data-testid="native-vocal-quiet-ending">Vocal repeat ends at a verified quiet boundary {(plan.nativeVocalEnding.gapFrames/44.1).toFixed(0)} ms before the backing ends. The complete first performance and backing remain intact.</p>}
   {plan.nativeVocalBackingTiming&&<p role="status" data-testid="native-vocal-loop-timing-proof">Vocal entry and backing loop fitted together: {Math.abs((plan.nativeVocalBackingTiming.entryFrame-plan.nativeVocalBackingTiming.oldEntryFrame)/44.1).toFixed(0)} ms entry correction, {(plan.nativeVocalBackingTiming.gapFrames/44.1).toFixed(0)} ms quiet restart. Measured prepared vocal attack phase after the loop improved from {plan.nativeVocalBackingTiming.preparedAttacks.passes[1]!.beforeMeanMs.toFixed(0)} to {plan.nativeVocalBackingTiming.preparedAttacks.passes[1]!.afterMeanMs.toFixed(0)} ms. Audition for musical feel.</p>}
   {result?.warnings?.filter(w=>typeof w==="string"&&w.startsWith("Drum texture contrast:")).map(w=><div role="status" data-testid="native-drum-role-contrast" key={w}><p>{w}</p>{choice==="vocal-drums"&&allowedChoices.includes("vocal-drums-bass")&&<button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void run("plan","vocal-drums-bass",true)}>Audition linked drums + bass</button>}</div>)}
   {result?.warnings?.filter(w=>typeof w==="string"&&w.startsWith("Drum activity contrast:")).map(w=><div role="status" data-testid="native-mapped-drum-activity" key={w}><p>{w}</p>{choice==="vocal-drums"&&allowedChoices.includes("vocal-drums-bass")&&!result?.warnings?.some(x=>typeof x==="string"&&x.startsWith("Drum texture contrast:"))&&<button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void run("plan","vocal-drums-bass",true)}>Audition linked drums + bass</button>}</div>)}
   {result?.warnings?.filter(w=>typeof w==="string"&&w.startsWith("Source groove context:")).map(w=><p role="status" data-testid="native-source-groove-context" key={w}>{w}</p>)}
   {result?.warnings?.filter(w=>typeof w==="string"&&w.startsWith("Vocal ending:")).map(w=><p role="status" data-testid="native-vocal-ending-risk" key={w}>{w}</p>)}
   {preview&&restReview&&<div data-testid="native-vocal-rest-review" role="status">
    <p>{restReview.message}</p><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={cueRest}>Cue vocal rest</button>
   </div>}
   {lateTail&&<div data-testid="native-low-vocal-tail" role="status">
    <p>The full singer extends the backing by {Math.round(lateTail.extensionFrames/44100)} seconds after its original ending at {format(lateTail.repeatFrame/44100)}. Only {(lateTail.lastQuarterFraction*100).toFixed(1)}% of active original windows in the final vocal-source quarter contain measured vocal-role energy. This may be quiet material, an instrumental outro, or separation residue; it is not confirmed silence.</p>
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)||!preview} onClick={cueLateTail}>Cue repeated ending</button>
   </div>}
   {recommendedOutro&&<div data-testid="native-vocal-outro-recommendation" role="status">
    <p><b>Suggested ending:</b> The extra vocal repeat cuts through active stem audio. Try the complete singer followed by {format(recommendedOutro.outroFrames/44100)} of the original backing. Compare before keeping.</p>
    <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>changeVocalArrangement("once",true)}>Audition suggested outro</button>
   </div>}
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void run("render")}>{busy==="render"?"Rendering full blend…":"Audition full blend"}</button>
   {preview&&<div><audio ref={activeAudio} controls preload="metadata" src={preview} data-testid="audio-native-source" onPlaying={e=>{const src=e.currentTarget.currentSrc;setDrumFeedback(p=>p&&p.url===src&&src===urlRef.current&&p.planFingerprint===result?.nativePlanFingerprint?{...p,started:true}:p);}} onPlay={e=>e.currentTarget.closest('[data-testid=mashup-studio]')?.querySelectorAll<HTMLAudioElement>('audio').forEach(a=>{if(a!==e.currentTarget&&!a.paused)a.pause();})}/><a download="waveyard-source-clock.wav" href={preview}>Download preview WAV</a></div>}
   {choice==="vocal-drums"&&vocalsId&&bedId&&result&&banks?.nativeBankFingerprint&&result.nativeBankFingerprint===banks.nativeBankFingerprint&&banks.vocal.jobId&&banks.bed.jobId&&
    <NativeDrumAuditionFeedback key={[projectId,banks.nativeBankFingerprint,result.nativePlanFingerprint,preview].join(":")} projectId={projectId}
     selection={{nativeSourceId:vocalsId,donorSourceId:bedId,nativeJobId:banks.vocal.jobId,donorJobId:banks.bed.jobId,bankFingerprint:banks.nativeBankFingerprint,planFingerprint:result.nativePlanFingerprint}}
     receipt={drumFeedback&&drumFeedback.url===preview&&drumFeedback.planFingerprint===result.nativePlanFingerprint?drumFeedback.receipt:null}
     started={Boolean(drumFeedback&&drumFeedback.url===preview&&drumFeedback.planFingerprint===result.nativePlanFingerprint&&drumFeedback.started)} disabled={!enabled||Boolean(busy)} revision={feedbackRevision} onChanged={()=>onFeedbackChanged?.()}/>}
   <button type="button" className="button" disabled={!enabled||Boolean(busy)||!preview||saved} onClick={()=>void run("save")}>{busy==="save"?"Saving…":saved?"Saved editable remix":"Keep in Studio"}</button>
   {saved&&<p role="status">The audition was saved as a new editable remix. Open the arrangement list to refine it.</p>}
   <p><small>Preview/save use the same source clocks, pitches and faders. The saved mixer remains editable; timing and added fades may require a new fit. This is not a listening-quality verdict.</small></p>
  </div>}
  {comparison&&comparison.scope===currentComparisonScope()&&<div data-testid="native-vocal-arrangement-comparison" style={{paddingTop:8}}>
   <p><b>Previous arrangement: {NATIVE_VOCAL_ARRANGEMENTS[comparison.choice]} {comparison.manualCue!==null?`· manual vocal ${(comparison.manualCue/1000).toFixed(3)}s`:"· auto vocal cue"}{comparison.repeatCue!==null?` · backing repeat ${(comparison.repeatCue/1000).toFixed(3)}s`:""}</b></p>
   <audio ref={comparisonAudio} controls preload="metadata" src={comparison.url} data-testid="audio-native-vocal-reference"
    onPlay={e=>e.currentTarget.closest('[data-testid=mashup-studio]')?.querySelectorAll<HTMLAudioElement>('audio').forEach(a=>{if(a!==e.currentTarget&&!a.paused)a.pause();})}/>
   {preview&&<div><button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void listenAtSamePoint("reference")}>Hear previous at same position</button>
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={()=>void listenAtSamePoint("active")}>Hear current at same position</button></div>}
   <button type="button" className="button secondary" disabled={!enabled||Boolean(busy)} onClick={chooseReference}>Use previous arrangement</button>
   <button type="button" className="button secondary" onClick={clearComparison}>Remove comparison</button>
   {comparisonError&&<p role="status">{comparisonError}</p>}
   <small>Both use the same selected sources and mix setting. Only the active verified arrangement can be kept in Studio.</small>
  </div>}
  </details>
 </section>;
}
