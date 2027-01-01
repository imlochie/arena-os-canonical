import {validSavedInitialProtectedVocalTiming} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-snapshot";
import {createHash,randomUUID} from "node:crypto";
import {asc,desc,eq,inArray} from "drizzle-orm";
import {db} from "@workspace/db";
import {remixSessions,remixTracks,remixClips,remixVersions,remixAutomationPoints,sourceAssets,stemAssets,processingJobs,vocalDraftPreferences} from "@workspace/db/waveyardSchema";
import {buildVersionSnapshot} from "@workspace/arena/lib/waveyard/remix-versioning";
import {parsePersistedClipTempoMap,clipTempoMapMatches,prepareWholeRoleSource,type ClipTempoMapIdentity,type PersistedClipTempoMap} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import {splitVerifiedPreparedVocalMap,findQuietPreparedVocalCut,measurePreparedCutQuietness,DRAFT_EXPOSED_EDGE_CONTEXT_FRAMES,measureDraftExposedEdgeActivity,draftSupportsAutomaticAffineSourceContext} from "@workspace/arena/lib/waveyard/studio/draft-prepared-vocal-split";
import {MAX_CLIPS_PER_TRACK} from "@workspace/arena/lib/waveyard/types";
import {getStorage} from "@workspace/arena/lib/waveyard/storage";
import {decodeWav16} from "@workspace/arena/lib/waveyard/mixer/synth";
import {preparedRoleRanges,preparedRoleKey,PREPARED_MAX_BYTES,PREPARED_RAM_BYTES} from "../../../../assets/prepared-role-range-cache";
import {translateVerifiedClipTempoMap,checkedVocalComparisonWindow} from "@workspace/arena/lib/waveyard/studio/draft-tempo-map-translation";
import {parseInstantMixContract} from "@workspace/arena/lib/waveyard/studio/instant-mix-contract";
import {crossfadeError,normaliseRemixState} from "@workspace/arena/lib/waveyard/remix";
import {suggestPreparedDraftPhase} from "./draft-prepared-phase-suggestion";
import {issueDraftSuggestionReceipt,checkDraftSuggestionReceipt} from "./draft-suggestion-receipt";
import {verifyDraftBank,matchesCompleteDraftBacking,draftBankReceiptScope} from "./draft-bank-evidence";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
type Session=typeof remixSessions.$inferSelect;
type Clip=typeof remixClips.$inferSelect;
const refusal=(error:string,status=422,code="FITTED_CLIP_REFINEMENT_UNAVAILABLE")=>Response.json({error,code},{status});
const allowed=new Set(["clipTimingMaps","bedTempoStemIds","donorTempoStemIds","instantMixContract","nativeRolePlan","nativeRoleHarmony","draftRefinement","protectedVocalTimingReceipt","protectedVocalTimingReceiptSha256"]);
const byId=<T extends {id:string}>(rows:T[])=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/i.test(x);
function parse(raw:string){try{const x:unknown=JSON.parse(raw);return object(x)?x:null;}catch{return null;}}

function geometry(rows:unknown):string|null{
 if(!Array.isArray(rows))return null;
 const result=[];
 for(const track of rows){
  if(!object(track)||typeof track.id!=="string"||!Array.isArray(track.clips))return null;
  for(const c of track.clips){
   if(!object(c)||typeof c.id!=="string"||typeof c.stemAssetId!=="string")return null;
   result.push([c.id,track.id,c.stemAssetId,c.timelineStartMs,c.durationMs,c.sourceOffsetMs,c.tempoSyncEnabled,c.keySyncEnabled,c.pitchShiftSemitones,c.sourceRate,c.chopStepIndex,c.chopSampleDurationMs]);
  }
 }
 return JSON.stringify(result.sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
}
function extent(c:Clip,map?:PersistedClipTempoMap){
 const prepared=map?.preparedRole;
 return prepared?{start:prepared.timelineStartFrame,end:prepared.timelineStartFrame+prepared.clipFrames}:
  {start:Math.round(c.timelineStartMs*44.1),end:Math.round((c.timelineStartMs+c.durationMs)*44.1)};
}
const overlap=(a:{start:number;end:number},b:{start:number;end:number})=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));

