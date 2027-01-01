import {bindProtectedVocalTiming,parseProtectedVocalIdentity,type ProtectedVocalIdentity,type ProtectedVocalTiming} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing";
import {makeInitialProtectedVocalTimingReceipt,protectedVocalPlanGeometry,protectedVocalInitialQuietProof,type InitialProtectedVocalTimingReceipt} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-plan";
import {validNativeHighBankFidelity} from "@workspace/arena/lib/waveyard/studio/native-high-bank-fidelity-geometry";
import {validNativeDrumLeadIn,type NativeRhythmIntroSupport} from "@workspace/arena/lib/waveyard/studio/native-rhythm-intro-geometry";
import {validateNativeSelectedInstrumentClockPlan} from "@workspace/arena/lib/waveyard/studio/native-selected-instrument-clock-geometry";
import {validateNativeMelodicPairRepeat} from "@workspace/arena/lib/waveyard/studio/native-melodic-pair-repeat-geometry";
import {validateNativeStructuredRhythm} from "@workspace/arena/lib/waveyard/studio/native-structured-rhythm-geometry";
import {validateNativeRepeatedDrumPocket} from "@workspace/arena/lib/waveyard/studio/native-repeated-drum-pocket-geometry";
import type {NativePercussionRepairReport} from "@workspace/arena/lib/waveyard/studio/native-percussion-bank-repair";
import {FUSED_INSTRUMENT_SPECTRAL_MODE,validateNativeInstrumentSpectralPlan} from "@workspace/arena/lib/waveyard/studio/native-instrument-spectral-geometry";
import {validateNativeTripletDrumClock} from "@workspace/arena/lib/waveyard/studio/native-triplet-drum-geometry";
import {validateSelectedVocalOutro} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-outro-geometry";
import type {SelectedVocalOutroWitness} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-outro";
import {validateSelectedVocalQuietArrangement} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-quiet-arrangement-geometry";
import type {QuietArrangementWitness} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-quiet-arrangement";
import {validateSelectedVocalFrequencyPlan} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-rate-geometry";
import type {NativeInstrumentAlternative} from "@workspace/arena/lib/waveyard/studio/native-instrument-alternative";
import {validNativeVocalRestReview,type NativeVocalRestReview} from "@workspace/arena/lib/waveyard/studio/native-vocal-rest-review";
import {boundNativeVocalRoleCoverage,type NativeVocalRoleCoverage} from "@workspace/arena/lib/waveyard/studio/native-vocal-role-coverage";
import {breakdownOpeningCandidateFromProof,verifyNativeVocalBreakdownOpening,type NativeVocalBreakdownOpeningProof} from "@workspace/arena/lib/waveyard/studio/native-vocal-breakdown-opening-geometry";
import {automaticVocalOutroProofMatches,type AutomaticVocalOutroProof} from "@workspace/arena/lib/waveyard/studio/native-automatic-vocal-outro-geometry";
import {chooseNativeBackingRepeatCue,manualBackingRepeatCueFrames,validateNativeBackingRepeatCue} from "@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue-geometry";
import type {NativeBackingRepeatActivity,NativeBackingRepeatCueRecommendation} from "@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue";
import {manualVocalCueFrames,validateNativeManualVocalCue} from "@workspace/arena/lib/waveyard/studio/native-manual-vocal-cue";
import {verifyNativeDeepPhysicalRatePlan} from "@workspace/arena/lib/waveyard/studio/native-deep-physical-rate-geometry";
import {compareNativeRhythmBanks,validNativeRawBankReconstruction,type NativeRhythmBankComparison,type NativeRawBankReconstruction} from "@workspace/arena/lib/waveyard/studio/native-rhythm-bank-comparison";
import {validateVocalGrooveOpening} from "@workspace/arena/lib/waveyard/studio/native-vocal-groove-opening-geometry";
import {validateNativeLocalVocalPlan} from "@workspace/arena/lib/waveyard/studio/native-local-vocal-geometry";
import {VOCAL_INTENSITY_CLOCK_MODE,validateNativeVocalIntensityPlan} from "@workspace/arena/lib/waveyard/studio/native-vocal-intensity-geometry";
import {PROTECTED_SPECTRAL_CLOCK_MODE,validateNativeProtectedSpectralPlan} from "@workspace/arena/lib/waveyard/studio/protected-spectral-clock-geometry";
import type {NativeVocalBankDisagreement} from "@workspace/arena/lib/waveyard/studio/native-vocal-bank-disagreement";
import {validateNativeExtendedVocalEntry} from "@workspace/arena/lib/waveyard/studio/native-extended-vocal-entry-geometry";
import {validateFusedVocalPlan} from "@workspace/arena/lib/waveyard/studio/fused-vocal-geometry";
import {validateNativeDrumAttackPlan,isDrumAttackRenderMode} from "@workspace/arena/lib/waveyard/studio/native-drum-attack-proof";
import {validateNativeTonalOutroFade} from "@workspace/arena/lib/waveyard/studio/native-tonal-outro-geometry";
import {validateNativeVariableDrumPlan} from "@workspace/arena/lib/waveyard/studio/variable-drum-geometry";
import type {NativeRoleClockPlan} from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";
import {validateNativeDrumQuietTailGeometry} from "@workspace/arena/lib/waveyard/studio/native-drum-quiet-tail-geometry";
import {validateNativeVocalEndingGeometry,validateNativeVocalPlayOnce,nativeVocalOutroGeometry,type NativeVocalOutroRecommendation} from "@workspace/arena/lib/waveyard/studio/native-vocal-ending-geometry";
import {validateNativeVocalLoopTiming} from "@workspace/arena/lib/waveyard/studio/native-vocal-loop-timing-geometry";
/** Explicit presets corresponding to the experimental scoped native API.
 * Keep the existing MashupStudio plan/compare payload and state independent. */
const ROLE_NAMES=["drums","bass","other"] as const;
export type NativeRoleChoice = "vocal-drums"|"vocal-bass"|"vocal-other"|"vocal-drums-bass"|"vocal-drums-other"|"vocal-bass-other"|"bed-vocal"|"bed-vocal-drums"|"bed-vocal-deep";
export type NativeAuditionBank={sourceId:string;kind:"four"|"deep"|"unsupported";roles:readonly string[];fingerprint:string|null;jobId?:string};
export type NativeAuditionBankOption=NativeAuditionBank&{jobId:string;model:string|null;sourceChecksumSha256?:string};
export type NativeBankSelection={nativeVocalBankJobId?:string;nativeBedBankJobId?:string};
export type NativeAuditionBanks={vocal:NativeAuditionBank;bed:NativeAuditionBank;nativeBankFingerprint:string|null;vocalOptions?:readonly NativeAuditionBankOption[];bedOptions?:readonly NativeAuditionBankOption[]};
const jobId=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
function optionsMatch(options:readonly NativeAuditionBankOption[]|undefined,sourceId:string){
 return options===undefined||(Array.isArray(options)&&new Set(options.map(o=>o.jobId)).size===options.length&&options.every(o=>jobId(o.jobId)&&bankMatches(o,sourceId)&&o.kind!=="unsupported"&&(o.model===null||typeof o.model==="string")));
}
export function nativeBankOptionLabel(option:NativeAuditionBankOption){
 return option.model==="corroborated-percussion-v1"?"Corroborated percussion - four stems":option.model==="deep_4s"?"Deep 4 - complete Instruments":option.model==="deep_6s"?"Deep 6 - individual Guitar and Piano":option.model==="stems_4"?"Standard - four stems":option.model??(option.kind==="deep"?"Six stems":"Four stems");
}
const fourRoles=["bass","drums","other","vocals"],deepRoles=["bass","drums","guitar","other","piano","vocals"];
const hash=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function bankMatches(bank:NativeAuditionBank|undefined,id:string){
 if(!bank||bank.sourceId!==id||!Array.isArray(bank.roles))return false;
 if(bank.kind==="unsupported")return bank.fingerprint===null;
 const expected=bank.kind==="four"?fourRoles:bank.kind==="deep"?deepRoles:null;
 return Boolean(expected&&hash(bank.fingerprint)&&bank.roles.length===expected.length&&[...bank.roles].sort().every((r,i)=>r===expected[i]));
}
export function verifyNativeAuditionBanks(value:NativeAuditionBanks,vocalId:string,bedId:string,selection:NativeBankSelection={}){
 if(!value||!bankMatches(value.vocal,vocalId)||!bankMatches(value.bed,bedId)||
  !optionsMatch(value.vocalOptions,vocalId)||!optionsMatch(value.bedOptions,bedId)||
  (selection.nativeVocalBankJobId!==undefined&&value.vocal.jobId!==selection.nativeVocalBankJobId)||
  (selection.nativeBedBankJobId!==undefined&&value.bed.jobId!==selection.nativeBedBankJobId)||
  (value.vocal.kind==="unsupported"||value.bed.kind==="unsupported"?value.nativeBankFingerprint!==null:!hash(value.nativeBankFingerprint)))throw Error("The selected stem bank identities could not be verified.");
 return value;
}
export async function getNativeAuditionBanks(url:string,vocalId:string,bedId:string,request:typeof fetch,signal:AbortSignal,selection:NativeBankSelection={}){
 const response=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"native-banks",vocalsSourceId:vocalId,instrumentalSourceId:bedId,...selection})});
 await requireAuditionReply(response,"Could not identify the current separation banks.");
 return verifyNativeAuditionBanks(await response.json(),vocalId,bedId,selection);
}
export type NativeBalanceChoice = "vocal-space"|"source-level"|"unity"|"deep-vocal";
export type NativeBassPreparationChoice="auto"|"legacy";
export const NATIVE_CHOICES:readonly {id:NativeRoleChoice;label:string;lead:"vocal"|"bed";fromBed:readonly typeof ROLE_NAMES[number][]}[]=[
 {id:"bed-vocal-deep",label:"Deep backing leads — incoming vocal only (six lanes)",lead:"bed",fromBed:["drums","bass","other"]},
 {id:"bed-vocal",label:"Backing leads • incoming vocal only",lead:"bed",fromBed:["drums","bass","other"]},
 {id:"bed-vocal-drums",label:"Backing leads • incoming vocal + drums",lead:"bed",fromBed:["bass","other"]},
 {id:"vocal-drums",label:"Vocal track leads • replace drums",lead:"vocal",fromBed:["drums"]},
 {id:"vocal-bass",label:"Vocal track leads • replace bass",lead:"vocal",fromBed:["bass"]},
 {id:"vocal-other",label:"Vocal track leads • replace instruments",lead:"vocal",fromBed:["other"]},
 {id:"vocal-drums-bass",label:"Vocal track leads • replace drums + bass",lead:"vocal",fromBed:["drums","bass"]},
 {id:"vocal-bass-other",label:"Vocal track leads: replace bass + instruments together",lead:"vocal",fromBed:["bass","other"]},
 {id:"vocal-drums-other",label:"Vocal track leads • replace drums + instruments",lead:"vocal",fromBed:["drums","other"]},
];
/** Mirror only the backend's currently supported physical bank/preset shapes.
 * This checks routing eligibility, not musical compatibility or audio quality.
 * Never offer a preset which would discard a selected Deep guitar/piano lane. */
