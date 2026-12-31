import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

// Fixed Butterworth band-pass SOS coefficients at 44.1 kHz. The bands are
// acoustic measurements, not inferred instrument labels. Preserve stereo
// power (mono cancellation can hide a kick or cymbal).
const LOW=[
 [3.0700528812091364e-9,6.140105762418273e-9,3.0700528812091364e-9,-1.9812704815778857,.98147644640067],
 [1,2,1,-1.9906208194994386,.9909937087984928],
 [1,-2,1,-1.9910466391428416,.9910940183483388],
 [1,-2,1,-1.9975740366042292,.9976004170987333],
] as const;
const BODY=[
 [1.1218013289554254e-7,2.2436026579108508e-7,1.1218013289554254e-7,-1.9568140111159478,.9586108926040824],
 [1,2,1,-1.9734558891861047,.9741510391240569],
 [1,-2,1,-1.9765016434186402,.97953519693443],
 [1,-2,1,-1.9919390986008678,.9923589983468828],
] as const;
const HIGH=[
 [.013501284824368336,.027002569648736673,.013501284824368336,-.8457115633728495,.30744770112755493],
 [1,2,1,-1.4607988800980773,.580649237230927],
 [1,-2,1,-.7235965520130222,.6369469706929374],
 [1,-2,1,-1.7867237312412934,.8665100966346313],
] as const;
const SR=44100,HOP=441;
const db=(x:number)=>20*Math.log10(Math.max(1e-9,x));
const quantile=(a:readonly number[],p:number)=>[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*p)]??0;
type Band={rmsDb:number;peakDb:number;eventsPerBeat:number;activeFraction:number;gapP90Beats:number|null};
export type DrumRoleQuarter={low:Band;body:Band;high:Band};
export type DrumRoleProfile={bpm:number;frames:number;quarters:DrumRoleQuarter[];full:DrumRoleQuarter};
type SOS=typeof LOW|typeof BODY|typeof HIGH;
// Keep the exact filter state and arithmetic shared by synchronous
// callers and cooperative server jobs. Only scheduling may differ.
function bandEnvelopeAccumulator(pcm:Float32Array|Int16Array,sections:SOS){
 const n=Math.floor(pcm.length/2/HOP),out=new Float64Array(n);
 const states=[new Float64Array(8),new Float64Array(8)];
 const sampleScale=pcm instanceof Int16Array?1/32768:1;
 const processHops=(start:number,end:number)=>{
  for(let i=start;i<end;i++){let power=0;for(let j=i*HOP;j<(i+1)*HOP;j++)for(let c=0;c<2;c++){
   let x=pcm[j*2+c]!*sampleScale, z=states[c]!;
   for(let s=0;s<4;s++){const b=sections[s]!,at=2*s,y=b[0]*x+z[at]!;z[at]=b[1]*x-b[3]*y+z[at+1]!;z[at+1]=b[2]*x-b[4]*y;x=y;}
   power+=x*x;
  }out[i]=Math.sqrt(power/(HOP*2));}
 };
 return {n,out,processHops};
}
function bandEnvelope(pcm:Float32Array|Int16Array,sections:SOS){
 const e=bandEnvelopeAccumulator(pcm,sections);e.processHops(0,e.n);return e.out;
}
export type DrumProfileCooperativeControl={yieldControl:()=>Promise<void>;signal?:AbortSignal};
const SOURCE_DRUM_HOPS_PER_YIELD=128;
function checkSourceDrumCancellation(control:DrumProfileCooperativeControl){
 control.signal?.throwIfAborted();
}
async function sourceDrumYield(control:DrumProfileCooperativeControl){
 checkSourceDrumCancellation(control);await control.yieldControl();checkSourceDrumCancellation(control);
}
async function bandEnvelopeCooperative(pcm:Int16Array,sections:SOS,control:DrumProfileCooperativeControl){
 const e=bandEnvelopeAccumulator(pcm,sections);
 for(let start=0;start<e.n;start+=SOURCE_DRUM_HOPS_PER_YIELD){
  checkSourceDrumCancellation(control);
  e.processHops(start,Math.min(e.n,start+SOURCE_DRUM_HOPS_PER_YIELD));
  await sourceDrumYield(control);
 }
 return e.out;
}
/** Relative density is independent of common fader/master gain. Absolute band
 * levels are retained separately; tonal differences are measured as ratios
 * to the low band so a mere common level change cannot trigger the warning. */