/** Read the same immutable prepared source used by saved preview and export. */
async function readFittedVocalRange(map:PersistedClipTempoMap,stem:typeof stemAssets.$inferSelect,from:number,to:number){
 const p=map.preparedRole,ratio=map.uniformStretchRatio;
 if(!p||!p.taper||!ratio||!stem.checksumSha256||p.renderMode!==undefined&&p.renderMode!=="fused-vocal-v1"&&p.renderMode!=="vocal-intensity-clock-v1"||p.sourceFrames*8>PREPARED_MAX_BYTES||p.preparedFrames*8>PREPARED_MAX_BYTES||
  !Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<=from||to>p.preparedFrames)return null;
 const key=preparedRoleKey(stem.id,stem.checksumSha256,ratio,p.pitchSemitones,p.renderMode,p.sourceFrames,p.preparedFrames,p.warpPoints,p.quietPhraseRotation);
 try{
 const range=await preparedRoleRanges.read({key,sourceFrames:p.sourceFrames,preparedFrames:p.preparedFrames,pitchSemitones:p.pitchSemitones,from,to,prepare:async()=>{
   const bytes=await getStorage().getBuffer(stem.storageKey,Math.max(PREPARED_RAM_BYTES,p.sourceFrames*4+1024*1024));
   if(createHash("sha256").update(bytes).digest("hex")!==stem.checksumSha256)throw Error("Prepared stem checksum mismatch.");
   const decoded=decodeWav16(bytes);
   if(!decoded||decoded.sampleRate!==44100||decoded.channels!==2||decoded.frames!==p.sourceFrames)throw Error("Prepared stem frame clock mismatch.");
   return prepareWholeRoleSource(decoded.samples,ratio,p.pitchSemitones,p.renderMode,p.warpPoints,p.quietPhraseRotation);
 }});
 return range.status===200&&range.samples.length===(to-from)*2?range.samples:null;
 }catch{return null;}
}
type DraftEdgeContextWarning="nearby-vocal-activity"|"context-unverified";
/** Manual moves keep the original quiet-cut requirement and explicit approval.
 * Automatic/signed cleanup additionally needs independent exact context.
 * Never infer a word boundary from local acoustic evidence. */
async function checkPreparedSliceEdges(map:PersistedClipTempoMap,stem:typeof stemAssets.$inferSelect,requireOriginalContext=false):Promise<{warning:DraftEdgeContextWarning|null}|null>{
 const p=map.preparedRole,slice=p?.draftSlice,ratio=map.uniformStretchRatio;
 if(!p||!slice||!ratio||stem.id!==map.stemAssetId||stem.sourceAssetId!==map.sourceAssetId||stem.stemType!=="vocals"||stem.checksumSha256!==map.stemChecksumSha256||!sha(stem.checksumSha256)||
  stem.sampleRate!==44100||stem.channels!==2||stem.format?.toLowerCase()!=="wav"||p.sourceFrames*8>PREPARED_MAX_BYTES||p.preparedFrames*8>PREPARED_MAX_BYTES)return null;
 const edges=[slice.startFrame,slice.startFrame+p.clipFrames].filter(f=>f>0&&f<slice.parentClipFrames),n=DRAFT_EXPOSED_EDGE_CONTEXT_FRAMES,local=529;
 if(requireOriginalContext&&!draftSupportsAutomaticAffineSourceContext(p))return null;
 if(!edges.length)return {warning:null};
 let warning:DraftEdgeContextWarning|null=null;
 const warn=(next:DraftEdgeContextWarning)=>{if(warning!=="nearby-vocal-activity")warning=next;};
 try{
  const bytes=await getStorage().getBuffer(stem.storageKey,Math.max(PREPARED_RAM_BYTES,p.sourceFrames*4+1024*1024));
  if(createHash("sha256").update(bytes).digest("hex")!==stem.checksumSha256)return null;
  const source=decodeWav16(bytes);
  if(!source||source.sampleRate!==44100||source.channels!==2||source.frames!==p.sourceFrames)return null;
  for(const edge of edges){
   if(edge-local<0||edge+local>slice.parentClipFrames)return null;
   const fullContext=edge-n>=0&&edge+n<=p.preparedFrames;
   const radius=fullContext?n:local;
   const samples=await readFittedVocalRange(map,stem,edge-radius,edge+radius);
   if(!samples||!measurePreparedCutQuietness(samples,radius)?.quiet)return null;
   if(fullContext){
    const activity=measureDraftExposedEdgeActivity(samples);
    if(!activity)warn("context-unverified");
    else if(!activity.clear)warn("nearby-vocal-activity");
   }else warn("context-unverified");
   const affineContext=draftSupportsAutomaticAffineSourceContext(p);
   const original=affineContext?Math.round(edge/ratio):null;
   if(original!==null&&original-n>=0&&original+n<=p.sourceFrames){
    const activity=measureDraftExposedEdgeActivity(source.samples.subarray((original-n)*2,(original+n)*2));
    if(!activity)warn("context-unverified");
    else if(!activity.clear)warn("nearby-vocal-activity");
   }else warn("context-unverified");
  }
  return requireOriginalContext&&warning?null:{warning};
 }catch{return null;}
}
async function suggestQuietCut(map:PersistedClipTempoMap,stem:typeof stemAssets.$inferSelect,requestedOffsetMs:number){
 const p=map.preparedRole;if(!p||!p.taper||requestedOffsetMs<100||requestedOffsetMs>map.durationMs-100)return null;
 const base=p.draftSlice?.startFrame??0,center=base+Math.round((map.timelineStartMs+requestedOffsetMs)*44.1)-p.timelineStartFrame,radiusMs=250,margin=11025+530;
 const from=Math.max(base,center-margin),to=Math.min(base+p.clipFrames,center+margin+1);
 const preparedWindow=await readFittedVocalRange(map,stem,from,to);
 return preparedWindow?findQuietPreparedVocalCut({map,requestedOffsetMs,radiusMs,rawWindowStartFrame:from,preparedWindow}):null;
}
/** User-selected small translation, not automatic musical judgement. Caller
 * already acquired the same remix row lock and checked editor+expectedVersion.
 * Create a new editable draft plan and two immutable checkpoints. Never
 * silently inherit old generated absolute geometry or an active envelope. */
