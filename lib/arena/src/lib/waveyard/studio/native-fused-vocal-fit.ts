import {fftInPlace,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {stableVocalPitchFrames} from "./native-vocal-pitch-proof";
import {verifyPreparedVocalPitch} from "./native-deep-vocal-harmony";
import {measurePreparedVocalTiming} from "./native-vocal-source-timing";
import {measureVocalQuietGaps,comparePreparedVocalGaps} from "./native-vocal-pause-proof";
import {FUSED_VOCAL_RENDER_MODE,fusedVocalEvidenceAccepted,fusedVocalPlacement,validateFusedVocalPlan,type FusedVocalEvidence} from "./fused-vocal-geometry";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const SR=44100,N=8192,BIN=SR/N;
const q=(a:number[],p:number)=>a.length?[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*p)]!:null;
function spectral(p:Float32Array,t:number,support=.085){
 const center=Math.round(t*SR),n=Math.min(N,Math.round(support*SR)),start=center-Math.floor(n/2),re=new Float64Array(N),im=new Float64Array(N);let energy=0;
 for(let i=0;i<n;i++){const frame=start+i,x=frame<0||frame>=p.length/2?0:(p[frame*2]!+p[frame*2+1]!)/2;energy+=x*x;re[i]=x*(.5-.5*Math.cos(i*2*Math.PI/(n-1)));}
 fftInPlace(re,im);
 const a=Float64Array.from({length:N/2},(_,i)=>Math.hypot(re[i]!,im[i]!));let mx=0;for(let i=12;i<1000;i++)mx=Math.max(mx,a[i]!);
 if(mx<1e-8)return {a:new Float64Array(N/2),db:-180};
 const log=a.map(v=>Math.log1p(v/(mx*.015))),out=new Float64Array(log.length),prefix=new Float64Array(log.length+1);
 for(let i=0;i<log.length;i++)prefix[i+1]=prefix[i]!+log[i]!;
 for(let i=0;i<log.length;i++){const lo=Math.max(0,i-18),hi=Math.min(log.length,i+19);out[i]=Math.max(0,log[i]!-(prefix[hi]!-prefix[lo]!)/(hi-lo));}
 return {a:out,db:20*Math.log10(Math.max(1e-9,Math.sqrt(energy/n)))};
}
function similarity(a:Float64Array,b:Float64Array,shift:number){
 const ratio=2**(shift/12);let ab=0,aa=0,bb=0;
 for(let i=Math.round(85/BIN);i<Math.round(4200/BIN);i++){
  const j=i/ratio,k=Math.floor(j),z=j-k;if(k<1||k+1>=a.length)continue;
  const x=a[k]!*(1-z)+a[k+1]!*z,y=b[i]!;ab+=x*y;aa+=x*x;bb+=y*y;
 }return Math.min(1,ab/Math.sqrt(Math.max(1e-12,aa*bb)));
}
/** A small stratified source-selected spectral check, independent of the
 * stable MIDI-note detector. A missing output contributes zero, not a win. */