function bandProfile(v:Float64Array,bpm:number,lo:number,hi:number):Band{
 const a=Array.from(v.subarray(lo,hi)),p99=quantile(a,.99),p95=quantile(a,.95),threshold=Math.max(.001,p99*.25),
  prominence=Math.max(.0003,p95*.27),hits:number[]=[];
 for(let i=2;i<a.length-2;i++){const x=a[i]!;if(x<threshold||x<a[i-1]!||x<=a[i+1]!)continue;
  let left=x,right=x;for(let j=Math.max(0,i-30);j<i;j++)left=Math.min(left,a[j]!);for(let j=i+1;j<=Math.min(a.length-1,i+30);j++)right=Math.min(right,a[j]!);
  if(x-Math.max(left,right)<prominence)continue;
  if(hits.length&&i-hits.at(-1)!<10){if(x>a[hits.at(-1)!]!)hits[hits.length-1]=i;}else hits.push(i);
 }
 const gaps=hits.slice(1).map((x,i)=>(x-hits[i]!)*bpm/6000);
 return {rmsDb:db(Math.sqrt(a.reduce((p,x)=>p+x*x,0)/Math.max(1,a.length))),peakDb:db(p99),eventsPerBeat:hits.length/(a.length*bpm/6000),activeFraction:a.filter(x=>x>Math.max(.001,p99*.15)).length/a.length,gapP90Beats:gaps.length?quantile(gaps,.9):null};
}
export function measureDrumRoleProfile(pcm:Float32Array,bpm:number):DrumRoleProfile|null{
 const frames=pcm.length/2;
 if(!Number.isFinite(bpm)||bpm<40||bpm>240||!Number.isSafeInteger(frames)||frames<SR*45||frames>SR*360||!pcm.every(Number.isFinite))return null;
 const env=[bandEnvelope(pcm,LOW),bandEnvelope(pcm,BODY),bandEnvelope(pcm,HIGH)] as const;
 const n=env[0].length,profile=(lo:number,hi:number)=>({low:bandProfile(env[0],bpm,lo,hi),body:bandProfile(env[1],bpm,lo,hi),high:bandProfile(env[2],bpm,lo,hi)});
 return {bpm,frames,full:profile(0,n),quarters:Array.from({length:4},(_,q)=>profile(Math.floor(n*q/4),Math.floor(n*(q+1)/4)))};
}
/** Identical full stereo acoustic-band detector, expressed per elapsed
 * second rather than estimated beats. 60 is solely the unit conversion
 * (one analysis unit per second); this function never estimates a tempo.
 * Read canonical PCM16 directly to avoid another full Float32 allocation. */
export type SourceDrumBand={rmsDb:number;peakDb:number;eventsPerSecond:number;activeFraction:number;gapP90Seconds?:number|null};
export type SourceDrumQuarter={low:SourceDrumBand;body:SourceDrumBand;high:SourceDrumBand};
type SourceDrumProfile={full:SourceDrumQuarter;quarters:SourceDrumQuarter[]};
function validSourceDrumFrames(pcm:Int16Array){
 const frames=pcm.length/2;return Number.isSafeInteger(frames)&&frames>=SR*45&&frames<=SR*360;
}
function sourceDrumBand(v:Float64Array,lo:number,hi:number):SourceDrumBand{
 const {rmsDb,peakDb,eventsPerBeat,activeFraction,gapP90Beats}=bandProfile(v,60,lo,hi);
 return {rmsDb,peakDb,eventsPerSecond:eventsPerBeat,activeFraction,gapP90Seconds:gapP90Beats};
}
export function measureSourceDrumRoleProfile(pcm:Int16Array):SourceDrumProfile|null{
 if(!validSourceDrumFrames(pcm))return null;
 const env=[bandEnvelope(pcm,LOW),bandEnvelope(pcm,BODY),bandEnvelope(pcm,HIGH)] as const;
 const n=env[0].length,profile=(lo:number,hi:number):SourceDrumQuarter=>({low:sourceDrumBand(env[0],lo,hi),body:sourceDrumBand(env[1],lo,hi),high:sourceDrumBand(env[2],lo,hi)});
 return {full:profile(0,n),quarters:Array.from({length:4},(_,q)=>profile(Math.floor(n*q/4),Math.floor(n*(q+1)/4)))};
}
/** Server caller supplies a real event-loop yield; computation and exact
 * profile remain identical to the synchronous helper. No audio alteration. */