export function nativeChoicesForBanks(banks:NativeAuditionBanks|null|undefined):readonly NativeRoleChoice[]{
 if(!banks||!hash(banks.nativeBankFingerprint)||!bankMatches(banks.vocal,banks.vocal.sourceId)||!bankMatches(banks.bed,banks.bed.sourceId))return [];
 if(banks.bed.kind==="deep"){
  return banks.vocal.kind==="four"?["bed-vocal-deep","vocal-bass"]:banks.vocal.kind==="deep"?["bed-vocal-deep"]:[];
 }
 return banks.vocal.kind==="four"&&banks.bed.kind==="four"?NATIVE_CHOICES.filter(p=>p.id!=="bed-vocal-deep").map(p=>p.id):[];
}
/** Resolve the normal Studio's current role choices exactly. Never
 * substitute or drop a layered/unsupported role just to get a candidate. */
export function nativeChoiceFromStemDecisions(decisions:Readonly<Record<string,"retain"|"replace"|"layer">>,banks?:NativeAuditionBanks,preferredLead?:"vocal"|"bed"):NativeRoleChoice|null{
 if(banks){
  const allowed=nativeChoicesForBanks(banks);
  if(!allowed.length)return null;
  if(banks.bed.kind==="deep"){
   if(allowed.includes("vocal-bass")&&preferredLead!=="bed"&&decisions.drums==="replace"&&decisions.bass==="retain"&&decisions.other==="replace"&&Object.keys(decisions).every(role=>ROLE_NAMES.includes(role as typeof ROLE_NAMES[number])))return "vocal-bass";
   return allowed.includes("bed-vocal-deep")&&preferredLead!=="vocal"&&Object.entries(decisions).every(([role,decision])=>deepRoles.includes(role)&&role!=="vocals"&&decision==="retain")?"bed-vocal-deep":null;
  }
 }
 if(Object.entries(decisions).some(([role,decision])=>
  !ROLE_NAMES.includes(role as typeof ROLE_NAMES[number])?decision!=="retain":decision!=="retain"&&decision!=="replace"))return null;
 const bed=ROLE_NAMES.filter(role=>(decisions[role]??"retain")==="retain");
 const possibilities=NATIVE_CHOICES.filter(p=>p.id!=="bed-vocal-deep"&&p.fromBed.length===bed.length&&bed.every(role=>p.fromBed.includes(role)));
 // The same four picks can have either lead clock. Preserve the historic
 // default unless the caller explicitly selects the lead; don't infer it.
 return (preferredLead?possibilities.find(p=>p.lead===preferredLead):possibilities[0])?.id??null;
}
export function nativeSourceAuditionPayload(vocalsSourceId:string, instrumentalSourceId:string, choice:NativeRoleChoice, balance:NativeBalanceChoice, nativeBankFingerprint?:string,bassPreparation:NativeBassPreparationChoice="auto",selection:NativeBankSelection={},vocalPlayOnce=false,grooveOpening=false,manualVocalEntryMs:number|null=null,backingRepeatStartMs:number|null=null,autoVocalEnding=false,breakdownOpening=false,selectedVocalFrequencyAudition=false,selectedVocalQuietArrangementAudition=false,selectedVocalOutroAudition=false,drumLeadIn=false,protectedTiming?:ProtectedVocalTiming){
 if(!vocalsSourceId||!instrumentalSourceId||vocalsSourceId===instrumentalSourceId)throw Error("Choose two different sources.");
 if(protectedTiming!==undefined&&(choice!=="bed-vocal"||!autoVocalEnding||breakdownOpening||manualVocalEntryMs!==null||backingRepeatStartMs!==null||selectedVocalFrequencyAudition||selectedVocalQuietArrangementAudition||selectedVocalOutroAudition||drumLeadIn||protectedTiming.sourceId!==vocalsSourceId||!bindProtectedVocalTiming(protectedTiming,protectedTiming)))throw Error("Local timing protection requires the current automatic vocal ending.");
 if((selection.nativeVocalBankJobId||selection.nativeBedBankJobId)&&!hash(nativeBankFingerprint))throw Error("Verify the selected separation banks before planning.");
 const preset=NATIVE_CHOICES.find(p=>p.id===choice);
 if(!preset)throw Error("Choose a supported role preset.");
 if(drumLeadIn&&(choice!=="vocal-drums"||!hash(nativeBankFingerprint)))throw Error("A native drum lead-in needs a verified drum-only source arrangement.");
 if(selectedVocalOutroAudition&&(!selectedVocalQuietArrangementAudition||!selectedVocalFrequencyAudition))throw Error("Vocal outro requires the explicit quiet arrangement audition.");
 if(selectedVocalQuietArrangementAudition&&!selectedVocalFrequencyAudition)throw Error("Quiet arrangement requires the explicit frequency audition.");
 if(selectedVocalFrequencyAudition&&(choice!=="bed-vocal"||balance!=="unity"||!hash(nativeBankFingerprint)||vocalPlayOnce||grooveOpening||manualVocalEntryMs!==null||backingRepeatStartMs!==null||autoVocalEnding||breakdownOpening))throw Error("A selected-vocal frequency audition requires verified Standard source banks with original levels and no other timing edits.");
 if(breakdownOpening&&!autoVocalEnding)throw Error("A verified breakdown opening requires the automatic complete-vocal arrangement.");
 if(autoVocalEnding&&(choice!=="bed-vocal"||vocalPlayOnce||grooveOpening||manualVocalEntryMs!==null||backingRepeatStartMs!==null||!hash(nativeBankFingerprint)))throw Error("Automatic vocal ending requires a verified complete Standard backing and no explicit cue or ending.");
 if(manualVocalEntryMs!==null&&(choice!=="bed-vocal"||grooveOpening||!hash(nativeBankFingerprint)||manualVocalCueFrames(manualVocalEntryMs)===null))throw Error("Manual vocal cue requires a verified Standard original backing and a cue between 0 and 15000 ms.");
 if(backingRepeatStartMs!==null&&(choice!=="bed-vocal"||vocalPlayOnce||grooveOpening||manualVocalEntryMs!==null||!hash(nativeBankFingerprint)||manualBackingRepeatCueFrames(backingRepeatStartMs)===null))throw Error("Backing repeat source cue needs the complete Standard backing and separate vocal timing.");
 return {
  vocalsSourceId,instrumentalSourceId,nativeLeadSourceId:preset.lead==="vocal"?vocalsSourceId:instrumentalSourceId,
  alignmentStrategy:"full-length" as const,
  ...(nativeBankFingerprint?{nativeBankFingerprint}:{}),
  ...selection,
  ...(protectedTiming?{nativeProtectedVocalTiming:protectedTiming}:{}),
  ...(selectedVocalFrequencyAudition?{nativeSelectedVocalFrequencyAudition:true as const}:{}),
  ...(selectedVocalQuietArrangementAudition?{nativeSelectedVocalQuietArrangementAudition:true as const}:{}),
  ...(selectedVocalOutroAudition?{nativeSelectedVocalOutroAudition:true as const}:{}),
  ...(drumLeadIn?{nativeDrumLeadIn:true as const}:{}),
  ...(autoVocalEnding?{nativeAutoVocalEnding:true as const}:{}),
  ...(breakdownOpening?{nativeVocalBreakdownOpening:true as const}:{}),
  ...(manualVocalEntryMs!==null?{nativeManualVocalEntryMs:manualVocalEntryMs}:{}),
  ...(backingRepeatStartMs!==null?{nativeBackingRepeatStartMs:backingRepeatStartMs}:{}),
  ...(choice==="vocal-drums-bass"&&bassPreparation==="legacy"?{nativeBassRenderMode:"legacy" as const}:{}),
  stemDecisions:Object.fromEntries([...ROLE_NAMES.map(r=>[r,preset.fromBed.includes(r)?"retain":"replace"]),...(choice==="bed-vocal-deep"?[["guitar","retain"],["piano","retain"]]:[])]),
  ...((choice==="bed-vocal"||choice==="bed-vocal-deep"&&balance!=="deep-vocal"&&!grooveOpening)&&vocalPlayOnce?{nativeVocalPlayOnce:true as const,...(choice==="bed-vocal"&&grooveOpening?{nativeVocalGrooveOpening:true as const}:{})}:{}),
  ...(choice==="bed-vocal-deep"?{nativeDeepBacking:true,...(balance==="deep-vocal"?{nativeDeepVocalBalance:true}:{})}:{}),
  nativeGroupBalance:choice==="bed-vocal-deep"?false:balance==="vocal-space"?"vocal-space":balance==="source-level",
 };
}

export type NativeVocalArrangementChoice="auto"|"repeat"|"once"|"opening"|"breakdown";
export const NATIVE_VOCAL_ARRANGEMENTS:Readonly<Record<NativeVocalArrangementChoice,string>>={
 auto:"Automatic arrangement",repeat:"Repeated vocal",once:"Complete vocal, instrumental outro",opening:"Vocal at measured backing opening",breakdown:"Vocal after measured breakdown",
};
/** A listening reference is only reusable across the explicit vocal arrangement
 * choices on the same verified backing, source banks, levels and role routing.
 * No generic cache: changing a bank or mix invalidates the old audio. */
