/** Disposable, report-only test harness. No route caller, audio write, or gain proposal. */
import {nativeSourceContextGeometry,type NativePlacedRoleObserver} from "./native-source-context-observer";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {measureDeepVocalSourceEvidence} from "./native-deep-vocal-balance";
import {detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
const BLOCK=17640,ROLES=["vocals","drums","bass","other"] as const;
const hash=(x:string)=>/^[a-f0-9]{64}$/.test(x);
const db=(p:number)=>10*Math.log10(p);
const power=(a:Float32Array,start:number,end:number)=>{let n=0;for(let i=start*2;i<end*2;i++)n+=a[i]!*a[i]!;return n/(2*(end-start));};
const stats=(x:number[])=>{const a=[...x].sort((a,b)=>a-b);const at=(q:number)=>{const t=(a.length-1)*q,i=Math.floor(t);return a[i]!+(a[Math.ceil(t)]!-a[i]!)*(t-i);};return {count:a.length,median:a.length?at(.5):null,p10:a.length?at(.1):null,p90:a.length?at(.9):null};};
/** Mirrors existing Deep helper 4-sample averaging and filter coefficients.
 * Complete four-frame bins only within the fixed mapped time interval. */
function bandPrefixes(p:Float32Array){const n=Math.floor(p.length/8),wide=new Float64Array(n+1),mid=new Float64Array(n+1),hp=designBiquad({type:"highpass",freqHz:250,q:.7071},11025),lp=designBiquad({type:"lowpass",freqHz:3200,q:.7071},11025),hs=[newBiquadState(),newBiquadState()],ls=[newBiquadState(),newBiquadState()];for(let t=0;t<n;t++){let w=0,m=0;for(let c=0;c<2;c++){const i=t*8+c,v=(p[i]!+p[i+2]!+p[i+4]!+p[i+6]!)/4,y=biquadSample(lp,ls[c]!,biquadSample(hp,hs[c]!,v));w+=v*v;m+=y*y;}wide[t+1]=wide[t]!+w;mid[t+1]=mid[t]!+m;}return {wide,mid};}
function bands(p:ReturnType<typeof bandPrefixes>,start:number,end:number){const a=Math.ceil(start/4),b=Math.floor(end/4);return b>a&&b<p.wide.length?{wide:(p.wide[b]!-p.wide[a]!)/(2*(b-a)),mid:(p.mid[b]!-p.mid[a]!)/(2*(b-a))}:null;}
export type VerifiedContextSourceBank={sourceId:string;sourceChecksumSha256:string;rawPcm:Float32Array;roles:readonly NativeRolePcm[]};
/** The caller independently verifies stored source/stem bytes against the bank
 * manifest; this helper rechecks identities/geometry. It never uses a master
 * mix to infer a source or role waveform. */
export function createNativeSourceContextProbe(plan:NativeRoleClockPlan,bank:VerifiedContextSourceBank){
 const geometry=nativeSourceContextGeometry(plan);if(!geometry)throw Error("Unsupported source context geometry.");const g=geometry;
 if(bank.sourceId!==g.sourceId||bank.sourceChecksumSha256!==g.sourceChecksumSha256||bank.rawPcm.length!==g.sourceFrames*2||bank.roles.length!==4||new Set(bank.roles.map(r=>r.role)).size!==4||bank.roles.some(r=>r.sourceId!==g.sourceId||r.sourceChecksumSha256!==g.sourceChecksumSha256||!hash(r.stemChecksumSha256)||r.sampleRate!==44100||r.pcm.length!==g.sourceFrames*2))throw Error("Unverified complete same-source bank geometry.");
 const originalV=bank.roles.find(r=>r.role==="vocals")!;if(originalV.stemChecksumSha256!==g.stemChecksumSha256)throw Error("Different selected vocal identity.");
 // Original accompaniment matches the prior Oji assay's Bass + Drums + Other.
 const own=new Float32Array(originalV.pcm.length);for(const role of ["bass","drums","other"] as const){const r=bank.roles.find(x=>x.role===role)!;if(!r)throw Error("Source backing lane absent.");for(let i=0;i<own.length;i++)own[i]+=r.pcm[i]!;}
 const sourceWindows=Array.from({length:Math.floor(g.sourceFrames/BLOCK)},(_,i)=>({start:i*BLOCK,end:(i+1)*BLOCK,power:power(originalV.pcm,i*BLOCK,(i+1)*BLOCK)}));const peak=Math.max(...sourceWindows.map(w=>w.power));
 if(!(peak>0))throw Error("No source vocal activity.");const active=sourceWindows.filter(w=>w.power>=peak*.01); // existing 400ms / -20dB source role presence, frozen before observing target.
 const ownBands=bandPrefixes(own),sourceBands=bandPrefixes(originalV.pcm),sourceWide=sourceWindows.map(w=>bands(sourceBands,w.start,w.end)?.wide??0).sort((a,b)=>a-b),wideFloor=Math.max(1e-5,(sourceWide[Math.floor(sourceWide.length*.8)]??0)*10**(-15/10));
 const voiced=new Int32Array(Math.ceil(g.sourceFrames/BLOCK));for(const f of detectVocalPitchFrames(downsampleToAnalysisPcm(originalV.pcm)))if(f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null)voiced[Math.floor(f.timestampMs/400)]++;
 const sourceEvidence=measureDeepVocalSourceEvidence(bank.rawPcm,originalV.pcm,own);
 const eligibleSecondary=sourceWindows.filter(w=>{const a=bands(sourceBands,w.start,w.end),b=bands(ownBands,w.start,w.end);if(!a||!b||voiced[w.start/BLOCK]!<4||a.wide<wideFloor||b.wide<1e-5||b.mid<1e-7)return false;let vv=0,rr=0,vr=0;for(let i=w.start*2;i<w.end*2;i++){const v=originalV.pcm[i]!,r=bank.rawPcm[i]!-own[i]!;vv+=v*v;rr+=r*r;vr+=v*r;}return vv>0&&rr>0&&vr/Math.sqrt(vv*rr)>=.7&&Math.abs(20*Math.log10(Math.max(.0001,vr/vv)))<=1;});
 const sum=new Float32Array(plan.durationFrames*2),backing=new Float32Array(sum.length),voice=new Float32Array(sum.length);let next=0;
 const observer:NativePlacedRoleObserver=part=>{const role=ROLES[next++],p=plan.roles.find(r=>r.role===role);if(part.role!==role||!p||part.sourceId!==p.sourceId||part.stemChecksumSha256!==p.stemChecksumSha256||part.volume!==(plan.groupBalance?.volume[role]??1)||part.pcm.length!==sum.length)throw Error("Placed role identity, order or level changed.");for(let i=0;i<sum.length;i++){const x=part.pcm[i]!*part.volume;if(!Number.isFinite(x))throw Error("Nonfinite placed sample.");sum[i]+=x;if(part.role==="vocals")voice[i]=x;else backing[i]+=x;}};
 function measure(rendered:{pcm:Float32Array;masterGain:number}){
  if(next!==4||rendered.pcm.length!==sum.length||!Number.isFinite(rendered.masterGain)||rendered.masterGain<=0||rendered.masterGain>1)throw Error("Incomplete actual render observation.");
  // Exact renderer order and Float32 accumulator rounding. Master is common
  // linear gain; ratio is intentionally measured before mastering.
  for(let i=0;i<sum.length;i++)if(Math.fround(sum[i]!*rendered.masterGain)!==rendered.pcm[i])throw Error("Actual role sum cannot account for static mastered samples.");
  const map=(f:number)=>g.entryFrame+Math.min(g.outputFrames,Math.round(f*g.durationRatio)),primary=active.flatMap(w=>{const a=map(w.start),b=map(w.end),ob=power(own,w.start,w.end),tv=power(voice,a,b),tb=power(backing,a,b);if(!(ob>0&&tv>0&&tb>0&&b>a))return [];const orig=db(w.power/ob),out=db(tv/tb);return [{sourceStart:w.start,sourceEnd:w.end,targetStart:a,targetEnd:b,quarter:Math.min(3,Math.floor(w.start*4/g.sourceFrames)),originalDb:orig,actualDb:out,deltaDb:out-orig}];});
  const vp=bandPrefixes(voice),bp=bandPrefixes(backing),secondary=eligibleSecondary.flatMap(w=>{const a=map(w.start),b=map(w.end),ov=bands(sourceBands,w.start,w.end),ob=bands(ownBands,w.start,w.end),tv=bands(vp,a,b),tb=bands(bp,a,b);if(!ov||!ob||!tv||!tb||[ov.wide,ov.mid,ob.wide,ob.mid,tv.wide,tv.mid,tb.wide,tb.mid].some(x=>!(x>0)))return [];return [{sourceStart:w.start,sourceEnd:w.end,targetStart:a,targetEnd:b,quarter:Math.min(3,Math.floor(w.start*4/g.sourceFrames)),wideDeltaDb:db(tv.wide/tb.wide)-db(ov.wide/ob.wide),midDeltaDb:db(tv.mid/tb.mid)-db(ov.mid/ob.mid)}];});
  const quarters=[0,1,2,3].map(q=>({quarter:q,primary:stats(primary.filter(r=>r.quarter===q).map(r=>r.deltaDb)),wide:stats(secondary.filter(r=>r.quarter===q).map(r=>r.wideDeltaDb)),mid:stats(secondary.filter(r=>r.quarter===q).map(r=>r.midDeltaDb))}));
  const ownershipQualified=Boolean(sourceEvidence?.halves.length===2&&sourceEvidence.halves.every(h=>h.n>=40&&h.strong/h.n>=.6&&h.correlation!==null&&h.correlation>=.7&&h.projectionDb!==null&&Math.abs(h.projectionDb)<=1)&&[0,1].every(h=>secondary.filter(r=>Math.floor(r.quarter/2)===h).length>=40));
  return {geometry:g,masterGain:rendered.masterGain,accountedFrames:plan.durationFrames,sourceActivity:{eligible:active.length,total:sourceWindows.length,matched:primary.length},primary:{original:stats(primary.map(w=>w.originalDb)),actual:stats(primary.map(w=>w.actualDb)),delta:stats(primary.map(w=>w.deltaDb)),rows:primary},secondary:{sourceOwnership:sourceEvidence,qualified:ownershipQualified,eligible:eligibleSecondary.length,matched:secondary.length,wide:stats(secondary.map(w=>w.wideDeltaDb)),mid:stats(secondary.map(w=>w.midDeltaDb)),rows:secondary},quarters};
 }
 return {observer,measure};
}