export async function measureSourceDrumRoleProfileCooperative(pcm:Int16Array,control:DrumProfileCooperativeControl):Promise<SourceDrumProfile|null>{
 if(!validSourceDrumFrames(pcm))return null;
 checkSourceDrumCancellation(control);
 const env=[await bandEnvelopeCooperative(pcm,LOW,control),await bandEnvelopeCooperative(pcm,BODY,control),await bandEnvelopeCooperative(pcm,HIGH,control)] as const;
 const n=env[0].length,band=async(v:Float64Array,lo:number,hi:number)=>{
  checkSourceDrumCancellation(control);
  const result=sourceDrumBand(v,lo,hi);await sourceDrumYield(control);return result;
 };
 const profile=async(lo:number,hi:number):Promise<SourceDrumQuarter>=>({low:await band(env[0],lo,hi),body:await band(env[1],lo,hi),high:await band(env[2],lo,hi)});
 const full=await profile(0,n),quarters:SourceDrumQuarter[]=[];
 for(let q=0;q<4;q++)quarters.push(await profile(Math.floor(n*q/4),Math.floor(n*(q+1)/4)));
 checkSourceDrumCancellation(control);return {full,quarters};
}
export type DrumRoleContrast={version:"native-drum-source-contrast-v1";native:DrumRoleProfile;donor:DrumRoleProfile;status:"sparse-low-impact"|"dense-low-impact"|"different-drum-body"|"different-drum-high"|"no-strong-contrast";lowImpactRatio:number;bodyRelativeDeltaDb:number;highRelativeDeltaDb:number;supportingQuarters:number;bodyContrastQuarters?:number;highContrastQuarters?:number};
export function describeDrumRoleContrast(native:DrumRoleProfile,donor:DrumRoleProfile):DrumRoleContrast{
 const n=native.full,d=donor.full,lowImpactRatio=d.low.eventsPerBeat/Math.max(.001,n.low.eventsPerBeat);
 const delta=(a:DrumRoleQuarter,b:DrumRoleQuarter,band:"body"|"high")=>(b[band].rmsDb-b.low.rmsDb)-(a[band].rmsDb-a.low.rmsDb);
 const sparse=(a:DrumRoleQuarter,b:DrumRoleQuarter)=>a.low.eventsPerBeat>=.65&&a.low.peakDb>-35&&b.low.peakDb>-35&&b.low.eventsPerBeat<=a.low.eventsPerBeat*.45&&
  b.low.activeFraction<=a.low.activeFraction*.65&&b.low.gapP90Beats!==null&&a.low.gapP90Beats!==null&&b.low.gapP90Beats>=Math.max(2.5,a.low.gapP90Beats*1.7);
 const tonal=(a:DrumRoleQuarter,b:DrumRoleQuarter,k:"body"|"high")=>a.low.peakDb>-35&&b.low.peakDb>-35&&a[k].peakDb>-45&&delta(a,b,k)<=-6;
 const sparseQuarters=native.quarters.filter((a,i)=>sparse(a,donor.quarters[i]!)).length,denseQuarters=donor.quarters.filter((a,i)=>sparse(a,native.quarters[i]!)).length;
 const bodyContrastQuarters=native.quarters.filter((a,i)=>tonal(a,donor.quarters[i]!,"body")).length,highContrastQuarters=native.quarters.filter((a,i)=>tonal(a,donor.quarters[i]!,"high")).length;
 const body=delta(n,d,"body")<=-6&&bodyContrastQuarters>=3,high=delta(n,d,"high")<=-6&&highContrastQuarters>=3;
 const status=lowImpactRatio<=.5&&sparseQuarters>=3?"sparse-low-impact":lowImpactRatio>=2&&denseQuarters>=3?"dense-low-impact":body?"different-drum-body":high?"different-drum-high":"no-strong-contrast";
 return {version:"native-drum-source-contrast-v1",native,donor,status,lowImpactRatio,bodyRelativeDeltaDb:delta(n,d,"body"),highRelativeDeltaDb:delta(n,d,"high"),bodyContrastQuarters,highContrastQuarters,supportingQuarters:status==="sparse-low-impact"?sparseQuarters:status==="dense-low-impact"?denseQuarters:status==="different-drum-body"?bodyContrastQuarters:status==="different-drum-high"?highContrastQuarters:0};
}
/** Exact selected role only, unchanged native bass/vocal/other. Different
 * source textures are a musical contrast, not proof of bad separation or a
 * reason to silently restore the discarded original drums. */