export function nativeVocalComparisonScope(payload:ReturnType<typeof nativeSourceAuditionPayload>):string|null{
 if(payload.nativeProtectedVocalTiming)return null;
 if(payload.nativeSelectedVocalFrequencyAudition)return null;
 if(!hash(payload.nativeBankFingerprint)||payload.nativeLeadSourceId!==payload.instrumentalSourceId||
  payload.nativeBassRenderMode||payload.nativeDeepVocalBalance||Object.keys(payload.stemDecisions).length!==(payload.nativeDeepBacking?5:3)||
  [...ROLE_NAMES,...(payload.nativeDeepBacking?["guitar","piano"]:[])].some(role=>payload.stemDecisions[role]!=="retain"))return null;
 return JSON.stringify([payload.vocalsSourceId,payload.instrumentalSourceId,payload.nativeBankFingerprint,
  payload.nativeVocalBankJobId??null,payload.nativeBedBankJobId??null,payload.nativeGroupBalance,Boolean(payload.nativeDeepBacking)]);
}
export function nativeVocalComparisonPosition(time:number,duration:number):number|null{
 // Refuse to jump to a different passage if the reference is shorter.
 return Number.isFinite(time)&&time>=0&&Number.isFinite(duration)&&duration>0&&time<duration?time:null;
}

/** A plan fingerprint protects render/save identity, but it does not
 * by itself prove the server selected the intended source for each role. */
export function nativeAuditionPlanMatchesChoices(plan:{leadSourceId:string;roles:readonly {role:string;sourceId:string}[]},payload:ReturnType<typeof nativeSourceAuditionPayload>):boolean{
 const roles=payload.nativeDeepBacking?["vocals",...ROLE_NAMES,"guitar","piano"]:["vocals",...ROLE_NAMES];
 if(plan.leadSourceId!==payload.nativeLeadSourceId||plan.roles.length!==roles.length||
  new Set(plan.roles.map(r=>r.role)).size!==roles.length)return false;
 return roles.every(role=>{
  const expected=role==="vocals"||payload.stemDecisions[role]==="replace"?payload.vocalsSourceId:payload.instrumentalSourceId;
  return plan.roles.some(r=>r.role===role&&r.sourceId===expected);
 });
}

export type NativeHarmonyEvidence={kind?:string;renderChecks?:{bass:{verified:boolean};other:{verified:boolean}};status:string;reason?:string;pitchSemitones?:number;scores?:readonly {pitchSemitones:number;contradictionShare?:number;judgedMs?:number;bass?:{first:number;second:number;firstMs:number;secondMs:number;mean:number};vocal?:{first:number;second:number}}[]};
export type NativeAuditionPlanReply={nativeRolePlan:NativeRoleClockPlan;nativeProtectedVocalTimingBinding?:ProtectedVocalIdentity;nativeProtectedVocalTimingReceipt?:InitialProtectedVocalTimingReceipt;nativeSelectedVocalQuietArrangement?:QuietArrangementWitness;nativeSelectedVocalOutro?:SelectedVocalOutroWitness;nativePlanFingerprint:string;nativeBankFingerprint?:string|null;warnings?:string[];vocalRoleCoverage?:NativeVocalRoleCoverage;harmony?:NativeHarmonyEvidence;recommendedInstrumentAlternative?:NativeInstrumentAlternative&{nativePlanFingerprint:string};automaticVocalOutro?:AutomaticVocalOutroProof;recommendedBreakdownOpening?:NativeVocalBreakdownOpeningProof;recommendedDrumLeadIn?:NativeRhythmIntroSupport;recommendedVocalOutro?:NativeVocalOutroRecommendation;recommendedBackingRepeatCue?:NativeBackingRepeatCueRecommendation;backingRepeatActivity?:NativeBackingRepeatActivity;vocalRestReview?:NativeVocalRestReview};
/** Do not propose a shorter, unavailable or stale alternative on the client.
 * The recommendation is only an invitation to compare an exact new render. */
export function verifiedInstrumentAlternative(body:NativeAuditionPlanReply|null){
 const r=body?.recommendedInstrumentAlternative,p=body?.nativeRolePlan;
 if(!r||!p||r.nativePlanFingerprint!==body?.nativePlanFingerprint||r.version!=="native-instrument-alternative-v1"||!["retain-original-instruments","compare-original-instruments"].includes(r.kind)||p.roles.length!==4)return null;
 const o=p.roles.find(x=>x.role==="other"),d=p.roles.find(x=>x.role==="drums"),v=p.roles.find(x=>x.role==="vocals"),b=p.roles.find(x=>x.role==="bass");
 if(!o||!d||!v||!b||o.native||d.native||!v.native||!b.native||o.pitchSemitones!==0||o.sourceId!==d.sourceId||
  r.incomingInstrumentChecksumSha256!==o.stemChecksumSha256||r.leadSourceId!==p.leadSourceId||r.donorSourceId!==o.sourceId||
  r.commonFrames!==v.preparedSourceFrames||r.commonFrames!==b.preparedSourceFrames||r.commonFrames<44100*32||
  !/^[a-f0-9]{64}$/.test(r.originalInstrumentChecksumSha256)||r.originalInstrumentChecksumSha256===o.stemChecksumSha256)return null;
 const a=r.incoming,c=r.retained;
 if(!a||!c||![a.bass,a.vocal,c.bass,c.vocal].every(x=>x&&[x.first,x.second,x.mean,x.firstMs,x.secondMs].every(Number.isFinite)&&x.firstMs>=8000&&x.secondMs>=8000)||
  !Number.isFinite(a.activeMs)||!Number.isFinite(c.activeMs)||Math.abs(a.activeMs-c.activeMs)>.01||
  (["bass","vocal"] as const).some(role=>Math.abs(a[role].firstMs-c[role].firstMs)>.01||Math.abs(a[role].secondMs-c[role].secondMs)>.01))return null;
 if(r.kind==="retain-original-instruments"){
  if(c.bass.first-a.bass.first<.05||c.bass.second-a.bass.second<.05||c.bass.mean-a.bass.mean<.10||
   c.vocal.first<a.vocal.first-.03||c.vocal.second<a.vocal.second-.03)return null;
 }else if(c.bass.first<a.bass.first||c.bass.second<a.bass.second||c.bass.mean-a.bass.mean<.08||
  c.vocal.mean<a.vocal.mean||c.vocal.first<a.vocal.first-.08||c.vocal.second<a.vocal.second-.08)return null;
 return r;
}
export function verifiedVocalOutroRecommendation(body:NativeAuditionPlanReply|null){
 const r=body?.recommendedVocalOutro;
 if(!r||r.kind!=="audible-cut-in-partial-repeat")return null;
 const g=nativeVocalOutroGeometry(body!.nativeRolePlan);
 return g&&g.sourceCutFrame===r.sourceCutFrame&&g.outroFrames===r.outroFrames?g:null;
}
/** The suggestion authorizes only a new explicit audition on the exact
 * same source geometry; it does not assert groove or harmonic compatibility. */