export async function refineFittedVocal(tx:Tx,remix:Session,userId:string,clipIds:string[],body:Record<string,unknown>){
 const splitting=body.operation==="split-preview"||body.operation==="split-apply";
 const delta=typeof body.timelineDeltaMs==="number"?body.timelineDeltaMs:Number.NaN,splitOffsetMs=typeof body.splitOffsetMs==="number"?body.splitOffsetMs:Number.NaN;
 if(clipIds.length!==1||(splitting?!Number.isSafeInteger(splitOffsetMs)||splitOffsetMs<100:!Number.isSafeInteger(delta)||Math.abs(delta)<10||Math.abs(delta)>5000))
  return refusal(splitting?"Select one fitted vocal and a cut at least 100ms inside it.":"Select one fitted vocal and an offset between 10 and 5000ms.",400);
 const [latest]=await tx.select().from(remixVersions).where(eq(remixVersions.remixSessionId,remix.id)).orderBy(desc(remixVersions.createdAt)).limit(1);
 const saved=latest&&parse(latest.snapshot),plan=saved?.mashupPlan;
 if(!latest||!object(plan)||!validSavedInitialProtectedVocalTiming(plan)||Object.keys(plan).some(k=>!allowed.has(k))||!Array.isArray(plan.clipTimingMaps))
  return refusal("This generated arrangement needs its full timing and automation recalculated before moving a fitted vocal.");
 const tracks=await tx.select().from(remixTracks).where(eq(remixTracks.remixSessionId,remix.id)).orderBy(asc(remixTracks.sortOrder));
 const clips=tracks.length?await tx.select().from(remixClips).where(inArray(remixClips.remixTrackId,tracks.map(t=>t.id))):[];
 const automation=await tx.select().from(remixAutomationPoints).where(eq(remixAutomationPoints.remixSessionId,remix.id));
 if(automation.length)return refusal("This arrangement has timeline automation. Refit the mix rather than shifting it independently.");
 const before=buildVersionSnapshot({remix,tracks,clips,automation});
 if(!saved||geometry(saved.tracks)===null||geometry(saved.tracks)!==geometry(before.tracks))
  return refusal("Clip geometry differs from its saved timing checkpoint. Save or reopen the fitted arrangement first.");
 const selected=clips.find(c=>c.id===clipIds[0]);
 if(!selected)return refusal("The selected clip is outside this remix.",404);
 if(selected.chopStepIndex!==null||selected.chopSampleDurationMs!==null||!selected.tempoSyncEnabled)
  return refusal("Only an intact fitted vocal can be translated without regenerating the fit.");
 const stemIds=[...new Set(clips.map(c=>c.stemAssetId))];
 let stems=stemIds.length?await tx.select().from(stemAssets).where(inArray(stemAssets.id,stemIds)):[];
 if(stems.length!==stemIds.length||stems.some(s=>s.projectId!==remix.projectId))return refusal("A clip source is outside this project.");
 const sourceIds=[...new Set(stems.map(s=>s.sourceAssetId))];
 // Feedback must bind a current source identity even if original-audio
 // restoration runs independently of the remix lock. Lock source rows first
 // in deterministic order, then re-read and lock exact selected stems.
 const feedback=body.operation==="refine-feedback";
 const sourceQuery=tx.select().from(sourceAssets).where(inArray(sourceAssets.id,sourceIds));
 const sources=feedback?await sourceQuery.orderBy(asc(sourceAssets.id)).for("share"):await sourceQuery;
 if(feedback){
  stems=await tx.select().from(stemAssets).where(inArray(stemAssets.id,stemIds)).orderBy(asc(stemAssets.id)).for("share");
  if(stems.length!==stemIds.length||stems.some(s=>s.projectId!==remix.projectId||!sources.some(o=>o.id===s.sourceAssetId&&o.projectId===remix.projectId)))
   return refusal("A compared audio identity changed. Check the offset again.",409,"REFINEMENT_PREVIEW_STALE");
 }
 const stemById=new Map(stems.map(s=>[s.id,s])),sourceById=new Map(sources.map(s=>[s.id,s]));
 if(stemById.get(selected.stemAssetId)?.stemType!=="vocals")return refusal("The selected fitted clip is not a vocal.");
 const mapById=new Map<string,PersistedClipTempoMap>(),identityById=new Map<string,ClipTempoMapIdentity>();
 for(const raw of plan.clipTimingMaps){
  const map=parsePersistedClipTempoMap(raw);
  if(!map||mapById.has(map.clipId))return refusal("The saved timing bindings are invalid.");
  const clip=clips.find(c=>c.id===map.clipId),stem=clip&&stemById.get(clip.stemAssetId),source=stem&&sourceById.get(stem.sourceAssetId);
  if(!clip||!stem||!source||source.projectId!==remix.projectId||stem.format?.toLowerCase()!=="wav"||stem.channels!==2||!sha(source.checksumSha256)||!sha(stem.checksumSha256))
   return refusal("A fitted map lacks a current verified audio identity.");
  const identity={clipId:clip.id,remixTrackId:clip.remixTrackId,stemAssetId:clip.stemAssetId,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256,
   sourceOffsetMs:clip.sourceOffsetMs,timelineStartMs:clip.timelineStartMs,durationMs:clip.durationMs,sessionTempoBpm:remix.tempoBpm,stemDurationMs:stem.durationSeconds*1000,stemDurationIsRounded:true};
  if(!clipTempoMapMatches(map,identity)||map.preparedRole&&(clip.pitchShiftSemitones!==map.preparedRole.pitchSemitones||!clip.tempoSyncEnabled||clip.sourceRate!==null))
   return refusal("A fitted map no longer matches its current clip.");
  mapById.set(map.clipId,map);identityById.set(map.clipId,identity);
 }
 // A latest map-only checkpoint must not silently revive historical maps or
 // mix contracts in the GET route. Only current bindings are authoritative.
 const prior=await tx.select({snapshot:remixVersions.snapshot}).from(remixVersions).where(eq(remixVersions.remixSessionId,remix.id)).orderBy(desc(remixVersions.createdAt));
 for(const row of prior){
  const p=parse(row.snapshot)?.mashupPlan;if(!object(p))continue;
  if(Array.isArray(p.clipTimingMaps)&&p.clipTimingMaps.some(x=>object(x)&&typeof x.clipId==="string"&&clips.some(c=>c.id===x.clipId)&&!mapById.has(x.clipId)))
   return refusal("An older timing binding is still referenced by the live arrangement.");
  if(plan.instantMixContract===undefined&&p.instantMixContract!==undefined)return refusal("An older mix envelope would become ambiguous.");
 }
 const map=mapById.get(selected.id),identity=identityById.get(selected.id);
 if(!map||!identity)return refusal("The selected vocal has no verified saved timing map.");
 if(splitting){
  if(!map.preparedRole||!map.preparedRole.taper||selected.fadeInMs||selected.fadeOutMs||
    clips.some(c=>!mapById.get(c.id)?.preparedRole)||clips.filter(c=>c.remixTrackId===selected.remixTrackId).length>=MAX_CLIPS_PER_TRACK)
   return refusal("This fitted cut requires a complete prepared arrangement, no extra clip fades, and available clip capacity.");
  const duration=Math.max(...clips.map(c=>extent(c,mapById.get(c.id)).end));
  if(plan.instantMixContract!==undefined){
   const neutral=parseInstantMixContract(plan.instantMixContract);
   if(!neutral||neutral.contract.duckDepth!==0||neutral.contract.sampleRate!==44100||Math.abs(neutral.contract.durationFrames-duration)>1)
    return refusal("The generated mix envelope needs recalculation before splitting this vocal.");
  }
  const preferQuietCut=body.preferQuietCut===true;
  const quietCut=preferQuietCut?await suggestQuietCut(map,stemById.get(selected.stemAssetId)!,splitOffsetMs):null;
  if(preferQuietCut&&!quietCut)return refusal("No verified quiet cut within 250ms of that point. Try another pause or turn off quiet-cut preference to cut at the exact cursor.");
  const actualSplitOffsetMs=quietCut?.offsetMs??splitOffsetMs;
  const rightClipId=randomUUID();
  const result=splitVerifiedPreparedVocalMap({map,before:identity,rightClipId,splitOffsetMs:actualSplitOffsetMs});
  if(!result)return refusal("That cut cannot preserve both parts of the exact prepared vocal.");
  const left={...selected,durationMs:result.left.durationMs};
  const right={...selected,id:rightClipId,timelineStartMs:result.right.timelineStartMs,durationMs:result.right.durationMs,createdAt:new Date(),updatedAt:new Date()};
  const nextClips=clips.flatMap(c=>c.id===selected.id?[left,right]:[c]);
  const normalized=normaliseRemixState(buildVersionSnapshot({remix,tracks,clips:nextClips,automation}));
  if(!normalized||normalized.tracks.some(t=>crossfadeError(t)))return refusal("This cut conflicts with the arrangement.");
  // This is a deliberate new draft, not the original protected ending.
  // Keep its historical receipt in the undo snapshot only, with its original plan.
  const derived:Record<string,unknown>={clipTimingMaps:Array.from(mapById.values()).flatMap(x=>x.clipId===selected.id?[result.left,result.right]:[x]),draftRefinement:{kind:"user-approved-fitted-vocal-split",priorVersionId:latest.id,clipId:selected.id,rightClipId,splitOffsetMs:actualSplitOffsetMs,requestedSplitOffsetMs:splitOffsetMs,preferQuietCut}};
  for(const k of ["bedTempoStemIds","donorTempoStemIds"] as const)if(plan[k]!==undefined){
   if(!Array.isArray(plan[k])||!plan[k].every(id=>typeof id==="string"&&stemById.has(id)))return refusal("Saved stem timing identities are invalid.");
   derived[k]=plan[k];
  }
  if(plan.instantMixContract!==undefined)derived.instantMixContract=plan.instantMixContract;
  const fingerprint=createHash("sha256").update(JSON.stringify({remix,latest:{id:latest.id,snapshot:latest.snapshot},tracks:byId(tracks),clips:byId(clips),stems:byId(stems),sources:byId(sources),operation:"split",splitOffsetMs,actualSplitOffsetMs,preferQuietCut,clipId:selected.id})).digest("hex");
  if(body.operation==="split-preview")return Response.json({fingerprint,expectedVersion:remix.version,clipId:selected.id,splitOffsetMs,actualSplitOffsetMs,preferQuietCut,splitTimelineMs:result.right.timelineStartMs,leftDurationMs:result.left.durationMs,rightDurationMs:result.right.durationMs});
  if(body.approved!==true||body.fingerprint!==fingerprint)return refusal("This fitted cut preview is stale or was not approved.",409,"REFINEMENT_PREVIEW_STALE");
  const stamp=Math.max(Date.now(),latest.createdAt.getTime()+1);
  const [undo]=await tx.insert(remixVersions).values({remixSessionId:remix.id,createdById:userId,name:"Before fitted vocal cut",snapshot:JSON.stringify({...before,mashupPlan:plan}),createdAt:new Date(stamp)}).returning({id:remixVersions.id});
  const [updated]=await tx.update(remixClips).set({durationMs:left.durationMs,updatedAt:new Date()}).where(eq(remixClips.id,selected.id)).returning();
  const [added]=await tx.insert(remixClips).values(right).returning();
  if(!updated||!added)throw Error("Fitted cut clips disappeared inside refinement transaction");
  await tx.update(remixSessions).set({version:remix.version+1,updatedAt:new Date()}).where(eq(remixSessions.id,remix.id));
  const [version]=await tx.insert(remixVersions).values({remixSessionId:remix.id,createdById:userId,name:"Fitted vocal cut",snapshot:JSON.stringify({...buildVersionSnapshot({remix,tracks,clips:clips.flatMap(c=>c.id===selected.id?[updated,added]:[c]),automation}),mashupPlan:derived}),createdAt:new Date(stamp+1)}).returning({id:remixVersions.id});
  return Response.json({version:remix.version+1,undoVersionId:undo!.id,refinedVersionId:version!.id,clips:[{...updated,localTempoMap:result.left},{...added,localTempoMap:result.right}]});
 }
 const maxMove=map.preparedRole?.draftSlice?5000:150;
 if(Math.abs(delta)>maxMove)return refusal("Whole fitted vocals support 150ms refinement. Cut a prepared vocal into a draft slice for a larger placement.");
 const translated=translateVerifiedClipTempoMap({map,before:identity,after:{...identity,timelineStartMs:identity.timelineStartMs+delta},approvedTimelineDeltaMs:delta,maximumApprovedMoveMs:maxMove});
 if(!translated)return refusal("That offset cannot preserve the exact fitted source window.");
 const moved={...selected,timelineStartMs:selected.timelineStartMs+delta};
 const beforeExtent=extent(selected,map),afterExtent=extent(moved,translated);
 const duration=Math.max(...clips.map(c=>extent(c,mapById.get(c.id)).end));
 // Bind attribution to this editor, revision and current exact audio/clip identities.
 const baseReceiptScope=createHash("sha256").update(JSON.stringify({userId,remix,latest:{id:latest.id,snapshot:latest.snapshot},tracks:byId(tracks),clips:byId(clips),stems:byId(stems),sources:byId(sources),clipId:selected.id})).digest("hex");
 const usesSuggestion=body.operation==="refine-suggest"||body.suggestionReceipt!==undefined;
 const witnessJobIds=[...new Set(stems.map(s=>s.separationJobId))];
 const witnessJobs=usesSuggestion?await tx.select().from(processingJobs).where(inArray(processingJobs.id,witnessJobIds)):[];
 const witnessStems=usesSuggestion?await tx.select().from(stemAssets).where(inArray(stemAssets.separationJobId,witnessJobIds)):[];
 const receiptScope=draftBankReceiptScope(baseReceiptScope,witnessJobs,witnessStems);
 if(body.operation==="refine-suggest"){
  const p=map.preparedRole,r=translated.preparedRole,vocal=stemById.get(selected.stemAssetId)!;
  if(!p?.draftSlice||!draftSupportsAutomaticAffineSourceContext(p)||!p.taper||!r||!map.uniformStretchRatio||!(await checkPreparedSliceEdges(map,vocal,true)))return refusal("A verified quiet, untransposed fitted slice is required for suggestions. You can still check a manual draft offset.");
  const touching=clips.filter(c=>c.id!==selected.id&&stemById.get(c.stemAssetId)?.stemType!=="vocals"&&overlap(afterExtent,extent(c,mapById.get(c.id)))>0);
  if(!touching.length||touching.filter(c=>stemById.get(c.stemAssetId)?.stemType==="drums").length!==1)return refusal("The draft must be on one complete, independently verified backing pass.");
  const drumClip=touching.find(c=>stemById.get(c.stemAssetId)?.stemType==="drums")!,drumStem=stemById.get(drumClip.stemAssetId)!,drumMap=mapById.get(drumClip.id),bp=drumMap?.preparedRole,leadSource=sourceById.get(drumStem.sourceAssetId),donorSource=sourceById.get(vocal.sourceAssetId);
  if(!bp||!leadSource||!donorSource||leadSource.id===donorSource.id||bp.draftSlice||bp.renderMode!==undefined||bp.warpPoints!==undefined||bp.pitchSemitones!==0||bp.sourceFrames!==bp.preparedFrames||drumMap?.uniformStretchRatio!==1||drumMap.sourceOffsetMs!==0||
   touching.some(c=>{const sm=stemById.get(c.stemAssetId)!,m=mapById.get(c.id),z=m?.preparedRole;return sm.sourceAssetId!==leadSource.id||sm.separationJobId!==drumStem.separationJobId||!z||z.draftSlice||z.renderMode!==undefined||z.warpPoints!==undefined||z.taper!==bp.taper||z.pitchSemitones!==0||z.sourceFrames!==bp.sourceFrames||z.preparedFrames!==bp.preparedFrames||z.timelineStartFrame!==bp.timelineStartFrame||z.clipFrames!==bp.clipFrames||m?.uniformStretchRatio!==1||m.sourceOffsetMs!==0;}))return refusal("The backing stems do not share one exact original clock.");
  const leadBank=verifyDraftBank(witnessJobs.find(j=>j.id===drumStem.separationJobId),witnessStems,remix.projectId,leadSource.id);
  const donorBank=verifyDraftBank(witnessJobs.find(j=>j.id===vocal.separationJobId),witnessStems,remix.projectId,donorSource.id);
  if(!leadBank||!donorBank||leadBank.drum.id!==drumStem.id||donorBank.vocal.id!==vocal.id||
    !matchesCompleteDraftBacking(leadBank,touching.map(c=>stemById.get(c.stemAssetId)!)))return refusal("The exact complete source separation banks could not be verified.");
  const donorDrum=donorBank.drum;
  const otherVocalIntervals=clips.filter(c=>c.id!==selected.id&&stemById.get(c.stemAssetId)?.stemType==="vocals").map(c=>{const x=extent(c,mapById.get(c.id));return {startFrame:x.start,endFrame:x.end};});
  const suggestion=await suggestPreparedDraftPhase({leadSource,leadDrum:drumStem,leadFrames:bp.sourceFrames,donorSource,donorDrum,vocal,donorFrames:p.sourceFrames,ratio:map.uniformStretchRatio,preparedFrames:p.preparedFrames,clipStartFrame:r.timelineStartFrame,clipFrames:p.clipFrames,parentStartFrame:p.draftSlice.startFrame,backingStartFrame:bp.timelineStartFrame,backingSourceOffsetFrame:0,backingFrames:bp.clipFrames,targetFrames:duration,otherVocalIntervals,readPrepared:(from,to)=>readFittedVocalRange(map,vocal,from,to)});
  if(!suggestion)return refusal("Independent rhythmic evidence did not justify a small cleanup. Your rough placement remains unchanged.");
  const suggestedDeltaMs=delta+suggestion.deltaMs;
  if(Math.abs(suggestedDeltaMs)<10||Math.abs(suggestedDeltaMs)>maxMove)return refusal("The suggested timing would exceed the supported placement range.");
  const finalMap=translateVerifiedClipTempoMap({map,before:identity,after:{...identity,timelineStartMs:identity.timelineStartMs+suggestedDeltaMs},approvedTimelineDeltaMs:suggestedDeltaMs,maximumApprovedMoveMs:maxMove}),final=finalMap?.preparedRole;
  if(!final||Math.abs(final.timelineStartFrame-suggestion.proposedStartFrame)>1||final.timelineStartFrame<0||
   Math.max(final.timelineStartFrame+final.clipFrames,...clips.filter(c=>c.id!==selected.id).map(c=>extent(c,mapById.get(c.id)).end))!==duration||
   otherVocalIntervals.some(x=>overlap({start:final.timelineStartFrame,end:final.timelineStartFrame+final.clipFrames},{start:x.startFrame,end:x.endFrame})>overlap(beforeExtent,{start:x.startFrame,end:x.endFrame})))return refusal("The proposed cleanup would conflict with your existing arrangement.");
  const suggestionReceipt=issueDraftSuggestionReceipt(receiptScope,delta,suggestion.deltaMs,suggestion);
  if(!suggestionReceipt)return refusal("The suggested offset is outside the supported approval range.");
  return Response.json({expectedVersion:remix.version,clipId:selected.id,roughDeltaMs:delta,suggestedDeltaMs,correctionMs:suggestion.deltaMs,proof:suggestion.proof,leadWitness:suggestion.leadWitness,donorWitness:suggestion.donorWitness,suggestionReceipt});
 }
 const newDuration=Math.max(afterExtent.end,...clips.filter(c=>c.id!==selected.id).map(c=>extent(c,mapById.get(c.id)).end));
 if(afterExtent.start<0||duration!==newDuration||afterExtent.end-afterExtent.start!==beforeExtent.end-beforeExtent.start)
  return refusal("That offset changes the complete arrangement duration or source extent.");
 for(const c of clips){
  if(c.id===selected.id||stemById.get(c.stemAssetId)?.stemType!=="vocals")continue;
  const other=extent(c,mapById.get(c.id));
  if(overlap(afterExtent,other)>overlap(beforeExtent,other))return refusal("That offset introduces or increases vocal overlap.");
 }
 if(plan.instantMixContract!==undefined){
  const neutral=parseInstantMixContract(plan.instantMixContract);
  if(!neutral||neutral.contract.duckDepth!==0||neutral.contract.sampleRate!==44100||Math.abs(neutral.contract.durationFrames-duration)>1)
   return refusal("The generated mix envelope needs recalculation before moving this vocal.");
 }
 const edgeCheck=map.preparedRole?.draftSlice?await checkPreparedSliceEdges(map,stemById.get(selected.stemAssetId)!,body.suggestionReceipt!==undefined):{warning:null};
 if(!edgeCheck)return refusal("The fitted cut has audible audio or unverified required context at an exposed boundary. Move the cut into a confirmed quiet pause first.");
 const edgeContextWarning=edgeCheck.warning;
 const maps=Array.from(mapById.values()).map(x=>x.clipId===selected.id?translated:x);
 const acceptedSuggestion=body.suggestionReceipt===undefined?null:checkDraftSuggestionReceipt(body.suggestionReceipt,receiptScope,delta);
 if(body.suggestionReceipt!==undefined&&!acceptedSuggestion)return refusal("This cleanup suggestion expired or changed. Check the offset again manually.",409,"REFINEMENT_SUGGESTION_STALE");
 // Manual refinement starts a separate draft; the historical protected
 // ending and its exact original plan remain available in the undo snapshot.
 const derived:Record<string,unknown>={clipTimingMaps:maps,draftRefinement:{kind:"user-approved-vocal-offset",priorVersionId:latest.id,clipId:selected.id,timelineDeltaMs:delta,...(edgeContextWarning?{edgeContextWarning}:{}),...(acceptedSuggestion?{acceptedSuggestion}:{})}};
 for(const k of ["bedTempoStemIds","donorTempoStemIds"] as const){
  if(plan[k]!==undefined){
   if(!Array.isArray(plan[k])||!plan[k].every(id=>typeof id==="string"&&stemById.has(id)))return refusal("Saved stem timing identities are invalid.");
   derived[k]=plan[k];
  }
 }
 if(plan.instantMixContract!==undefined)derived.instantMixContract=plan.instantMixContract;
 const after=buildVersionSnapshot({remix,tracks,clips:clips.map(c=>c.id===selected.id?moved:c),automation});
 const normalized=normaliseRemixState(after);
 if(!normalized||normalized.tracks.some(t=>crossfadeError(t)))return refusal("This offset conflicts with the arrangement.");
 const fingerprint=createHash("sha256").update(JSON.stringify({remix,latest:{id:latest.id,snapshot:latest.snapshot},tracks:byId(tracks),clips:byId(clips),stems:byId(stems),sources:byId(sources),delta,clipId:selected.id,...(edgeContextWarning?{edgeContextWarning}:{}),...(acceptedSuggestion?{suggestionReceipt:body.suggestionReceipt}:{})})).digest("hex");
 if(body.operation==="refine-preview")return Response.json({fingerprint,expectedVersion:remix.version,clipId:selected.id,oldStartMs:selected.timelineStartMs,newStartMs:moved.timelineStartMs,durationMs:selected.durationMs,timelineDeltaMs:delta,previewLocalTempoMap:translated,...(edgeContextWarning?{edgeContextWarning}:{})});
 if(body.operation==="refine-feedback"){
  // The separate owner-only preference endpoint is the sole caller. Repeat
  // the entire checked-offset validation above, never use client identities.
  if(remix.ownerId!==userId||body.fingerprint!==fingerprint)return refusal("This comparison is no longer current.",409,"REFINEMENT_PREVIEW_STALE");
  const selectedTrack=tracks.find(t=>t.id===selected.remixTrackId);
  if(!selectedTrack||selectedTrack.muted||selectedTrack.volume<=0||selected.gain<=0||remix.masterVolume<=0||
   tracks.some(t=>t.solo)&&!selectedTrack.solo)return refusal("Unmute the selected vocal before comparing its placements.",422,"DRAFT_PREFERENCE_INAUDIBLE");
  const cue=body.auditionStartMs;
  if(!map.preparedRole||!translated.preparedRole||typeof cue!=="number"||!checkedVocalComparisonWindow(cue,beforeExtent,afterExtent,remix.loopStartMs,remix.loopEndMs)||
    body.originalAuditionStartMs!==cue||body.offsetAuditionStartMs!==cue||
    !["original","offset","neither"].includes(String(body.preference))||
    body.reason!==null&&!["timing-pocket","breathing-phrasing","ending","other"].includes(String(body.reason)))
   return refusal("Both selected vocal placements must be in the same-cue audition window. Check the playhead or saved loop and choose a structured preference.",400,"DRAFT_PREFERENCE_INVALID");
  const hash=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
  const [savedPreference]=await tx.insert(vocalDraftPreferences).values({
   ownerId:userId,projectId:remix.projectId,remixSessionId:remix.id,remixVersionId:latest.id,arrangementVersion:remix.version,clipId:selected.id,
   sourceAssetId:identity.sourceAssetId,stemAssetId:identity.stemAssetId,sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:identity.stemChecksumSha256,
   proposalFingerprint:fingerprint,originalMapSha256:hash(map),candidateMapSha256:hash(translated),oldStartMs:selected.timelineStartMs,newStartMs:moved.timelineStartMs,durationMs:selected.durationMs,
   auditionStartMs:cue,preference:String(body.preference),reason:body.reason===null?null:String(body.reason),
  }).onConflictDoUpdate({
   target:[vocalDraftPreferences.ownerId,vocalDraftPreferences.remixSessionId,vocalDraftPreferences.proposalFingerprint,vocalDraftPreferences.auditionStartMs],
   set:{preference:String(body.preference),reason:body.reason===null?null:String(body.reason),updatedAt:new Date()},
  }).returning();
  return Response.json({preference:savedPreference});
 }
 if(body.approved!==true||body.fingerprint!==fingerprint)return refusal("This refinement preview is stale or was not approved.",409,"REFINEMENT_PREVIEW_STALE");
 const stamp=Math.max(Date.now(),latest.createdAt.getTime()+1);
 const [undo]=await tx.insert(remixVersions).values({remixSessionId:remix.id,createdById:userId,name:"Before vocal refinement",snapshot:JSON.stringify({...before,mashupPlan:plan}),createdAt:new Date(stamp)}).returning({id:remixVersions.id});
 const [updated]=await tx.update(remixClips).set({timelineStartMs:moved.timelineStartMs,updatedAt:new Date()}).where(eq(remixClips.id,selected.id)).returning();
 if(!updated)throw Error("Fitted clip disappeared inside refinement transaction");
 await tx.update(remixSessions).set({version:remix.version+1,updatedAt:new Date()}).where(eq(remixSessions.id,remix.id));
 const [version]=await tx.insert(remixVersions).values({remixSessionId:remix.id,createdById:userId,name:"Vocal refinement "+(delta<0?"−":"+")+Math.abs(delta)+" ms",snapshot:JSON.stringify({...buildVersionSnapshot({remix,tracks,clips:clips.map(c=>c.id===selected.id?updated:c),automation}),mashupPlan:derived}),createdAt:new Date(stamp+1)}).returning({id:remixVersions.id});
 return Response.json({version:remix.version+1,undoVersionId:undo!.id,refinedVersionId:version!.id,clip:{...updated,localTempoMap:translated}});
}