export function inspectNativeDrumRoleContrast(plan:NativeRoleClockPlan,nativeDrums:NativeRolePcm,donorDrums:NativeRolePcm):DrumRoleContrast|null{
 const d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass");
 const sha=(s:string)=>/^[0-9a-f]{64}$/i.test(s);
 if(!d||!b||d.native||d.pitchSemitones!==0||plan.roles.length!==4||!plan.roles.filter(r=>r!==d).every(r=>r.native&&r.sourceId===plan.leadSourceId)||
  nativeDrums.role!=="drums"||donorDrums.role!=="drums"||nativeDrums.sampleRate!==SR||donorDrums.sampleRate!==SR||
  nativeDrums.sourceId!==plan.leadSourceId||nativeDrums.sourceChecksumSha256!==b.sourceChecksumSha256||nativeDrums.pcm.length!==b.preparedSourceFrames*2||
  donorDrums.sourceId!==d.sourceId||donorDrums.sourceChecksumSha256!==d.sourceChecksumSha256||donorDrums.stemChecksumSha256!==d.stemChecksumSha256||donorDrums.pcm.length!==d.preparedSourceFrames*2||
  ![nativeDrums,donorDrums].every(x=>sha(x.stemChecksumSha256)&&sha(x.sourceChecksumSha256)))return null;
 const a=measureDrumRoleProfile(nativeDrums.pcm,plan.masterBpm),r=measureDrumRoleProfile(donorDrums.pcm,plan.masterBpm*d.durationRatio);
 return a&&r?describeDrumRoleContrast(a,r):null;
}
export function drumRoleContrastNotice(c:DrumRoleContrast){
 if(c.status==="sparse-low-impact")return "Drum texture contrast: the selected incoming drum estimate has "+Math.round(c.lowImpactRatio*100)+"% of the original strong low-frequency impacts per beat, with markedly longer gaps in "+c.supportingQuarters+" of four source quarters. The retained Bass and original groove may need those accents. Try a different drummer or audition the donor's linked Drums + Bass. The isolated-bank texture can reflect both the original rhythm and separation. This is not a listening verdict or separation diagnosis.";
 if(c.status==="dense-low-impact")return "Drum texture contrast: the selected incoming drum estimate has "+c.lowImpactRatio.toFixed(1)+" times as many strong low-frequency impacts per beat as the original, with substantially less space between impacts in "+c.supportingQuarters+" of four source quarters. This may change the feel of the retained Bass and vocal. Audition the linked Drums + Bass or different drummer; the selected drums stay unchanged. This isolated-bank texture can reflect the separation model; it is not a verified timing defect.";
 if(c.status==="different-drum-body"||c.status==="different-drum-high"){
  const quantities:string[]=[];
  if(c.status==="different-drum-body")quantities.push(Math.abs(c.bodyRelativeDeltaDb).toFixed(1)+" dB less mid-low drum body");
  if(c.status==="different-drum-high"||c.highRelativeDeltaDb<=-6&&(c.highContrastQuarters??0)>=3)quantities.push(Math.abs(c.highRelativeDeltaDb).toFixed(1)+" dB less high-frequency energy");
  return "Drum texture contrast: compared with its low-frequency band, the selected incoming drum estimate has "+quantities.join(" and ")+" across the performance. The isolated estimates may allocate percussion differently across models. Audition a complete alternate bank or a paired Drums + Bass alternative; this does not prove separation loss.";
 }
 return null;
}

/** Descriptive source-only first-pass activity. No rendered waveform claim,
 * compatibility score, timing correction, ownership classification or fill. */