export function verifiedBackingRepeatCueRecommendation(body:NativeAuditionPlanReply|null){
 const r=body?.recommendedBackingRepeatCue;if(!r||!body||!["backing-expansion-audition-v1","backing-rhythm-body-audition-v1"].includes(r.version))return null;
 const alternate=chooseNativeBackingRepeatCue(body.nativeRolePlan,r.sourceStartMs),cue=alternate?.nativeBackingRepeatCue,a=r.activity;
 if(!cue||cue.sourceStartFrame!==r.sourceStartFrame||cue.repeatStartFrame!==r.repeatStartFrame||cue.repeatFrames!==r.repeatFrames||!a||a.sourceStartFrame!==cue.sourceStartFrame||!Number.isFinite(r.bassRiseDb)||r.bassRiseDb<10||!Number.isFinite(r.otherRiseDb)||![a.inspectedSeconds,a.originalBasslessVocalDrumSeconds,a.candidateBassDrumVocalSeconds,a.candidateFullBackingVocalSeconds].every(Number.isFinite)||a.inspectedSeconds<=0||a.inspectedSeconds>cue.repeatFrames/44100+.01||
 a.originalBasslessVocalDrumSeconds<0||a.originalBasslessVocalDrumSeconds>a.inspectedSeconds||a.candidateBassDrumVocalSeconds<0||a.candidateBassDrumVocalSeconds>a.originalBasslessVocalDrumSeconds||a.candidateFullBackingVocalSeconds<0||a.candidateFullBackingVocalSeconds>a.candidateBassDrumVocalSeconds)return null;
 if(r.version==="backing-expansion-audition-v1"){
  if(r.otherRiseDb<10||a.originalBasslessVocalDrumSeconds<6||a.candidateBassDrumVocalSeconds<Math.max(6,.5*a.originalBasslessVocalDrumSeconds))return null;
 }else{
  const prior=a.originalQuietRhythmVocalSeconds,restored=a.candidateRestoredRhythmVocalSeconds,full=a.candidateFullRhythmBodyVocalSeconds;
  if(prior===undefined||restored===undefined||full===undefined||![prior,restored,full].every(Number.isFinite)||prior<6||prior>a.inspectedSeconds||restored>prior||full>restored||full<Math.max(6,.75*prior))return null;
 }
 return r;
}
export function verifiedBreakdownOpeningRecommendation(body:NativeAuditionPlanReply|null){
 const p=body?.recommendedBreakdownOpening;
 return p&&body?.automaticVocalOutro&&automaticVocalOutroProofMatches(body.nativeRolePlan,body.automaticVocalOutro)&&breakdownOpeningCandidateFromProof(body.nativeRolePlan,p)?p:null;
}
export class NativeAuditionRequestError extends Error{
 constructor(message:string,readonly status:number,readonly selectedVocalFrequencyAvailable=false){super(message);}
}
async function requireAuditionReply(response:Response,fallback:string){
 if(response.ok)return;
 const body=await response.json().catch(()=>({}));
 throw new NativeAuditionRequestError(typeof body.error==="string"?body.error:fallback,response.status,body.nativeSelectedVocalFrequencyAvailable===true);
}
export function verifyNativeAuditionPlan(body:NativeAuditionPlanReply,payload:ReturnType<typeof nativeSourceAuditionPayload>){
 if(!body.nativeRolePlan||!Array.isArray(body.nativeRolePlan.roles)||body.nativeRolePlan.roles.length!==(payload.nativeDeepBacking?6:4)||! /^[a-f0-9]{64}$/.test(body.nativePlanFingerprint))
  throw Error("The native plan response was incomplete.");
 if(payload.nativeBankFingerprint&&body.nativeBankFingerprint!==payload.nativeBankFingerprint)throw Error("The plan returned a different separation bank.");
 if(Boolean(body.nativeSelectedVocalOutro)!==Boolean(payload.nativeSelectedVocalOutroAudition)||body.nativeSelectedVocalOutro&&(!body.nativeSelectedVocalQuietArrangement||!validateSelectedVocalOutro(body.nativeRolePlan,body.nativeSelectedVocalQuietArrangement,body.nativeSelectedVocalOutro)))throw Error("The explicit vocal outro was not requested or has invalid proof geometry.");
 if(Boolean(body.nativeSelectedVocalQuietArrangement)!==Boolean(payload.nativeSelectedVocalQuietArrangementAudition)||body.nativeSelectedVocalQuietArrangement&&!validateSelectedVocalQuietArrangement(body.nativeRolePlan,body.nativeSelectedVocalQuietArrangement))throw Error("The explicit quiet arrangement was not requested or has invalid proof geometry.");
 if(Boolean(body.nativeRolePlan.nativeSelectedVocalFrequency)!==Boolean(payload.nativeSelectedVocalFrequencyAudition)||body.nativeRolePlan.nativeSelectedVocalFrequency&&!validateSelectedVocalFrequencyPlan(body.nativeRolePlan))throw Error("The frequency-only plan was not explicitly requested or returned invalid geometry.");
 if(!verifyNativeDeepPhysicalRatePlan(body.nativeRolePlan))throw Error("The measured Deep vocal rate no longer matches the returned arrangement.");
 if((body.nativeRolePlan.nativeBackingRepeatCue!==undefined)!==(payload.nativeBackingRepeatStartMs!==undefined)||
  body.nativeRolePlan.nativeBackingRepeatCue!==undefined&&(!validateNativeBackingRepeatCue(body.nativeRolePlan)||body.nativeRolePlan.nativeBackingRepeatCue.sourceStartMs!==payload.nativeBackingRepeatStartMs)||
  body.nativeRolePlan.nativeBackingRepeatCue===undefined&&!body.nativeRolePlan.nativeTripletDrumClock&&body.nativeRolePlan.roles.some(r=>r.nativeRepeatStartFrame!==undefined))throw Error("The plan returned a different backing repeat cue.");
 if((body.nativeRolePlan.nativeTripletDrumClock||body.nativeRolePlan.roles.some(r=>r.renderMode==="triplet-drum-level-anchored-v1"))&&!validateNativeTripletDrumClock(body.nativeRolePlan))throw Error("The plan returned an unverified triplet drum clock.");
 if((body.nativeRolePlan.nativeManualVocalCue!==undefined)!==(payload.nativeManualVocalEntryMs!==undefined)||
  body.nativeRolePlan.nativeManualVocalCue!==undefined&&(!validateNativeManualVocalCue(body.nativeRolePlan)||body.nativeRolePlan.nativeManualVocalCue.entryMs!==payload.nativeManualVocalEntryMs))
  throw Error("The plan returned a different manual vocal cue.");
 if(Boolean(body.nativeRolePlan.nativeVocalBreakdownOpening)!==Boolean(payload.nativeVocalBreakdownOpening)||
  body.nativeRolePlan.nativeVocalBreakdownOpening!==undefined&&!verifyNativeVocalBreakdownOpening(body.nativeRolePlan))
  throw Error("The plan returned a different measured backing breakdown opening.");
 if(body.automaticVocalOutro!==undefined&&(!payload.nativeAutoVocalEnding||!automaticVocalOutroProofMatches(body.nativeRolePlan,body.automaticVocalOutro)))throw Error("The plan returned an unverified automatic vocal outro.");
 if((body.nativeRolePlan.nativeCompleteVocalOutro!==undefined||body.nativeRolePlan.roles.some(r=>r.vocalCompletePassesOutro!==undefined))&&(body.automaticVocalOutro?.version!=="automatic-vocal-complete-passes-v2"||!payload.nativeAutoVocalEnding||!automaticVocalOutroProofMatches(body.nativeRolePlan,body.automaticVocalOutro)))throw Error("The plan returned an unverified complete vocal passes ending.");
 if((body.nativeRolePlan.nativeShortVocalOutro!==undefined||body.automaticVocalOutro?.version==="automatic-vocal-short-prefix-closure-v3")&&(body.automaticVocalOutro?.version!=="automatic-vocal-short-prefix-closure-v3"||!payload.nativeAutoVocalEnding||!automaticVocalOutroProofMatches(body.nativeRolePlan,body.automaticVocalOutro)))throw Error("The plan returned an unverified short-prefix vocal ending.");
 if(Boolean(body.nativeRolePlan.nativeVocalPlayOnce)!==Boolean(payload.nativeVocalPlayOnce||payload.nativeAutoVocalEnding&&(["automatic-vocal-outro-v1","automatic-vocal-short-prefix-closure-v3"].includes(body.automaticVocalOutro?.version??"")||payload.nativeVocalBreakdownOpening))||
  (body.nativeRolePlan.nativeVocalPlayOnce!==undefined||body.nativeRolePlan.roles.some(r=>r.vocalPlayOnce!==undefined))&&!validateNativeVocalPlayOnce(body.nativeRolePlan))throw Error("The plan returned a different complete vocal ending.");
 if(Boolean(body.nativeRolePlan.nativeVocalGrooveOpening)!==Boolean(payload.nativeVocalGrooveOpening)||
  body.nativeRolePlan.nativeVocalGrooveOpening!==undefined&&!validateVocalGrooveOpening(body.nativeRolePlan))throw Error("The plan returned a different measured groove opening.");
 if(body.nativeRolePlan.nativeExtendedVocalEntry&&!validateNativeExtendedVocalEntry(body.nativeRolePlan))throw Error("The plan returned an unverified vocal entry.");
 if((body.nativeRolePlan.nativeDrumQuietTail||body.nativeRolePlan.roles.some(r=>r.drumQuietTailGapFrames!==undefined))&&!validateNativeDrumQuietTailGeometry(body.nativeRolePlan))throw Error("The plan returned an unverified drum ending.");
 if((body.nativeRolePlan.nativeVocalEnding||body.nativeRolePlan.roles.some(r=>r.vocalEndingGapFrames!==undefined))&&!validateNativeVocalEndingGeometry(body.nativeRolePlan))throw Error("The plan returned an unverified vocal ending.");
 if(body.nativeRolePlan.nativeVocalBackingTiming&&!validateNativeVocalLoopTiming(body.nativeRolePlan))throw Error("The plan returned unverified vocal/backing timing.");
 if(!validateNativeStructuredRhythm(body.nativeRolePlan))throw Error("The plan returned unverified structured rhythm support.");
 if(!validateNativeRepeatedDrumPocket(body.nativeRolePlan))throw Error("The plan returned an unverified repeated drum pocket.");
 if(!validateNativeMelodicPairRepeat(body.nativeRolePlan))throw Error("The plan returned an unverified coherent melodic reprise.");
 if(!validateNativeTonalOutroFade(body.nativeRolePlan))throw Error("The plan returned an unverified native tonal outro.");
 if((body.nativeRolePlan.nativeDrumAttackProof||body.nativeRolePlan.roles.some(r=>isDrumAttackRenderMode(r.renderMode)))&&!validateNativeDrumAttackPlan(body.nativeRolePlan))throw Error("The plan returned an unverified drum preparation.");
 if((body.nativeRolePlan.nativeVariableDrumProof||body.nativeRolePlan.roles.some(r=>r.renderMode==="drum-variable-clock-v1"))&&!validateNativeVariableDrumPlan(body.nativeRolePlan))throw Error("The plan returned an unverified variable drum clock.");
 if((body.nativeRolePlan.nativeLocalVocal||body.nativeRolePlan.roles.some(r=>r.quietPhraseRotation!==undefined))&&!validateNativeLocalVocalPlan(body.nativeRolePlan))throw Error("The plan returned an unverified local vocal phrase placement.");
 if((body.nativeRolePlan.nativeVocalIntensity||body.nativeRolePlan.roles.some(r=>r.renderMode===VOCAL_INTENSITY_CLOCK_MODE))&&!validateNativeVocalIntensityPlan(body.nativeRolePlan))throw Error("The plan returned an unverified vocal intensity clock.");
 if((body.nativeRolePlan.nativeFusedVocal||body.nativeRolePlan.roles.some(r=>r.renderMode==="fused-vocal-v1"))&&!validateFusedVocalPlan(body.nativeRolePlan))throw Error("The plan returned an unverified fused vocal preparation.");
 if((body.nativeRolePlan.nativeMelodicGroupClock?.spectralClockRender||body.nativeRolePlan.roles.some(r=>r.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE))&&(payload.nativeBassRenderMode==="legacy"||!validateNativeProtectedSpectralPlan(body.nativeRolePlan)))throw Error("The plan returned an unverified protected spectral group.");
 if(!validateNativeSelectedInstrumentClockPlan(body.nativeRolePlan))throw Error("The plan returned an unverified selected Instruments clock.");
 if(Boolean(body.nativeRolePlan.nativeDrumLeadIn)!==Boolean(payload.nativeDrumLeadIn)||!validNativeDrumLeadIn(body.nativeRolePlan))throw Error("The plan returned a different or unverified native drum lead-in.");
 if(body.recommendedDrumLeadIn&&(!validNativeDrumLeadIn(body.nativeRolePlan,body.recommendedDrumLeadIn)||body.nativeRolePlan.nativeDrumLeadIn))throw Error("The suggested drum lead-in does not match this exact arrangement.");
 if(!validateNativeInstrumentSpectralPlan(body.nativeRolePlan))throw Error("The plan returned an unverified Instruments spectral preparation.");
 const prepared=body.nativeRolePlan.roles.filter(r=>r.renderMode!==undefined&&r.renderMode!=="triplet-drum-level-anchored-v1"&&!isDrumAttackRenderMode(r.renderMode)&&r.renderMode!=="drum-source-attack-gain-v1"&&r.renderMode!=="drum-variable-clock-v1"&&r.renderMode!=="fused-vocal-v1"&&r.renderMode!==FUSED_INSTRUMENT_SPECTRAL_MODE&&r.renderMode!==PROTECTED_SPECTRAL_CLOCK_MODE&&r.renderMode!==VOCAL_INTENSITY_CLOCK_MODE);
 const fused=prepared[0];
 if(fused&&(prepared.length!==1||payload.nativeBassRenderMode==="legacy"||fused.role!=="bass"||(fused.renderMode==="fused-bass-v1"?(body.nativeRolePlan.nativeFusedBass?.version!==fused.renderMode&&!(payload.nativeBassRenderMode===undefined&&body.nativeRolePlan.nativeStructuredBassPreparation?.version==="structured-fused-bass-v1"&&body.nativeRolePlan.nativeStructuredRhythm)):(fused.renderMode!=="bass-source-envelope-v1"&&fused.renderMode!=="bass-source-envelope-v2")||body.nativeRolePlan.nativeMelodicGroupClock?.bassRenderMode!==fused.renderMode)))
  throw Error("The plan returned an unverified or unexpected bass preparation.");
 if(payload.nativeLeadSourceId===payload.vocalsSourceId&&payload.stemDecisions.bass==="retain"&&payload.stemDecisions.other==="retain"&&payload.stemDecisions.drums==="replace"&&!body.nativeRolePlan.nativeMelodicGroupClock)
  throw Error("The paired Bass and Instruments clock was not independently verified.");
 if(!nativeAuditionPlanMatchesChoices(body.nativeRolePlan,payload))
  throw Error("The plan returned different stem choices. Re-plan before auditioning.");
 const binding=body.nativeProtectedVocalTimingBinding===undefined?null:parseProtectedVocalIdentity(body.nativeProtectedVocalTimingBinding);
 if(body.nativeProtectedVocalTimingBinding!==undefined&&(!binding||binding.sourceId!==payload.vocalsSourceId||
  payload.nativeVocalBankJobId!==undefined&&binding.separationJobId!==payload.nativeVocalBankJobId||!protectedVocalPlanGeometry(body.nativeRolePlan,binding)))throw Error("Local timing binding does not match the selected vocalist.");
 if(Boolean(payload.nativeProtectedVocalTiming)!==Boolean(body.nativeProtectedVocalTimingReceipt)||
  payload.nativeProtectedVocalTiming&&(!binding||!bindProtectedVocalTiming(payload.nativeProtectedVocalTiming,binding)))throw Error("The local vocal timing context changed. Re-plan first.");
 const {vocalRestReview:_onlyFromVerifiedRender,...verified}=body;
 return _onlyFromVerifiedRender!==undefined?verified:body;
}
/** Exact content-free opt-in digest check. The normal legacy response
 * path does not require browser WebCrypto. */
