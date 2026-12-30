import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {SpectralQuarter,SpectralChannelQuarter} from "./protected-spectral-clock-geometry";
import type {measureFusedBassLevels} from "./native-fused-bass-evidence";
import type {verifyPreparedMelodicGroupPitch} from "./native-melodic-group-harmony";
import type {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";
import type {InstrumentTransferSummary} from "./native-instrument-rate";
export const FUSED_INSTRUMENT_SPECTRAL_MODE="fused-instrument-spectral-v1" as const;
export function fusedInstrumentSpectralEligible(ratio:number,pitch:number){const effective=ratio*2**(pitch/12);return Number.isFinite(ratio)&&ratio>=.75&&ratio<=1.33&&Number.isInteger(pitch)&&pitch!==0&&Math.abs(pitch)<=4&&effective>=.85&&effective<=1.2;}
type Support=NonNullable<ReturnType<typeof measureRenderedInstrumentSupport>>;
type Levels=NonNullable<ReturnType<typeof measureFusedBassLevels>>;
type Pitch=ReturnType<typeof verifyPreparedMelodicGroupPitch>;
export type NativeInstrumentSpectralProof={version:typeof FUSED_INSTRUMENT_SPECTRAL_MODE;sourceChecksum:string;stemChecksum:string;sourceFrames:number;preparedFrames:number;ratio:number;pitchSemitones:number;entryFrame:number;gapFrames:number;spectra:SpectralQuarter[];levels:Levels;pitch:Pitch;transfer:InstrumentTransferSummary;before:Support;after:Support;};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const unit=(v:unknown):v is number=>finite(v)&&v>=0&&v<=1+1e-8;
const count=(v:unknown,min=0)=>finite(v)&&Number.isInteger(v)&&v>=min;
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
const same=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const sha=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
function stable(q:SpectralChannelQuarter,min:number){
 if(!q||!count(q.checked))return false;
 if(!q.checked)return min===0&&[q.beforeCosineP10,q.afterCosineP10,q.beforePeakShareP10,q.afterPeakShareP10].every(x=>x===null);
 if(![q.beforeCosineP10,q.afterCosineP10,q.beforePeakShareP10,q.afterPeakShareP10].every(unit))return false;
 // Small channel samples cannot establish a win; veto a substantial regression
 // even if the combined spectrum suggests improvement.
 if(q.checked<min)return min===0;
 return q.afterCosineP10!>=.9&&q.afterPeakShareP10!>=.8&&q.afterCosineP10!>=q.beforeCosineP10!-.03&&q.afterPeakShareP10!>=q.beforePeakShareP10!-.03;
}
export function instrumentSpectraAccepted(q:SpectralQuarter[]){
 if(!Array.isArray(q)||q.length!==4||q.some(x=>!stable(x,6)||!Array.isArray(x.channels)||x.channels.length!==2||x.channels.some(c=>!stable(c,0))))return false;
 return q.filter(x=>x.afterCosineP10!-x.beforeCosineP10!>=.08&&x.afterPeakShareP10!-x.beforePeakShareP10!>=.08).length>=2;
}
export function instrumentSpectralTransferAccepted(t:InstrumentTransferSummary){
 return !!t&&count(t.matched,12)&&count(t.heldout,6)&&t.heldout<t.matched&&[t.beforeMedianMs,t.afterMedianMs,t.beforeP90Ms,t.afterP90Ms].every(x=>finite(x)&&x>=0&&x<=500)&&
 unit(t.beforeCorrelation)&&unit(t.afterCorrelation)&&t.afterCorrelation>=t.beforeCorrelation+.025&&t.afterMedianMs<=15&&t.afterMedianMs<=t.beforeMedianMs+5&&t.afterP90Ms<=30&&t.afterP90Ms<=t.beforeP90Ms+10;
}
function levelsAccepted(q:Levels){
 if(!Array.isArray(q)||q.length!==4||q.some(x=>!x||!count(x.active,20)||!finite(x.activeMedianDb)||Math.abs(x.activeMedianDb)>1||!finite(x.activeP90AbsDb)||x.activeP90AbsDb<0||x.activeP90AbsDb>1.75||!count(x.quiet)||x.quiet>0&&(!finite(x.quietSourceP90Db)||!finite(x.quietPreparedP90Db)||x.quietPreparedP90Db>-45||x.quiet>=3&&x.quietSourceP90Db>=-75&&x.quietPreparedP90Db-x.quietSourceP90Db>3)))return false;
 const offsets=q.map(x=>x.activeMedianDb!);return Math.max(...offsets)-Math.min(...offsets)<=.45;
}
function pitchAccepted(p:Pitch){return !!p&&p.verified===true&&Array.isArray(p.quarters)&&p.quarters.length===4&&p.quarters.every(q=>q&&count(q.n,40)&&count(q.eligible,q.n)&&q.n>=q.eligible*.7&&unit(q.exact)&&q.exact>=.9&&unit(q.medianSimilarity)&&q.medianSimilarity>=.9);}
function harmonicAccepted(a:Support,b:Support){
 if(!a||!b||!finite(a.activeMs)||!finite(b.activeMs)||a.activeMs<=0||b.activeMs<a.activeMs*.95)return false;
 return (["bass","vocal"] as const).every(k=>{const x=a[k],y=b[k];return !!x&&!!y&&[x.first,x.second,x.mean,y.first,y.second,y.mean].every(unit)&&[x.firstMs,x.secondMs,y.firstMs,y.secondMs].every(v=>finite(v)&&v>=4000)&&y.firstMs>=x.firstMs*.95&&y.secondMs>=x.secondMs*.95&&y.first>=x.first-.025&&y.second>=x.second-.025&&y.mean>=x.mean-.015;});
}
export function instrumentSpectralEvidenceAccepted(p:NativeInstrumentSpectralProof){
 return !!p&&instrumentSpectraAccepted(p.spectra)&&instrumentSpectralTransferAccepted(p.transfer)&&levelsAccepted(p.levels)&&pitchAccepted(p.pitch)&&harmonicAccepted(p.before,p.after);
}
export function validateNativeInstrumentSpectralPlan(plan:NativeRoleClockPlan){
 const p=plan.nativeInstrumentSpectral,modes=plan.roles.filter(r=>r.renderMode===FUSED_INSTRUMENT_SPECTRAL_MODE);if(!p)return modes.length===0;
 const r=modes[0],pocket=plan.nativeInstrumentPocket;
 return modes.length===1&&!!r&&!!pocket&&r.role==="other"&&!r.native&&p.version===FUSED_INSTRUMENT_SPECTRAL_MODE&&fusedInstrumentSpectralEligible(r.durationRatio,r.pitchSemitones)&&sha(p.sourceChecksum)&&sha(p.stemChecksum)&&r.sourceChecksumSha256===p.sourceChecksum&&r.stemChecksumSha256===p.stemChecksum&&p.sourceFrames===r.preparedSourceFrames&&p.sourceFrames>=44100*45&&p.sourceFrames<=44100*300&&p.preparedFrames===r.preparedOutputFrames&&p.preparedFrames===Math.round(p.sourceFrames*p.ratio)&&p.ratio===r.durationRatio&&p.pitchSemitones===r.pitchSemitones&&p.entryFrame===r.entryFrame&&p.gapFrames===(r.restartGapFrames??0)&&!r.warpPoints&&!r.quietPhraseRotation&&same(p.before,pocket.after)&&instrumentSpectralEvidenceAccepted(p);
}
