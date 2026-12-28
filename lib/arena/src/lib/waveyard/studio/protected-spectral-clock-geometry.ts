import type {NativeRoleClockPlan} from "./native-lead-role-clock";
export const PROTECTED_SPECTRAL_CLOCK_MODE="protected-spectral-clock-v1" as const;
export function protectedSpectralClockEligible(ratio:number,pitch:number){return Number.isFinite(ratio)&&ratio>=.85&&ratio<=1.2&&ratio!==1&&pitch===0;}
export type SpectralChannelQuarter={checked:number;beforeCosineP10:number|null;afterCosineP10:number|null;beforePeakShareP10:number|null;afterPeakShareP10:number|null};
export type SpectralQuarter=SpectralChannelQuarter&{channels:[SpectralChannelQuarter,SpectralChannelQuarter]};
export type ProtectedAttackQuarter={checked:number;lostBefore:number;lostAfter:number;beforeTimingP90Ms:number;afterTimingP90Ms:number;peakErrorP90Db:number};
export type SpectralLaneProof={spectra:SpectralQuarter[];attacks:ProtectedAttackQuarter[]};
export type ProtectedSpectralGroupProof={
 version:typeof PROTECTED_SPECTRAL_CLOCK_MODE;
 sourceId:string;sourceChecksumSha256:string;bassChecksumSha256:string;otherChecksumSha256:string;
 sourceFrames:number;preparedFrames:number;ratio:number;
 bass:SpectralLaneProof;other:SpectralLaneProof;
};
const sha=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const unit=(v:number)=>Number.isFinite(v)&&v>=0&&v<=1;
const count=(v:number,min=0)=>Number.isSafeInteger(v)&&v>=min;
function stableSpectrumAccepted(q:SpectralChannelQuarter|undefined,optional=false){
 if(!q||!count(q.checked))return false;
 if(optional&&q.checked===0)return [q.beforeCosineP10,q.afterCosineP10,q.beforePeakShareP10,q.afterPeakShareP10].every(x=>x===null);
 return count(q.checked,6)&&[q.beforeCosineP10,q.afterCosineP10,q.beforePeakShareP10,q.afterPeakShareP10].every(x=>typeof x==="number"&&unit(x))&&q.afterCosineP10!>=.9&&q.afterPeakShareP10!>=.85&&q.afterCosineP10!>=q.beforeCosineP10!-.05&&q.afterPeakShareP10!>=q.beforePeakShareP10!-.05;
}
export function spectralLaneProofAccepted(proof:SpectralLaneProof|undefined):boolean{
 if(!proof||!Array.isArray(proof.spectra)||proof.spectra.length!==4||!Array.isArray(proof.attacks)||proof.attacks.length!==4)return false;
 return proof.spectra.every(q=>stableSpectrumAccepted(q)&&Array.isArray(q.channels)&&q.channels.length===2&&q.channels.every(c=>stableSpectrumAccepted(c,true)))
  &&proof.attacks.every(q=>!!q&&count(q.checked,6)&&count(q.lostBefore)&&q.lostBefore<=q.checked&&q.lostAfter===0&&Number.isFinite(q.beforeTimingP90Ms)&&q.beforeTimingP90Ms>=0&&Number.isFinite(q.afterTimingP90Ms)&&q.afterTimingP90Ms>=0&&q.afterTimingP90Ms<=3&&Number.isFinite(q.peakErrorP90Db)&&q.peakErrorP90Db>=0&&q.peakErrorP90Db<=1.5);
}
function completePitch(p:unknown){const x=p as {verified?:boolean;quarters?:Array<{n:number;eligible:number;exact:number;medianSimilarity:number}>}|undefined;return !!x&&x.verified===true&&Array.isArray(x.quarters)&&x.quarters.length===4&&x.quarters.every(q=>q&&count(q.n,40)&&count(q.eligible,q.n)&&q.n>=.7*q.eligible&&unit(q.exact)&&q.exact>=.75&&Number.isFinite(q.medianSimilarity)&&q.medianSimilarity>=.8&&q.medianSimilarity<=1+1e-6);}
function completePairedAttacks(value:unknown){const xs=value as Array<{matched:number;active:number;coverage:number;medianRelativeMs:number;p90RelativeMs:number;p90BassMs:number;p90DrumsMs:number}>;return Array.isArray(xs)&&xs.length===4&&xs.every(q=>q&&count(q.matched,8)&&count(q.active,q.matched)&&unit(q.coverage)&&q.coverage>=.65&&Math.abs(q.coverage-q.matched/q.active)<1e-9&&[q.medianRelativeMs,q.p90RelativeMs,q.p90BassMs,q.p90DrumsMs].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0)&&q.medianRelativeMs<=15&&Math.max(q.p90RelativeMs,q.p90BassMs,q.p90DrumsMs)<=30);}
function completeLevels(value:unknown,bass:boolean){
 const xs=value as Array<{active:number;activeMedianDb:number;activeP90AbsDb:number;quiet:number;quietSourceP90Db:number;quietPreparedP90Db:number}>;
 if(!Array.isArray(xs)||xs.length!==4||!xs.every(q=>q&&count(q.active,20)&&typeof q.activeMedianDb==="number"&&Number.isFinite(q.activeMedianDb)&&Math.abs(q.activeMedianDb)<=(bass ? .5 : 1)&&typeof q.activeP90AbsDb==="number"&&Number.isFinite(q.activeP90AbsDb)&&q.activeP90AbsDb>=0&&q.activeP90AbsDb<=(bass?1.25:1.75)&&count(q.quiet)&&(!q.quiet||typeof q.quietSourceP90Db==="number"&&Number.isFinite(q.quietSourceP90Db)&&typeof q.quietPreparedP90Db==="number"&&Number.isFinite(q.quietPreparedP90Db)&&q.quietPreparedP90Db<=-45&&(q.quiet<3||q.quietSourceP90Db<-75||q.quietPreparedP90Db-q.quietSourceP90Db<=3))))return false;
 return bass||Math.max(...xs.map(q=>q.activeMedianDb))-Math.min(...xs.map(q=>q.activeMedianDb))<=.45;
}
/** A source-bound, complete Bass/Other pair. It cannot authorize a vocal,
 * independent drum, moved cue, transposition, or another preparation mode. */