export async function verifyProtectedVocalTimingReply(plan:NativeAuditionPlanReply,payload:ReturnType<typeof nativeSourceAuditionPayload>){
 const context=payload.nativeProtectedVocalTiming;
 if(!context)return plan;
 const binding=plan.nativeProtectedVocalTimingBinding,receipt=plan.nativeProtectedVocalTimingReceipt;
 if(!binding||!receipt||!globalThis.crypto?.subtle)throw Error("Cannot verify local timing protection in this browser.");
 const sha=async(v:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(v)))),b=>b.toString(16).padStart(2,"0")).join("");
 const canonical=bindProtectedVocalTiming(context,binding);if(!canonical)throw Error("Local timing context does not match the selected bank.");
 const expected=makeInitialProtectedVocalTimingReceipt(plan.nativeRolePlan,binding,canonical,await sha(canonical),await sha(plan.nativeRolePlan));
 if(!expected||!protectedVocalInitialQuietProof(plan.nativeRolePlan,expected)||JSON.stringify(expected)!==JSON.stringify(receipt)||await sha(expected)!==plan.nativePlanFingerprint)
  throw Error("The returned arrangement did not preserve the protected local timing context.");
 return plan;
}
/** Validate the exact native API's canonical stereo PCM16 response before
 * enabling playback or save. Only read its 44-byte header; do not duplicate
 * a potentially full-song Blob into memory. A fingerprint alone is not proof
 * that every expected audio frame was delivered. */
export async function verifyNativeAuditionPreview(response:Response,plan:NativeAuditionPlanReply,signal:AbortSignal){
 signal.throwIfAborted();
 if(response.headers.get("x-waveyard-native-plan")!==plan.nativePlanFingerprint)throw Error("Preview did not match the planned audio.");
 const frames=plan.nativeSelectedVocalOutro?.previewFrames??plan.nativeRolePlan.durationFrames;
 if(!Number.isSafeInteger(frames)||frames<=0||frames>(0xffffffff-36)/4||
  response.headers.get("x-waveyard-native-lead")!==plan.nativeRolePlan.leadSourceId||
  response.headers.get("x-waveyard-native-frames")!==String(frames))throw Error("Preview did not match the planned source clock.");
 const blob=await response.blob();
 signal.throwIfAborted();
 const expected=frames*4;
 if(blob.size!==44+expected)throw Error("Preview is incomplete or has an unexpected audio length. Render it again before saving.");
 const header=new DataView(await blob.slice(0,44).arrayBuffer());
 signal.throwIfAborted();
 const isTag=(offset:number,tag:string)=>Array.from(tag).every((c,i)=>header.getUint8(offset+i)===c.charCodeAt(0));
 if(!isTag(0,"RIFF")||header.getUint32(4,true)!==36+expected||!isTag(8,"WAVE")||
  !isTag(12,"fmt ")||header.getUint32(16,true)!==16||header.getUint16(20,true)!==1||
  header.getUint16(22,true)!==2||header.getUint32(24,true)!==44100||header.getUint32(28,true)!==176400||
  header.getUint16(32,true)!==4||header.getUint16(34,true)!==16||!isTag(36,"data")||header.getUint32(40,true)!==expected)
   throw Error("Preview has an unexpected audio format or frame count. Render it again before saving.");
 return blob;
}

/** Call only after verifyNativeAuditionPreview has accepted the actual WAV.
 * An optional malformed or stale advisory cannot disable playback or Keep. */
export function withNativeVocalRestReview(response:Response,plan:NativeAuditionPlanReply):NativeAuditionPlanReply{
 const {vocalRestReview:_old,...base}=plan;
 if(response.headers.get("x-waveyard-native-plan")!==plan.nativePlanFingerprint)return base;
 const raw=response.headers.get("x-waveyard-vocal-rest-review");
 if(!raw||raw.length>1024)return base;
 try{const q=JSON.parse(raw);return validNativeVocalRestReview(q,plan.nativeRolePlan)?{...base,vocalRestReview:q}:base;}catch{return base;}
}
export function nativeVocalRestReviewNotice(plan:NativeAuditionPlanReply|null){
 const q=plan?.vocalRestReview;
 if(!plan||!validNativeVocalRestReview(q,plan.nativeRolePlan)||!q||q.cueFrame===null)return null;
 return {cueFrame:q.cueFrame,message:`${q.boundaryVerified}/${q.measured} measured vocal rests retained their verified boundaries.${q.quietCoreOnly?` ${q.quietCoreOnly} more retained a quiet interior but have uncertain edges.`:""}${q.coreUnverified?` ${q.coreUnverified} could not be fully corroborated.`:""} Review the cue before changing the timing; this is not evidence of a missing lyric or a listening-quality verdict.`};
}
/** One user action, two verified existing routes. Capture the payload once,
 * never render a stale/different fingerprint, never save implicitly. */
export async function planAndRenderNativeAudition(input:{
 url:string;payload:ReturnType<typeof nativeSourceAuditionPayload>;signal:AbortSignal;
 request:typeof fetch;onPlan?:(plan:NativeAuditionPlanReply)=>void;
}){
 const {url,payload,signal,request,onPlan}=input;
 const post=(body:Record<string,unknown>)=>request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify(body)});
 signal.throwIfAborted();
 const proposed=await post({action:"plan",...payload});
 await requireAuditionReply(proposed,"That native-clock candidate is unavailable.");
 const plan=await verifyProtectedVocalTimingReply(verifyNativeAuditionPlan(await proposed.json(),payload),payload);
 signal.throwIfAborted();onPlan?.(plan);
 signal.throwIfAborted();
 const rendered=await post({action:"render",...payload,nativePlanFingerprint:plan.nativePlanFingerprint});
 await requireAuditionReply(rendered,"The selected blend could not be rendered.");
 const blob=await verifyNativeAuditionPreview(rendered,plan,signal);
 // Only the explicit quiet/outro renderer is retainable. A mere valid plan
 // or older preview lacking the exact render receipt must not enable Keep.
 let quietPreviewSha256:string|undefined;
 const claimed=rendered.headers.get("x-waveyard-quiet-preview-sha256");
 if(plan.nativeSelectedVocalQuietArrangement&&claimed!==null&&globalThis.crypto?.subtle){
  if(!hash(claimed))throw Error("Invalid quiet arrangement audio receipt.");
  const bytes=await blob.arrayBuffer();signal.throwIfAborted();
  const digest=await globalThis.crypto.subtle.digest("SHA-256",bytes);signal.throwIfAborted();
  const actual=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
  if(actual!==claimed)throw Error("The quiet preview bytes do not match their exact audio receipt.");
  quietPreviewSha256=actual;
 }
 const receipt=rendered.headers.get("x-waveyard-native-feedback-receipt");
 const drumFeedbackReceipt=receipt&&receipt.length<=4096&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(receipt)?receipt:null;
 return {plan:withNativeVocalRestReview(rendered,plan),blob,quietPreviewSha256,drumFeedbackReceipt};
}