function compareSpectra(source:Float32Array,before:Float32Array,after:Float32Array,times:number[][],ratio:number,pitch:number){
 return [before,after].map(out=>times.map(quarter=>{
  const scores: number[]= [];let expectedSupport=0,wrongSupport=0;
  for(const t of quarter){
   const inputs=[-.04,-.025,-.012,0,.012,.025,.04].map(off=>spectral(source,t/ratio+off,.085/ratio)).filter(x=>x.db>=-48);
   if(!inputs.length)continue;
   const b=spectral(out,t);let expected=0,wrong=0;
   if(b.db>=-48)for(const a of inputs){
    expected=Math.max(expected,similarity(a.a,b.a,pitch));
    for(const d of [-24,-12,-7,-3,-1,-.5,.5,1,3,7,12,24])wrong=Math.max(wrong,similarity(a.a,b.a,pitch+d));
   }
   scores.push(expected);if(expected>=.65&&expected>=wrong+.02)expectedSupport++;if(wrong>=.65&&wrong>expected+.1)wrongSupport++;
  }
  return {count:scores.length,expectedMedian:q(scores,.5),expectedP10:q(scores,.1),expectedSupport,wrongSupport};
 }));
}
function level(p:Float32Array,a:number,b:number){let l=0,r=0,c=0;for(let i=a;i<b;i++){const x=p[i*2]!,y=p[i*2+1]!;l+=x*x;r+=y*y;c+=x*y;}return {db:10*Math.log10(Math.max(1e-12,(l+r)/(2*(b-a)))),stereo:c/Math.max(1e-12,Math.sqrt(l*r))};}
export function measureFusedVocal(source:NativeRolePcm,voice:NonNullable<ReturnType<typeof fusedVocalPlacement>>):FusedVocalEvidence|null{
 const S=voice.preparedSourceFrames,F=voice.preparedOutputFrames,ratio=voice.durationRatio,pitch=voice.pitchSemitones;
 if(S<SR*45||S>SR*480||source.pcm.length!==S*2||source.sampleRate!==SR)return null;
 const ks=[{sourceFrame:0,outputFrame:0},{sourceFrame:S,outputFrame:F}];
 const old=prepareWholeRoleSource(source.pcm,ratio,pitch),base=measurePreparedVocalTiming(source.pcm,old,SR,ks);
 if(!base||base.quarters.some(x=>x.sourceEvents<12)||Math.max(...base.quarters.map(x=>x.absoluteLagP90Ms??0))<25)return null;
 const next=prepareWholeRoleSource(source.pcm,ratio,pitch,FUSED_VOCAL_RENDER_MODE),candidate=measurePreparedVocalTiming(source.pcm,next,SR,ks);
 if(!candidate||next.length!==F*2||old.length!==F*2)return null;
 const stable=stableVocalPitchFrames(detectVocalPitchFrames(downsampleToAnalysisPcm(source.pcm)));
 const pitchCheck=(p:Float32Array)=>verifyPreparedVocalPitch(stable,detectVocalPitchFrames(downsampleToAnalysisPcm(p)).filter(x=>x.voiced&&x.confidence>=.75&&x.confidence<=1&&x.nearestMidiNote!==null),S/44.1,ratio,pitch);
 const oldPitch=pitchCheck(old),nextPitch=pitchCheck(next);if(!oldPitch.verified||!nextPitch.verified)return null;
 const srcGap=measureVocalQuietGaps(source.pcm,SR);if(!srcGap)return null;
 const gaps=(p:Float32Array)=>{const ob=measureVocalQuietGaps(p,SR,srcGap.thresholdDb);return ob?comparePreparedVocalGaps(srcGap,ob,[{sourceMs:0,outputMs:0},{sourceMs:S/44.1,outputMs:F/44.1}]):null;};
 const oldGap=gaps(old),nextGap=gaps(next);if(!oldGap||!nextGap||oldGap.measured!==nextGap.measured)return null;
 const times=Array.from({length:4},(_,k)=>{const rows=base.rows.filter(x=>x.sourceFrame>=S*k/4&&x.sourceFrame<S*(k+1)/4);return Array.from({length:Math.min(16,rows.length)},(_,j)=>{const x=rows[Math.floor(j*rows.length/Math.min(16,rows.length))]!;return (x.expectedOutputFrame+(x.kind==="attack"?SR*.075:-SR*.075))/SR;});});
 const [baselineSpectrum,candidateSpectrum]=compareSpectra(source.pcm,old,next,times,ratio,pitch);
 if(!baselineSpectrum||!candidateSpectrum)return null;
 const dif:number[]=[],stereo:number[]=[],srcOld:number[]=[],srcNext:number[]=[];let quiet=0,quietViolations=0;
 for(let s=0;s+4410<S;s+=4410){const a=Math.round(s*ratio),b=Math.round((s+4410)*ratio),x=level(source.pcm,s,s+4410),y=level(old,a,b),z=level(next,a,b);
  if(x.db>=-32){dif.push(Math.abs(y.db-z.db));stereo.push(Math.abs(y.stereo-z.stereo));srcOld.push(Math.abs(x.db-y.db));srcNext.push(Math.abs(x.db-z.db));}
  if(x.db<=-45){quiet++;if(z.db>Math.max(-43,y.db+1.5))quietViolations++;}}
 return {version:FUSED_VOCAL_RENDER_MODE,sourceId:source.sourceId,sourceChecksumSha256:source.sourceChecksumSha256,stemChecksumSha256:source.stemChecksumSha256,
  sourceFrames:S,preparedFrames:F,ratio,pitch,baselineTiming:base.quarters,candidateTiming:candidate.quarters,baselinePitch:oldPitch.quarters,candidatePitch:nextPitch.quarters,baselineSpectrum,candidateSpectrum,
  sourceGaps:oldGap.measured,baselinePreservedGaps:oldGap.preserved,candidatePreservedGaps:nextGap.preserved,activeWindows:dif.length,quietWindows:quiet,quietViolations,
  levelDeltaP90Db:q(dif,.9)??Infinity,stereoDeltaP90:q(stereo,.9)??Infinity,baselineSourceLevelP90Db:q(srcOld,.9)??Infinity,candidateSourceLevelP90Db:q(srcNext,.9)??Infinity};
}
export function fitNativeFusedVocal(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 const v=fusedVocalPlacement(plan);if(!v||v.renderMode||plan.nativeFusedVocal)return plan;
 const s=selected.find(r=>r.role==="vocals"&&r.sourceId===v.sourceId&&r.sourceChecksumSha256===v.sourceChecksumSha256&&r.stemChecksumSha256===v.stemChecksumSha256);if(!s)return plan;
 const proof=measureFusedVocal(s,v);if(!fusedVocalEvidenceAccepted(proof))return plan;
 const p:NativeRoleClockPlan={...plan,nativeFusedVocal:proof,nativeDeepHarmony:{...plan.nativeDeepHarmony!,renderCheck:{frames:proof.preparedFrames,quarters:proof.candidatePitch}},roles:plan.roles.map(r=>r===v?{...r,renderMode:FUSED_VOCAL_RENDER_MODE}:r)};
 return validateFusedVocalPlan(p)?p:plan;
}
