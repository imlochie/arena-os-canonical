/** Stable output-law marker for a newly verified single-source Session handoff.
 * Initial role geometry is provenance, not eligibility to keep this mix law
 * after later user edits. Browser-safe: fingerprint verification is done by
 * server/worker using SHA256 of canonical JSON returned here. */
const roles=["vocals","drums","bass","other"] as const;
export type SessionPeakRole=typeof roles[number];
export const SESSION_PEAK_MIX_RATE=44100;
export const SESSION_PEAK_MIX_CEILING=.98;
type InitialRole={role:SessionPeakRole;stemAssetId:string;stemChecksumSha256:string;sourceFrames:number;remixTrackId:string;clipId:string;timelineStartFrame:0;sourceOffsetFrame:0;clipFrames:number;durationMs:number;initialTrackVolume:number;initialPan:0;initialClipGain:1};
export type SessionPeakMixContract={
 version:1;panLaw:"webaudio-stereo-panner-v1";peakLaw:"session-output-peak-v1";sampleRate:44100;channels:2;ceiling:.98;
 sourceAssetId:string;sourceChecksumSha256:string;separationJobId:string;sourceFrames:number;initialRoles:InitialRole[];initialMasterVolume:1;
};
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const inRange=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const int=(v:unknown,min:number,max:number):v is number=>inRange(v,min,max)&&Number.isSafeInteger(v);
const exactKeys=(r:Record<string,unknown>,keys:readonly string[])=>Object.keys(r).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(r,k));
const CONTRACT_KEYS=["version","panLaw","peakLaw","sampleRate","channels","ceiling","sourceAssetId","sourceChecksumSha256","separationJobId","sourceFrames","initialRoles","initialMasterVolume"] as const;
const ROLE_KEYS=["role","stemAssetId","stemChecksumSha256","sourceFrames","remixTrackId","clipId","timelineStartFrame","sourceOffsetFrame","clipFrames","durationMs","initialTrackVolume","initialPan","initialClipGain"] as const;
export function parseSessionPeakMixContract(value:unknown):SessionPeakMixContract|null{
 const r=record(value);
 if(!r||!exactKeys(r,CONTRACT_KEYS)||r.version!==1||r.panLaw!=="webaudio-stereo-panner-v1"||r.peakLaw!=="session-output-peak-v1"||r.sampleRate!==44100||r.channels!==2||r.ceiling!==.98||
  !uuid(r.sourceAssetId)||!sha(r.sourceChecksumSha256)||!uuid(r.separationJobId)||!int(r.sourceFrames,1,44100*900)||!Array.isArray(r.initialRoles)||r.initialRoles.length!==4||r.initialMasterVolume!==1)return null;
 const initialRoles:InitialRole[]=[];
 for(const [i,value] of r.initialRoles.entries()){
  const a=record(value);
  if(!a||!exactKeys(a,ROLE_KEYS)||a.role!==roles[i]||!uuid(a.stemAssetId)||!sha(a.stemChecksumSha256)||a.sourceFrames!==r.sourceFrames||!uuid(a.remixTrackId)||!uuid(a.clipId)||
   a.timelineStartFrame!==0||a.sourceOffsetFrame!==0||a.clipFrames!==r.sourceFrames||a.durationMs!==Math.round(r.sourceFrames/44.1)||!int(a.durationMs,1,900000)||!inRange(a.initialTrackVolume,0,2)||a.initialPan!==0||a.initialClipGain!==1)return null;
  initialRoles.push({role:roles[i]!,stemAssetId:a.stemAssetId,stemChecksumSha256:a.stemChecksumSha256,sourceFrames:r.sourceFrames,remixTrackId:a.remixTrackId,clipId:a.clipId,timelineStartFrame:0,sourceOffsetFrame:0,clipFrames:r.sourceFrames,durationMs:a.durationMs,initialTrackVolume:a.initialTrackVolume,initialPan:0,initialClipGain:1});
 }
 if(["stemAssetId","remixTrackId","clipId"].some(k=>new Set(initialRoles.map(a=>a[k as "stemAssetId"|"remixTrackId"|"clipId"])).size!==4))return null;
 return {version:1,panLaw:"webaudio-stereo-panner-v1",peakLaw:"session-output-peak-v1",sampleRate:44100,channels:2,ceiling:.98,sourceAssetId:r.sourceAssetId,sourceChecksumSha256:r.sourceChecksumSha256,separationJobId:r.separationJobId,sourceFrames:r.sourceFrames,initialRoles,initialMasterVolume:1};
}
export type SessionPeakMixMarker={status:"absent"}|{status:"invalid"}|{status:"valid";contract:SessionPeakMixContract;sha256:string;canonical:string};
/** A half-present or contradictory marker is an invalid snapshot, never a
 * legacy fallback. Callers verify canonical SHA256 before using it. */