export function validateNativeProtectedSpectralPlan(plan:NativeRoleClockPlan){
 const {nativeMelodicGroupClock:clock}=plan,p=clock?.spectralClockRender,b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other"),d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 if(!p||!b||!o||!d||!v||!clock||plan.nativeDeepBacking||plan.roles.length!==4||new Set(plan.roles.map(x=>x.role)).size!==4||p.version!==PROTECTED_SPECTRAL_CLOCK_MODE||clock.bassRenderMode!==undefined||clock.bassTransientLevels!==undefined||!protectedSpectralClockEligible(p.ratio,0)||
  !sha(p.sourceChecksumSha256)||!sha(p.bassChecksumSha256)||!sha(p.otherChecksumSha256)||p.bassChecksumSha256===p.otherChecksumSha256||!count(p.sourceFrames,44100*45)||p.sourceFrames>44100*360||p.preparedFrames!==Math.round(p.sourceFrames*p.ratio)||!d.native||!v.native||d.sourceId!==plan.leadSourceId||v.sourceId!==plan.leadSourceId||d.renderMode!==undefined||v.renderMode!==undefined||d.pitchSemitones!==0||v.pitchSemitones!==0||d.durationRatio!==1||v.durationRatio!==1||typeof p.sourceId!=="string"||!p.sourceId||p.sourceId===plan.leadSourceId||
  ![b,o].every(r=>!r.native&&r.sourceId===p.sourceId&&r.sourceChecksumSha256===p.sourceChecksumSha256&&r.durationRatio===p.ratio&&r.preparedSourceFrames===p.sourceFrames&&r.preparedOutputFrames===p.preparedFrames&&r.pitchSemitones===0&&r.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE&&r.warpPoints===undefined&&r.restartGapFrames===undefined&&r.entryFrame>=0&&r.passes.length>0&&r.passes[0]!.sourceOffsetFrame===0&&r.passes[0]!.sourceDurationFrames===p.sourceFrames&&r.passes[0]!.durationFrames===p.preparedFrames&&r.passes.every((pass,i)=>pass.sourceOffsetFrame===0&&pass.timelineStartFrame===(i?r.passes[i-1]!.timelineStartFrame+r.passes[i-1]!.durationFrames:r.entryFrame)&&pass.durationFrames>0&&pass.durationFrames<=p.preparedFrames&&pass.sourceDurationFrames>0&&pass.sourceDurationFrames<=p.sourceFrames)&&r.passes.at(-1)!.timelineStartFrame+r.passes.at(-1)!.durationFrames===plan.durationFrames)||
  b.stemChecksumSha256!==p.bassChecksumSha256||o.stemChecksumSha256!==p.otherChecksumSha256||b.entryFrame!==o.entryFrame||JSON.stringify(b.passes)!==JSON.stringify(o.passes))return false;
 return spectralLaneProofAccepted(p.bass)&&spectralLaneProofAccepted(p.other)&&completePitch(clock.pitchChecks?.bass)&&completePitch(clock.pitchChecks?.other)&&completePairedAttacks(clock.actualPairedAttacks)&&completeLevels(clock.bassLevels,true)&&completeLevels(clock.otherLevels,false);
}