/** Keep only a user-auditioned, frozen quiet preview. The server independently
 * re-renders and rechecks all current asset identities and the actual WAV. */
export async function keepVerifiedQuietAudition(input:{url:string;payload:ReturnType<typeof nativeSourceAuditionPayload>;plan:NativeAuditionPlanReply;quietPreviewSha256:string;signal:AbortSignal;request:typeof fetch}){
 const {url,payload,plan,quietPreviewSha256,signal,request}=input;
 if(!payload.nativeSelectedVocalQuietArrangementAudition||!plan.nativeSelectedVocalQuietArrangement||!hash(quietPreviewSha256))throw Error("Listen to a verified quiet arrangement before keeping.");
 verifyNativeAuditionPlan(plan,payload);signal.throwIfAborted();
 const res=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"save",...payload,
  nativePlanFingerprint:plan.nativePlanFingerprint,nativeQuietPreviewWavSha256:quietPreviewSha256})});
 await requireAuditionReply(res,"That exact quiet arrangement could not be kept.");
 const body=await res.json();signal.throwIfAborted();
 if(res.status!==201||body.ok!==true||body.nativePlanFingerprint!==plan.nativePlanFingerprint||body.previewWavSha256!==quietPreviewSha256)
  throw Error("Could not verify the retained quiet arrangement.");
 return body;
}

/** A uniform map can have the identity placeholder 0/1 beat fit. That is
 * usable render geometry, not independently measured vocal placement.
 * Keep the audition editable but make the distinction visible before saving. */
export function nativeVocalTimingNotice(roles:readonly {
 role:string;native:boolean;passes:readonly {tempoMap?:{correctedFit?:{matchedBeats:number;comparedBeats:number}}|null}[];
}[]){
 const vocal=roles.find(r=>r.role==="vocals"&&!r.native);
 if(!vocal)return null;
 const unverified=vocal.passes.filter(p=>{
  const fit=p.tempoMap?.correctedFit;
  return !fit||!Number.isFinite(fit.matchedBeats)||!Number.isFinite(fit.comparedBeats)||fit.comparedBeats<=1||fit.matchedBeats<=0;
 }).length;
 if(vocal.passes.length>0&&unverified===0)return null;
 const count=vocal.passes.length?unverified:1;
 return {title:"Vocal phrase timing unconfirmed",message:`${count===1?"One vocal pass lacks":count+" vocal passes lack"} measured local beat alignment. The tempo fit is playable, but check phrase entrances, rests and the pocket before keeping it.`};
}
/** These are the planner's final whole-performance observations, not the
 * generic affine tempo-map notice. Never infer a verified groove from an
 * absent diagnostic, and retain the explicit first-pass-only qualification. */
export function nativeWholePocketNotices(warnings:readonly unknown[]|undefined){
 const prefixes=["Whole-song vocal pocket:","Long-song vocal pocket:","Independently observed local rhythm at the accepted vocal rate differs from the native backing","Whole-vocal entry follows","The leading vocal position was supported","Vocal pocket evidence covers","The verified original and isolated drum pulse frequencies support","The complete original backing repeats","Backing repeat context:","Native tonal outro:","Coherent melodic reprise:","Source bank low-end loss:"];
 return [...new Set((warnings??[]).filter((w):w is string=>typeof w==="string"&&prefixes.some(p=>w.startsWith(p))))];
}
/** Advisory only: a technically valid plan is not proof of musical fit.
 * An explicit measured ending risk must not disappear into collapsed details. */
export function nativeAuditionFitWarning(reply:NativeAuditionPlanReply){
 const roles=reply.nativeRolePlan.roles;
 const timing=Boolean(reply.nativeRolePlan.nativeStructuralVocalOutro)||Boolean(nativeVocalTimingNotice(roles))||nativeWholePocketNotices(reply.warnings).some(w=>
  w.startsWith("Whole-song vocal pocket:")&&w.includes("unverified")||
  w.startsWith("Long-song vocal pocket:")&&w.includes("not verified")||
  w.startsWith("Vocal pocket evidence covers"));
 const harmony=nativeHarmonyNotice(roles,reply.harmony)?.warning===true;
 const audibleCut=Boolean(verifiedVocalOutroRecommendation(reply))||
  (reply.warnings??[]).some(w=>typeof w==="string"&&w.startsWith("Vocal ending: the final partial repeat cuts audible vocal-stem material."));
 const risks=[...(timing?["Vocal timing is not fully verified."]:[]),...(harmony?["Pitch or harmonic fit is not fully verified."]:[]),...(audibleCut?["The final vocal repeat cuts audible material."]:[])];
 return risks.length?{title:"Musical fit needs listening",message:risks.join(" ")+" You can audition this plan before deciding whether to keep it."}:null;
}
export function nativeHarmonyNotice(roles:readonly {role:string;native:boolean;pitchSemitones:number}[],harmony?:NativeHarmonyEvidence){
 const fitted=roles.filter(r=>!r.native&&r.role!=="drums");
 if(!fitted.length)return null;
 if(fitted.length===2&&fitted.some(r=>r.role==="bass")&&fitted.some(r=>r.role==="other")){
  const pitch=harmony?.pitchSemitones;
  const common=harmony?.kind==="coherent-melodic-group"&&harmony.status==="measured"&&typeof pitch==="number"&&Number.isFinite(pitch)&&fitted.every(r=>r.pitchSemitones===pitch);
  if(!common||(pitch!==0&&!(harmony?.renderChecks?.bass.verified&&harmony?.renderChecks?.other.verified)))return {warning:true,title:"Melodic group pitch unconfirmed",message:"The Bass and Instruments pitch fit was not independently corroborated. Audition the pair together; do not treat this as proof of compatibility.",reason:harmony?.reason};
  return {warning:false,title:pitch===0?"Original group pitch retained":"Measured shared pitch adjustment",message:pitch===0?"Both donor lanes retain their original pitch. Audition the pair together.":`Bass and Instruments are both shifted ${pitch!>0?"+":""}${pitch} semitones, without retuning the native vocalist. Audition before keeping.`,reason:harmony?.reason};
 }
 const role=fitted.length===1?(fitted[0]!.role==="other"?"instrument":fitted[0]!.role):"pitched stem";
 const original=harmony?.scores?.find(s=>s.pitchSemitones===0);
 const contradiction=original?.judgedMs!==undefined&&original.judgedMs>=8000&&original.contradictionShare!==undefined&&original.contradictionShare>=.30;
 // Sparse bass coverage or conflicting estimators can withhold a shift while
 // still showing substantial evidence that the unshifted instrument conflicts.
 // Surface that risk; never change the plan or treat this as a listening verdict.
 const base=original?.bass;
 const instrumentConflict=fitted.length===1&&fitted[0]!.role==="other"&&base!==undefined&&
  base.firstMs>=8000&&base.secondMs>=8000&&base.mean<.18&&original?.vocal!==undefined&&
  Boolean(harmony?.scores?.some(c=>c.pitchSemitones!==0&&c.bass&&c.vocal&&
   c.bass.firstMs>=8000&&c.bass.secondMs>=8000&&
   c.bass.first-base.first>=.12&&c.bass.second-base.second>=.12&&
   c.vocal.first>=original.vocal!.first-.03&&c.vocal.second>=original.vocal!.second-.03));
 const conflict=contradiction||instrumentConflict;
 if(harmony?.status!=="measured"||!Number.isFinite(harmony.pitchSemitones)||fitted.length!==1||harmony.pitchSemitones!==fitted[0]!.pitchSemitones){
  return {warning:true,title:"Pitch fit unconfirmed",message:conflict?`Measured ${role} evidence suggests harmonic conflict, but the engine could not verify a unique correction. Audition before keeping this blend.`:`The ${role} pitch fit could not be verified. Audition before keeping this blend.`,reason:harmony?.reason};
 }
 if(harmony.pitchSemitones===0)return {warning:Boolean(conflict),title:conflict?"Pitch conflict unresolved":"Original pitch retained",message:conflict?`Measured ${role} evidence suggests harmonic conflict; no reliable automatic correction was selected. Audition before keeping this blend.`:`No automatic ${role} pitch change was selected. This is not proof of musical compatibility.`,reason:harmony.reason};
 return {warning:false,title:"Measured pitch adjustment",message:`The fitted ${role} is shifted ${harmony.pitchSemitones>0?"+":""}${harmony.pitchSemitones} semitones. Audition the result before keeping it.`,reason:harmony.reason};
}

export async function getNativeVocalBankAudit(url:string,sourceId:string,a:NativeAuditionBankOption,b:NativeAuditionBankOption,request:typeof fetch,signal:AbortSignal){
 if(a.sourceId!==sourceId||b.sourceId!==sourceId||a.kind!=="four"||b.kind!=="four"||a.jobId===b.jobId||!hash(a.fingerprint)||!hash(b.fingerprint))throw Error("Choose two complete four-stem banks from the same source.");
 const response=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"native-vocal-bank-audit",sourceAssetId:sourceId,auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]})});
 await requireAuditionReply(response,"Could not compare these separation banks.");
 const value=await response.json() as {fingerprints:string[];report:NativeVocalBankDisagreement},r=value.report;
 if(!r||r.version!=="vocal-bank-disagreement-v1"||r.sourceId!==sourceId||!hash(r.sourceChecksumSha256)||!Array.isArray(r.jobIds)||r.jobIds[0]!==a.jobId||r.jobIds[1]!==b.jobId||
 !Array.isArray(value.fingerprints)||value.fingerprints[0]!==a.fingerprint||value.fingerprints[1]!==b.fingerprint||!["role-disagreement","no-persistent-disagreement","unverified"].includes(r.status)||typeof r.reason!=="string"||!Array.isArray(r.spans)||
 r.spans.some(s=>!Number.isSafeInteger(s.startFrame)||!Number.isSafeInteger(s.endFrame)||s.startFrame<0||s.endFrame<=s.startFrame||!r.jobIds.includes(s.strongerVocalJobId)||!r.jobIds.includes(s.otherAssignmentJobId)||s.strongerVocalJobId===s.otherAssignmentJobId||!Number.isFinite(s.medianVocalDifferenceDb)||s.medianVocalDifferenceDb<12))
 throw Error("The comparison did not match the selected source and bank identities.");
 return r;
}