type MappedDrumActivityRun={startFrame:number;endFrame:number;windows:number;nativeRmsDb:[number,number];donorRmsDb:[number,number];contrastDb:[number,number];protectedSourceBlocks:number};
export type MappedDrumActivityContrast={version:"mapped-drum-source-activity-v1";runs:MappedDrumActivityRun[];windows:number};
const WINDOW=SR*4,SHORT=SR/10;
const sha256=(s:string)=>/^[0-9a-f]{64}$/i.test(s);
function mappedSourceWindow(pcm:Float32Array,lo:number,hi:number){
 let sum=0,blocks=0,blockSum=0,blockPeak=0,blockFrames=0;
 for(let f=lo;f<hi;f++){
  const a=pcm[f*2]!,b=pcm[f*2+1]!;
  if(!Number.isFinite(a)||!Number.isFinite(b))return null;
  const power=a*a+b*b;sum+=power;blockSum+=power;blockPeak=Math.max(blockPeak,Math.abs(a),Math.abs(b));blockFrames++;
  if(blockFrames===SHORT){
   if(db(Math.sqrt(blockSum/(blockFrames*2)))>-45||db(blockPeak)>-33)blocks++;
   blockFrames=0;blockSum=0;blockPeak=0;
  }
 }
 return {rmsDb:db(Math.sqrt(sum/((hi-lo)*2))),protectedSourceBlocks:blocks};
}
export function inspectMappedDrumSourceActivity(plan:NativeRoleClockPlan,nativeDrums:NativeRolePcm,donorDrums:NativeRolePcm,expectedNativeDrumChecksum:string):MappedDrumActivityContrast|null{
 const d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 const n=nativeDrums.pcm.length/2,m=donorDrums.pcm.length/2;
 const bounded=(x:number)=>Number.isSafeInteger(x)&&x>=SR*45&&x<=SR*360;
 const untransformed=(r:NativeRoleClockPlan["roles"][number])=>r.renderMode===undefined&&r.warpPoints===undefined&&r.quietPhraseRotation===undefined&&r.pitchSemitones===0;
 if(!d||!v||d.native||d.sourceId===plan.leadSourceId||plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||
  !["bass","other"].every(role=>plan.roles.some(r=>r.role===role))||
  plan.nativeDeepBacking||plan.nativeDrumLeadIn||plan.nativeStructuredRhythm||plan.nativeVariableDrumProof||
  !untransformed(d)||!bounded(n)||!bounded(m)||!sha256(expectedNativeDrumChecksum)||
  nativeDrums.role!=="drums"||donorDrums.role!=="drums"||nativeDrums.sampleRate!==SR||donorDrums.sampleRate!==SR||
  nativeDrums.sourceId!==plan.leadSourceId||nativeDrums.sourceChecksumSha256!==v.sourceChecksumSha256||nativeDrums.stemChecksumSha256!==expectedNativeDrumChecksum||
  donorDrums.sourceId!==d.sourceId||donorDrums.sourceChecksumSha256!==d.sourceChecksumSha256||donorDrums.stemChecksumSha256!==d.stemChecksumSha256||
  donorDrums.sourceChecksumSha256===nativeDrums.sourceChecksumSha256||donorDrums.stemChecksumSha256===nativeDrums.stemChecksumSha256||
  ![nativeDrums,donorDrums].every(x=>sha256(x.stemChecksumSha256)&&sha256(x.sourceChecksumSha256))||
  !plan.roles.filter(r=>r!==d).every(r=>{
   const p=r.passes[0];return r.native&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===v.sourceChecksumSha256&&sha256(r.stemChecksumSha256)&&
    untransformed(r)&&r.entryFrame===0&&r.durationRatio===1&&r.preparedSourceFrames===n&&r.preparedOutputFrames===n&&
    p?.timelineStartFrame===0&&p.sourceOffsetFrame===0&&p.durationFrames===n&&p.sourceDurationFrames===n&&p.tempoMap===null;
  }))return null;
 const p=d.passes[0],out=d.preparedOutputFrames,entry=d.entryFrame,ratio=d.durationRatio;
 if(!Number.isSafeInteger(entry)||entry<0||!Number.isFinite(ratio)||ratio<.75||ratio>1.33||!Number.isSafeInteger(out)||out<=0||out!==Math.round(m*ratio)||
  d.preparedSourceFrames!==m||!p||p.timelineStartFrame!==entry||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==m||p.durationFrames!==out||
  !Number.isSafeInteger(plan.durationFrames)||plan.durationFrames<Math.max(n,entry+out))return null;
 // Validate the declared affine map, with at most one frame of endpoint
 // rounding. Source mapping uses the exact complete first-pass endpoints.
 const map=p.tempoMap,pts=map?.points;
 if(!map||!pts||pts.length<2||map.entryShiftMs!==0||map.maximumRateDeviationPercent!==0||map.rateMode!==undefined||
  map.preparedRole!==undefined||map.uniformStretchRatio!==undefined||
  pts[0]?.sourceMs!==0||pts[0]?.outputMs!==0||
  Math.abs(pts.at(-1)!.sourceMs*44.1-m)>1||Math.abs(pts.at(-1)!.outputMs*44.1-out)>1||
  pts.some((x,i)=>!Number.isFinite(x.sourceMs)||!Number.isFinite(x.outputMs)||
   (i>0&&(x.sourceMs<=pts[i-1]!.sourceMs||x.outputMs<=pts[i-1]!.outputMs))||
   Math.abs(x.outputMs*44.1-x.sourceMs*44.1*out/m)>1))return null;
 const runs:MappedDrumActivityRun[]=[];let pending:MappedDrumActivityRun|null=null,windows=0;
 const flush=()=>{if(pending&&pending.windows>=3)runs.push(pending);pending=null;};
 const first=Math.ceil(entry/WINDOW)*WINDOW,end=Math.min(n,entry+out);
 for(let start=first;start+WINDOW<=end;start+=WINDOW){
  const lo=Math.round((start-entry)*m/out),hi=Math.round((start+WINDOW-entry)*m/out);
  if(lo<0||hi>m||hi<=lo)return null;
  const a=mappedSourceWindow(nativeDrums.pcm,start,start+WINDOW),b=mappedSourceWindow(donorDrums.pcm,lo,hi);
  if(!a||!b)return null;windows++;
  const delta=a.rmsDb-b.rmsDb;
  if(a.rmsDb< -42||delta<12){flush();continue;}
  if(!pending)pending={startFrame:start,endFrame:start+WINDOW,windows:1,nativeRmsDb:[a.rmsDb,a.rmsDb],donorRmsDb:[b.rmsDb,b.rmsDb],contrastDb:[delta,delta],protectedSourceBlocks:b.protectedSourceBlocks};
  else{
   pending.endFrame=start+WINDOW;pending.windows++;pending.protectedSourceBlocks+=b.protectedSourceBlocks;
   for(const [arr,x] of [[pending.nativeRmsDb,a.rmsDb],[pending.donorRmsDb,b.rmsDb],[pending.contrastDb,delta]] as const){arr[0]=Math.min(arr[0],x);arr[1]=Math.max(arr[1],x);}
  }
 }
 flush();
 // A uniform level difference throughout the overlap is not local activity
 // contrast (it may be source normalization). Keep the aggregate texture
 // advisory separate; require at least one measured nonqualifying window.
 if(runs.reduce((count,r)=>count+r.windows,0)===windows)runs.length=0;
 return {version:"mapped-drum-source-activity-v1",runs,windows};
}
export function mappedDrumSourceActivityNotice(c:MappedDrumActivityContrast){
 const r=[...c.runs].sort((a,b)=>b.windows-a.windows||a.startFrame-b.startFrame)[0];if(!r)return null;
 const range=(v:[number,number])=>v[0].toFixed(1)+" to "+v[1].toFixed(1);
 return "Drum activity contrast: in the planned first-pass "+(r.startFrame/SR).toFixed(0)+"–"+(r.endFrame/SR).toFixed(0)+"s passage, the isolated incoming drum source is "+range(r.contrastDb)+" dB quieter than the original drum source (incoming "+range(r.donorRmsDb)+" dBFS RMS, original "+range(r.nativeRmsDb)+" dBFS RMS)."+
  (r.protectedSourceBlocks?" Some incoming short-block activity remains.":"")+" Audition this passage or, where available, the donor's paired Drums + Bass. These are mapped source estimates before preparation and faders; source normalization can affect levels. This is not a listening, silence or compatibility verdict; the selected roles stay unchanged.";
}