export function readSessionPeakMixContract(plan:unknown):SessionPeakMixMarker{
 const r=record(plan);
 if(!r||r.sessionPeakMixContract===undefined&&r.sessionPeakMixContractSha256===undefined)return {status:"absent"};
 if(!sha(r.sessionPeakMixContractSha256)||["instantMixContract","nativeSourceReconstruction","clipTimingMaps","nativeRolePlan","requiredKeptLeadClipIds","requiredSelectedVocalQuietClipIds","selectedVocalQuietReplay","selectedVocalQuietReplaySha256","structuralVocalOutroSha256","structuredBassPreparationSha256"].some(k=>r[k]!==undefined))return {status:"invalid"};
 const contract=parseSessionPeakMixContract(r.sessionPeakMixContract);
 return contract?{status:"valid",contract,sha256:r.sessionPeakMixContractSha256,canonical:JSON.stringify(contract)}:{status:"invalid"};
}
function emptyInserts(v:unknown){
 if(v===undefined||v===null)return true;
 if(typeof v==="string"){try{return emptyInserts(JSON.parse(v));}catch{return false;}}
 if(Array.isArray(v))return v.length===0;
 const r=record(v);return r?.format==="waveyard-inserts-v1"&&Array.isArray(r.inserts)&&r.inserts.length===0;
}
function rawClip(c:Record<string,unknown>){
 return uuid(c.id)&&uuid(c.stemAssetId)&&int(c.timelineStartMs,0,900000)&&int(c.durationMs,1,900000)&&int(c.sourceOffsetMs,0,900000)&&inRange(c.gain,0,2)&&
  (c.fadeInMs===undefined||c.fadeInMs===0)&&(c.fadeOutMs===undefined||c.fadeOutMs===0)&&!c.tempoSyncEnabled&&!c.keySyncEnabled&&
  (c.pitchShiftSemitones===undefined||c.pitchShiftSemitones===null||c.pitchShiftSemitones===0)&&(c.sourceRate===undefined||c.sourceRate===null||c.sourceRate===1)&&
  c.localTempoMap==null&&c.chopStepIndex==null&&c.chopSampleDurationMs==null;
}
/** Exact source duration for one unchanged original full clip. Static gain
 * changes do not alter its frame geometry. Others use normal edited geometry. */
export function sessionPeakInitialFrameExtent(contract:SessionPeakMixContract,track:unknown,clip:unknown){
 const t=record(track),c=record(clip);
 if(!t||!c||!rawClip(c))return null;
 const role=contract.initialRoles.find(r=>r.remixTrackId===t.id&&r.clipId===c.id&&r.stemAssetId===c.stemAssetId&&r.stemAssetId===t.stemAssetId);
 if(!role||c.timelineStartMs!==0||c.sourceOffsetMs!==0||c.durationMs!==role.durationMs)return null;
 return {timelineStartFrame:0,sourceOffsetFrame:0,clipFrames:role.clipFrames,sourceFrames:role.sourceFrames};
}
export type SessionPeakMixSupport={supported:boolean;initialSourceExact:boolean;reason:string|null};
/** Static raw stereo state is the measured v1 scope. Editing remains possible,
 * but unverified automation/inserts/transforms cannot be previewed/exported
 * under a misleading substitute output law. Source metadata/bytes are checked
 * independently by server/worker before use. */
export function sessionPeakMixSupport(contract:SessionPeakMixContract,state:unknown):SessionPeakMixSupport{
 const s=record(state),unsupported=(reason:string):SessionPeakMixSupport=>({supported:false,initialSourceExact:false,reason});
 if(!s||!inRange(s.masterVolume,0,2)||!Array.isArray(s.tracks))return unsupported("The saved protected Session mix is invalid.");
 if(!emptyInserts(s.masterInserts))return unsupported("Protected Session mix preview/export does not yet verify master inserts.");
 if(s.automation!==undefined&&(!Array.isArray(s.automation)||s.automation.some(v=>{const a=record(v);return !a||!Array.isArray(a.points)||a.points.length>0;})))return unsupported("Protected Session mix preview/export does not yet verify gain or pan automation. Save your edits or restore a static version.");
 let count=0,exact=0;const seenTracks=new Set<string>(),seenClips=new Set<string>();
 for(const value of s.tracks){
  const t=record(value);
  if(!t||!uuid(t.id)||seenTracks.has(t.id)||!uuid(t.stemAssetId)||!inRange(t.volume,0,2)||!inRange(t.pan,-1,1)||!Array.isArray(t.clips)||t.phaseInverted===true||!emptyInserts(t.inserts))return unsupported("Protected Session mix preview/export does not yet verify track inserts or phase inversion.");
  seenTracks.add(t.id);
  for(const cv of t.clips){
   const c=record(cv);
   if(!c||!rawClip(c)||typeof c.id!=="string"||seenClips.has(c.id))return unsupported("Protected Session mix preview/export currently supports static raw clips, without fades or timing/pitch transforms.");
   seenClips.add(c.id);count++;
   if(sessionPeakInitialFrameExtent(contract,t,c))exact++;
  }
 }
 return {supported:true,initialSourceExact:s.tracks.length===4&&count===4&&exact===4,reason:null};
}
/** A referenced original role ID must still denote the same bank and source.
 * Removed roles do not disable the versioned mix law. */
export function sessionPeakInitialBankBindingsMatch(contract:SessionPeakMixContract,stems:readonly unknown[],sources:readonly unknown[]){
 for(const role of contract.initialRoles){
  const row=stems.map(record).find(s=>s?.id===role.stemAssetId);
  if(!row)continue;
  const src=sources.map(record).find(s=>s?.id===contract.sourceAssetId);
  if(!src||src.checksumSha256!==contract.sourceChecksumSha256||src.projectId!==row.projectId||row.sourceAssetId!==contract.sourceAssetId||
   row.separationJobId!==contract.separationJobId||row.stemType!==role.role||row.checksumSha256!==role.stemChecksumSha256||row.sampleRate!==44100||row.channels!==2||
   row.format!=="wav"||row.codec!=="pcm_s16le"||row.fileSizeBytes!==44+role.sourceFrames*4)return false;
 }
 return true;
}