export type NativeRhythmAuditTarget={side:"vocal"|"bed";current:NativeAuditionBankOption;alternate:NativeAuditionBankOption};
/** The rhythmic source may be either song, regardless of the picker label.
 * Prefer an independent model with an identical supported role layout; an
 * incompatible complete bank can still be compared, but cannot silently
 * change the selected arrangement. */
export function nativeRhythmAuditTargets(banks:NativeAuditionBanks|null,options:{vocal:readonly NativeAuditionBankOption[];bed:readonly NativeAuditionBankOption[]},choice:NativeRoleChoice):NativeRhythmAuditTarget[]{
 if(!banks)return [];
 return (["vocal","bed"] as const).flatMap(side=>{
  const bank=banks[side],current=options[side].find(o=>o.sourceId===bank.sourceId&&o.jobId===bank.jobId&&o.fingerprint===bank.fingerprint&&o.kind!=="unsupported");
  if(!current)return [];
  const candidates=options[side].filter(o=>o.sourceId===bank.sourceId&&o.jobId!==current.jobId&&jobId(o.jobId)&&o.kind!=="unsupported"&&bankMatches(o,bank.sourceId));
  const compatible=(o:NativeAuditionBankOption)=>nativeChoicesForBanks({...banks,[side]:o}).includes(choice);
  const alternate=candidates.find(o=>compatible(o)&&o.kind===current.kind&&o.model!==current.model)
    ??candidates.find(compatible)??candidates.find(o=>o.model!==current.model)??candidates[0];
  return alternate?[{side,current,alternate}]:[];
 });
}
/** Pin BOTH selected jobs when applying measured alternate evidence. This
 * prevents a new latest bank on the untouched source from changing routing
 * as a side effect. Only identical supported physical choices can proceed. */
export function nativeRhythmAuditSelection(banks:NativeAuditionBanks|null,target:NativeRhythmAuditTarget,choice:NativeRoleChoice,report:NativeRhythmBankComparison):NativeBankSelection|null{
 if(!banks||target.current.sourceId!==banks[target.side].sourceId||target.current.jobId!==banks[target.side].jobId||target.current.fingerprint!==banks[target.side].fingerprint||
  target.alternate.sourceId!==target.current.sourceId||report.sourceId!==target.current.sourceId||!["alternate-recovers-source","alternate-retains-upper-spectrum","alternate-preserves-upper-waveform"].includes(report.status)||report.recommendedJobId!==target.alternate.jobId||
  report.banks[0]?.jobId!==target.current.jobId||report.banks[1]?.jobId!==target.alternate.jobId||
  report.banks[0].budget.bank!==target.current.kind||report.banks[1].budget.bank!==target.alternate.kind||
  compareNativeRhythmBanks(report.banks[0],report.banks[1]).recommendedJobId!==target.alternate.jobId||
  compareNativeRhythmBanks(report.banks[0],report.banks[1]).status!==report.status||
  !nativeChoicesForBanks({...banks,[target.side]:target.alternate}).includes(choice))return null;
 const next={...banks,[target.side]:target.alternate};
 if(!jobId(next.vocal.jobId)||!jobId(next.bed.jobId))return null;
 return {nativeVocalBankJobId:next.vocal.jobId,nativeBedBankJobId:next.bed.jobId};
}

export type NativeRawBankAuditReply={jobId:string;fingerprint:string;captureScope:"verified-stored-audio-snapshot-v1";reconstruction:NativeRawBankReconstruction;rawBankPeak:number;overRangeSamples:number};
export function canAuditRawBank(bank:NativeAuditionBankOption){
 return bankMatches(bank,bank.sourceId)&&jobId(bank.jobId)&&hash(bank.sourceChecksumSha256)&&
  (bank.kind==="four"&&["stems_4","deep_4s"].includes(bank.model??"")||bank.kind==="deep"&&bank.model==="deep_6s");
}
export async function getNativeRawBankAudit(url:string,bank:NativeAuditionBankOption,request:typeof fetch,signal:AbortSignal):Promise<NativeRawBankAuditReply>{
 if(!canAuditRawBank(bank))throw Error("Select an exact complete stock bank.");
 const response=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"native-raw-bank-audit",sourceAssetId:bank.sourceId,rawBankJobId:bank.jobId,rawBankFingerprint:bank.fingerprint,rawBankSourceChecksumSha256:bank.sourceChecksumSha256})});
 await requireAuditionReply(response,"Could not measure source reconstruction.");
 const v=await response.json() as NativeRawBankAuditReply;
 if(!v||v.captureScope!=="verified-stored-audio-snapshot-v1"||v.jobId!==bank.jobId||v.fingerprint!==bank.fingerprint||!validNativeRawBankReconstruction(v.reconstruction,bank.sourceId,bank.sourceChecksumSha256!,bank,44100*900)||
   !Number.isFinite(v.rawBankPeak)||v.rawBankPeak<0||v.rawBankPeak>bank.roles.length||!Number.isSafeInteger(v.overRangeSamples)||v.overRangeSamples<0||v.overRangeSamples>v.reconstruction.frames*2||
   (v.rawBankPeak>1)!==(v.overRangeSamples>0))throw Error("The measure did not match the selected source and bank.");
 return v;
}

export async function getNativeRhythmBankAudit(url:string,sourceId:string,a:NativeAuditionBankOption,b:NativeAuditionBankOption,request:typeof fetch,signal:AbortSignal){
 if(!bankMatches(a,sourceId)||!bankMatches(b,sourceId)||a.kind==="unsupported"||b.kind==="unsupported"||!jobId(a.jobId)||!jobId(b.jobId)||a.jobId===b.jobId)throw Error("Choose two complete separation banks from the same source.");
 const response=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"native-rhythm-bank-audit",sourceAssetId:sourceId,auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]})});
 await requireAuditionReply(response,"Could not compare these separation banks.");
 const value=await response.json() as {fingerprints:string[];report:NativeRhythmBankComparison},r=value.report;
 if(!r||r.version!=="rhythm-bank-comparison-v1"||r.sourceId!==sourceId||!hash(r.sourceChecksumSha256)||!Array.isArray(r.banks)||r.banks.length!==2||
  !Array.isArray(value.fingerprints)||value.fingerprints.length!==2||value.fingerprints[0]!==a.fingerprint||value.fingerprints[1]!==b.fingerprint||
  r.banks.some((row,i)=>!row||row.jobId!==[a,b][i]!.jobId||!row.budget||row.budget.version!=="original-low-budget-v1"||
   row.budget.sourceId!==sourceId||row.budget.sourceChecksumSha256!==r.sourceChecksumSha256||row.budget.bank!==[a,b][i]!.kind||
   !["measured-loss","no-consistent-loss","unverified"].includes(row.budget.status)||
   row.high!==undefined&&(row.budget.bank!=="four"||!validNativeHighBankFidelity(row.high,sourceId,r.sourceChecksumSha256))||
   row.reconstruction!==undefined&&!validNativeRawBankReconstruction(row.reconstruction,sourceId,r.sourceChecksumSha256,[a,b][i]!)||
   (row.budget.halves!==undefined&&(!Array.isArray(row.budget.halves)||row.budget.halves.length!==2||row.budget.halves.some(h=>!h||!Number.isFinite(h.combinedDeltaDb)||!Number.isFinite(h.rhythmDeltaDb))))))
  throw Error("The comparison did not match the selected source and bank identities.");
 const verified=compareNativeRhythmBanks(r.banks[0],r.banks[1]);
 if(verified.status!==r.status||verified.recommendedJobId!==r.recommendedJobId)throw Error("The separation recommendation did not match its measured evidence.");
 return verified;
}

export type NativePercussionRepairReply={report:NativePercussionRepairReport;bank:NativeAuditionBankOption|null;reused?:boolean};
export function independentPercussionWitness(current:NativeAuditionBankOption|undefined,options:readonly NativeAuditionBankOption[]){
 if(!current||current.kind!=="four"||!["stems_4","deep_4s"].includes(current.model??""))return undefined;
 return options.find(o=>o.sourceId===current.sourceId&&o.kind==="four"&&o.jobId!==current.jobId&&o.model===(current.model==="stems_4"?"deep_4s":"stems_4"));
}
export async function deriveNativePercussionAlternative(url:string,sourceId:string,a:NativeAuditionBankOption,b:NativeAuditionBankOption,request:typeof fetch,signal:AbortSignal){
 if(!bankMatches(a,sourceId)||!bankMatches(b,sourceId)||!independentPercussionWitness(a,[b])||!jobId(a.jobId)||!jobId(b.jobId))throw Error("Choose independent Standard and Deep 4 banks.");
 const response=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"native-percussion-bank-repair",sourceAssetId:sourceId,auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]})});
 await requireAuditionReply(response,"Could not prepare a corroborated percussion bank.");
 const value=await response.json() as NativePercussionRepairReply,r=value.report;
 if(!r||r.version!=="corroborated-percussion-v1"||r.sourceId!==sourceId||!hash(r.sourceChecksumSha256)||
 r.baseJobId!==a.jobId||r.witnessJobId!==b.jobId||r.baseFingerprint!==a.fingerprint||r.witnessFingerprint!==b.fingerprint||
 !["corroborated","no-corroborated-transfer","unverified"].includes(r.status)||typeof r.reason!=="string"||
 !Array.isArray(r.events)||r.events.some(e=>!Number.isFinite(e.at)||e.at<0||!Number.isFinite(e.projectionBeforeDb)||!Number.isFinite(e.projectionAfterDb)||e.projectionAfterDb>=e.projectionBeforeDb)||
 (r.status==="corroborated"?(!r.integerBankSumExact||!r.events.length||!value.bank||!bankMatches(value.bank,sourceId)||!jobId(value.bank.jobId)||value.bank.jobId===a.jobId||value.bank.jobId===b.jobId||value.bank.model!=="corroborated-percussion-v1"):value.bank!==null))
 throw Error("The derived bank did not match its selected source and witnesses.");
 return value;
}

// The reference-style routing surface is only a view of certified presets.
// A visual click must never choose a different lead or alter another stem.
export function nativeVisualRoutingChoice(choice:NativeRoleChoice,change:{role:typeof ROLE_NAMES[number]}|{lead:"vocal"|"bed"}):NativeRoleChoice|null{
 const current=NATIVE_CHOICES.find(p=>p.id===choice);
 if(!current||current.id==="bed-vocal-deep")return null;
 const led="lead" in change?change.lead:current.lead;
 const picked="role" in change?ROLE_NAMES.filter(r=>current.fromBed.includes(r)!==(r===change.role)):current.fromBed;
 return NATIVE_CHOICES.find(p=>p.id!=="bed-vocal-deep"&&p.lead===led&&p.fromBed.length===picked.length&&picked.every(r=>p.fromBed.includes(r)))?.id??null;
}

/** Present actual decision geometry in either orientation. Duration ratio
 * is not playback-speed ratio, and a repeated backing is not a repeat of
 * the vocalist. Keep unmeasured compatibility separate from both facts. */
/** Evidence about the exact chosen vocal role, not the original artist's
 * voice. A sparse part can be intentional; never drop or substitute it. */
export function nativeVocalCoverageNotice(reply:NativeAuditionPlanReply){
 return boundNativeVocalRoleCoverage(reply.vocalRoleCoverage,reply.nativeRolePlan.roles.find(r=>r.role==="vocals"));
}
export function strongerVocalDirection(outcomes:readonly NativeDirectionOutcome[]){
 if(outcomes.length!==2||outcomes[0]?.direction===outcomes[1]?.direction)return null;
 const rows=outcomes.map(o=>({direction:o.direction,coverage:o.receipt?nativeVocalCoverageNotice(o.receipt.plan):null}));
 const strong=rows.find(r=>r.coverage?.status==="substantial"),sparse=rows.find(r=>r.coverage?.status==="sparse");
 return strong&&sparse?strong.direction:null;
}

export function nativeDirectionDecisionEvidence(reply:NativeAuditionPlanReply){
 const plan=reply.nativeRolePlan,voice=plan.roles.find(r=>r.role==="vocals");
 const clock=voice?.durationRatio;
 const change=clock!==undefined&&Number.isFinite(clock)&&clock>0?(1/clock-1)*100:null;
 const rate=change===null?null:change===0?"Original vocal speed":Math.abs(change)<.1?"Near original vocal speed (<0.1% change)":`Vocal delivery ${Number(Math.abs(change).toFixed(1))}% ${change>0?"faster":"slower"} than the source`;
 const vocalRepeat=voice?.passes?.[1]?.timelineStartFrame??null;
 const bed=plan.roles.filter(r=>r.native&&r.role!=="vocals"&&r.sourceId===plan.leadSourceId);
 const starts=bed.map(r=>r.passes?.[1]?.timelineStartFrame??null);
 const sourceOffsets=bed.map(r=>r.passes?.[1]?.sourceOffsetFrame??null);
 const backingRepeat=bed.length===3&&starts[0]!==null&&starts.every(x=>x===starts[0])&&sourceOffsets[0]!==null&&sourceOffsets.every(x=>x===sourceOffsets[0])?{timelineFrame:starts[0]!,sourceFrame:sourceOffsets[0]!}:null;
 const coverage=nativeVocalCoverageNotice(reply),first=voice?.passes?.[0];
 // A whole recording can have an extended, very weak final vocal-role
 // quarter. If the original accompaniment repeats only in that late part
 // of the accepted complete pass, help the listener inspect its ending;
 // this is not evidence that the stem is silent or safe to truncate.
 const tail=coverage&&voice&&!voice.native&&voice.passes.length===1&&first&&backingRepeat&&
  first.timelineStartFrame===voice.entryFrame&&first.sourceOffsetFrame===0&&first.sourceDurationFrames===voice.preparedSourceFrames&&
  first.durationFrames===voice.preparedOutputFrames&&first.timelineStartFrame+first.durationFrames===plan.durationFrames&&
  coverage.quarters[3]!<=.01&&coverage.quarters.slice(0,3).filter(q=>q>=.2).length>=2&&coverage.fraction>=.15&&
  bed.every(r=>{const a=r.passes[0],b=r.passes[1];return r.passes.length===2&&r.durationRatio===1&&r.pitchSemitones===0&&
   r.preparedSourceFrames===r.preparedOutputFrames&&a?.timelineStartFrame===0&&a.sourceOffsetFrame===0&&
   a.durationFrames===r.preparedSourceFrames&&a.sourceDurationFrames===r.preparedSourceFrames&&
   b?.timelineStartFrame===a.durationFrames&&b.sourceDurationFrames===b.durationFrames&&b.sourceOffsetFrame>=0&&
   b.sourceOffsetFrame+b.sourceDurationFrames<=r.preparedSourceFrames&&b.timelineStartFrame+b.durationFrames===plan.durationFrames;})&&
  backingRepeat.timelineFrame>=voice.entryFrame+.75*voice.preparedOutputFrames&&plan.durationFrames-backingRepeat.timelineFrame>=8*44100
  ?{repeatFrame:backingRepeat.timelineFrame,extensionFrames:plan.durationFrames-backingRepeat.timelineFrame,lastQuarterFraction:coverage.quarters[3]!}:null;
 const warnings=[...nativeWholePocketNotices(reply.warnings),...(reply.warnings??[]).filter(w=>typeof w==="string"&&(w.startsWith("Source groove context:")||w.startsWith("Drum texture contrast:")||w.startsWith("Vocal ending:")))];
 return {rate,vocalRepeat,backingRepeat,coverage,tail,harmony:nativeHarmonyNotice(plan.roles,reply.harmony),timing:voice&&Array.isArray(voice.passes)?nativeVocalTimingNotice(plan.roles):null,warnings:[...new Set(warnings)]};
}

export type NativeDirectionReceipt={
 direction:"forward"|"reverse";
 payload:ReturnType<typeof nativeSourceAuditionPayload>;
 plan:NativeAuditionPlanReply;
 blob:Blob;
};
export type NativeDirectionOutcome={direction:"forward"|"reverse";receipt:NativeDirectionReceipt|null;error:string|null};
/** The two directions deliberately use the same selected Standard bank
 * identities, and one intact vocalist over the other complete backing.
 * A failure in one direction must not replace its vocalist, bed, or bank
 * with the other successful direction. No musical winner is inferred. */
export async function compareNativeVocalDirections(input:{
 url:string;vocalId:string;bedId:string;banks:NativeAuditionBanks;balance:Exclude<NativeBalanceChoice,"deep-vocal">;
 signal:AbortSignal;request:typeof fetch;onOutcome?:(outcome:NativeDirectionOutcome)=>void;
}){
 const {url,vocalId,bedId,banks,balance,signal,request,onOutcome}=input;
 verifyNativeAuditionBanks(banks,vocalId,bedId);
 if(banks.vocal.kind!=="four"||banks.bed.kind!=="four"||!hash(banks.nativeBankFingerprint)||vocalId===bedId)
  throw Error("Both directions require the same two complete four-stem banks.");
 const expected=[{direction:"forward" as const,vocal:banks.vocal,bed:banks.bed},{direction:"reverse" as const,vocal:banks.bed,bed:banks.vocal}];
 const out:NativeDirectionOutcome[]=[];
 for(const x of expected){
  signal.throwIfAborted();let outcome:NativeDirectionOutcome;
  try{
   const selection:NativeBankSelection={...(jobId(x.vocal.jobId)?{nativeVocalBankJobId:x.vocal.jobId}:{}),...(jobId(x.bed.jobId)?{nativeBedBankJobId:x.bed.jobId}:{})};
   const verified=await getNativeAuditionBanks(url,x.vocal.sourceId,x.bed.sourceId,request,signal,selection);
   if(verified.vocal.kind!=="four"||verified.bed.kind!=="four"||verified.vocal.fingerprint!==x.vocal.fingerprint||verified.bed.fingerprint!==x.bed.fingerprint||
      !hash(verified.nativeBankFingerprint))throw Error("The selected separation bank changed. Refresh the comparison.");
   const payload=nativeSourceAuditionPayload(x.vocal.sourceId,x.bed.sourceId,"bed-vocal",balance,verified.nativeBankFingerprint,"auto",selection,false,false,null,null,true);
   const {plan,blob}=await planAndRenderNativeAudition({url,payload,signal,request});
   outcome={direction:x.direction,receipt:{direction:x.direction,payload,plan,blob},error:null};
  }catch(e){signal.throwIfAborted();outcome={direction:x.direction,receipt:null,error:e instanceof Error?e.message:"This direction is unavailable."};}
  signal.throwIfAborted();out.push(outcome);onOutcome?.(outcome);
 }
 return out;
}
/** Keep only the exact native direction which produced the verified WAV.
 * The server recomputes the plan receipt and rejects a stale bank or cue. */
export async function keepNativeDirectionReceipt(input:{url:string;receipt:NativeDirectionReceipt;signal:AbortSignal;request:typeof fetch}){
 const {url,receipt,signal,request}=input;
 signal.throwIfAborted();verifyNativeAuditionPlan(receipt.plan,receipt.payload);
 const response=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify({action:"save",...receipt.payload,nativePlanFingerprint:receipt.plan.nativePlanFingerprint})});
 await requireAuditionReply(response,"The selected full-song direction could not be kept.");
 const saved=await response.json();signal.throwIfAborted();
 if(!saved.ok||saved.nativePlanFingerprint!==receipt.plan.nativePlanFingerprint)throw Error("The saved direction did not match its audition receipt.");
 return saved;
}
