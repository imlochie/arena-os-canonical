import type { DrumTextureEvent } from "./drum-texture-context";
export type SubdivisionFeel = "midpoint-eighth-like" | "delayed-offbeat-like" | "unverified";
export type GrooveSubdivisionWindow = {
 startMs:number;endMs:number;beatCount:number;anchorBeats:number;uniqueOffbeatBeats:number;matchedOffbeatBeats:number;
 midpointShare:number;delayedShare:number;medianPhase:number|null;phaseMad:number|null;feel:SubdivisionFeel;
};
export type GrooveSubdivisionRegion={startMs:number;endMs:number;feel:Exclude<SubdivisionFeel,"unverified">;windows:number;matchedBeats:number};
const median=(a:readonly number[])=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]??0;
const validEvent=(e:DrumTextureEvent)=>Number.isFinite(e.timestampMs)&&e.timestampMs>=0&&Number.isFinite(e.strength)&&e.strength>=.2&&e.strength<=1&&
 Array.isArray(e.bands)&&Array.isArray(e.energyShares)&&e.energyShares.length===4&&e.energyShares.every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Math.abs(e.energyShares.reduce((s,x)=>s+x,0)-1)<=.01;
const high=(e:DrumTextureEvent)=>validEvent(e)&&e.bands.includes("high")&&e.energyShares[3]>=.35&&e.energyShares[0]<=.20&&
 e.highDecayDb100ms!==null&&Number.isFinite(e.highDecayDb100ms)&&e.highDecayDb100ms<=-4;
const anchor=(e:DrumTextureEvent)=>validEvent(e)&&(e.bands.includes("low")||e.bands.includes("mid"))&&e.energyShares[0]+e.energyShares[1]+e.energyShares[2]>=.45;
const rawHigh=(e:DrumTextureEvent)=>validEvent(e)&&e.bands.includes("high");
function near(sorted:readonly number[],t:number,tolerance:number){
 let lo=0,hi=sorted.length;while(lo<hi){const m=(lo+hi)>>>1;if(sorted[m]!<t)lo=m+1;else hi=m;}
 return [sorted[lo-1],sorted[lo]].some(x=>x!==undefined&&Math.abs(x-t)<=tolerance);
}
/**
 * Describe high-transient subdivision timing, NOT hi-hat/snare identity,
 * swing technique, meter, or a new beat origin. Requires a verified supplied
 * source grid, real low/mid beat-anchor support, independent coincident raw
 * mix high transients, and distinct repeated fixed 16-beat observations.
 * Multiple competing offbeat subdivisions or weak evidence abstain.
 */
export function measureGrooveSubdivisions(input:{
 beatGridMs:readonly number[];beatConfidence:number;durationMs:number;isolated:readonly DrumTextureEvent[];raw:readonly DrumTextureEvent[];
}):{windows:GrooveSubdivisionWindow[];regions:GrooveSubdivisionRegion[]}{
 const {beatGridMs:g,beatConfidence,durationMs,isolated,raw}=input,empty={windows:[],regions:[]};
 if(!Number.isFinite(beatConfidence)||beatConfidence<.7||beatConfidence>1||!Number.isFinite(durationMs)||durationMs<45000||durationMs>540000||
 g.length<49||g.length>5000||g.some((t,i)=>!Number.isFinite(t)||t<0||t>durationMs+2||i>0&&t<=g[i-1]!))return empty;
 const intervals=g.slice(1).map((t,i)=>t-g[i]!),p=median(intervals);
 if(p<250||p>1500||intervals.some(t=>t<p*.65||t>p*1.35))return empty;
 const sorted=isolated.filter(validEvent).sort((a,b)=>a.timestampMs-b.timestampMs),rh=raw.filter(rawHigh).map(e=>e.timestampMs).sort((a,b)=>a-b),windows:GrooveSubdivisionWindow[]=[];
 let cursor=0;
 for(let base=0;base+16<g.length;base+=16){
  let anchorBeats=0,uniqueOffbeatBeats=0,matchedOffbeatBeats=0,ambiguousBeats=0;const phases:number[]=[],halves=[0,0];
  for(let i=base;i<base+16;i++){
   const a=g[i]!,b=g[i+1]!,period=b-a;while(cursor<sorted.length&&sorted[cursor]!.timestampMs<a-30)cursor++;
   let j=cursor;const events:DrumTextureEvent[]=[];while(j<sorted.length&&sorted[j]!.timestampMs<b){events.push(sorted[j++]!);}
   if(events.some(e=>anchor(e)&&Math.abs(e.timestampMs-a)<=Math.max(30,period*.10)))anchorBeats++;
   const off=events.filter(e=>high(e)).map(e=>({e,phase:(e.timestampMs-a)/period})).filter(x=>x.phase>=.20&&x.phase<=.83);
   // A single cluster of transients, rather than counting a constant
   // sixteenth-note texture as a particular eighth-note feel.
   if(!off.length)continue;
   const q=median(off.map(x=>x.phase));
   if(off.some(x=>Math.abs(x.phase-q)>.07)){ambiguousBeats++;continue;}
   if(q<.36||q>.78)continue;
   uniqueOffbeatBeats++;
   const representative=[...off].sort((x,y)=>y.e.strength-x.e.strength)[0]!;
   if(!near(rh,representative.e.timestampMs,25))continue;
   matchedOffbeatBeats++;phases.push(q);halves[i-base<8?0:1]++;
  }
  const midpointShare=phases.filter(x=>x>=.45&&x<=.55).length/Math.max(1,phases.length),delayedShare=phases.filter(x=>x>=.61&&x<=.72).length/Math.max(1,phases.length),m=median(phases),mad=median(phases.map(x=>Math.abs(x-m)));
  let feel:SubdivisionFeel="unverified";
  if(anchorBeats>=8&&matchedOffbeatBeats>=8&&matchedOffbeatBeats>=.75*uniqueOffbeatBeats&&halves.every(x=>x>=3)&&ambiguousBeats<=2&&mad<=.035){
   if(midpointShare>=.8&&m>=.45&&m<=.55)feel="midpoint-eighth-like";
   if(delayedShare>=.8&&m>=.61&&m<=.72)feel="delayed-offbeat-like";
  }
  windows.push({startMs:g[base]!,endMs:g[base+16]!,beatCount:16,anchorBeats,uniqueOffbeatBeats,matchedOffbeatBeats,midpointShare,delayedShare,medianPhase:phases.length?m:null,phaseMad:phases.length?mad:null,feel});
 }
 const regions:GrooveSubdivisionRegion[]=[];
 for(let i=0;i<windows.length;){const a=windows[i]!;if(a.feel==="unverified"){i++;continue;}let j=i+1;while(j<windows.length&&windows[j]!.feel===a.feel&&windows[j-1]!.endMs===windows[j]!.startMs)j++;
  if(j-i>=3)regions.push({startMs:a.startMs,endMs:windows[j-1]!.endMs,feel:a.feel,windows:j-i,matchedBeats:windows.slice(i,j).reduce((s,w)=>s+w.matchedOffbeatBeats,0)});i=j;
 }
 return {windows,regions};
}

export type MeasuredSubdivisionFamily="straight-subdivision-candidate"|"three-part-subdivision-candidate"|"unverified";
type FamilyWindow={startMs:number;endMs:number;matchedEvents:number;matchedBeats:number;anchorBeats:number;rawCoverage:number;straightShare:number;threePartShare:number;ambiguousShare:number;family:MeasuredSubdivisionFamily};
type FamilyRegion={startMs:number;endMs:number;family:Exclude<MeasuredSubdivisionFamily,"unverified">;windows:number;matchedEvents:number};
const nearestDistance=(phase:number,grid:readonly number[])=>Math.min(...grid.map(x=>Math.abs(x-phase)));
/** Separate descriptor for dense subdivisions. Unlike the simple offbeat
 * test, retain multiple mid/high acoustic transients per beat. Require
 * measured beat anchors, independent raw coincidence, non-ambiguous
 * repeated support for one subdivision family on both halves. Never infer
 * actual drum instruments, meter, or tempo alias from this alone. */
export function measureRecurringSubdivisionFamilies(input:{beatGridMs:readonly number[];beatConfidence:number;durationMs:number;isolated:readonly DrumTextureEvent[];raw:readonly DrumTextureEvent[]}):{windows:FamilyWindow[];regions:FamilyRegion[]}{
 const {beatGridMs:g,beatConfidence,durationMs,isolated,raw}=input,empty={windows:[],regions:[]};
 if(!Number.isFinite(beatConfidence)||beatConfidence<.7||beatConfidence>1||!Number.isFinite(durationMs)||durationMs<45000||durationMs>540000||g.length<49||g.length>5000||g.some((t,i)=>!Number.isFinite(t)||t<0||t>durationMs+2||i>0&&t<=g[i-1]!))return empty;
 const intervals=g.slice(1).map((t,i)=>t-g[i]!),p=median(intervals);
 if(p<250||p>1500||intervals.some(t=>t<p*.65||t>p*1.35))return empty;
 const midHigh=(e:DrumTextureEvent)=>validEvent(e)&&(e.bands.includes("mid")||e.bands.includes("high"));
 const sorted=isolated.filter(validEvent).sort((a,b)=>a.timestampMs-b.timestampMs),rawTimes=raw.filter(midHigh).map(e=>e.timestampMs).sort((a,b)=>a-b),windows:FamilyWindow[]=[];
 let cursor=0;
 for(let base=0;base+16<g.length;base+=16){
  let anchorBeats=0,eligible=0;const observed:{phase:number;beat:number;family:"straight"|"three"|"ambiguous"|"none"}[]=[];
  for(let i=base;i<base+16;i++){
   const a=g[i]!,b=g[i+1]!,period=b-a;while(cursor<sorted.length&&sorted[cursor]!.timestampMs<a-30)cursor++;
   let j=cursor;const events:DrumTextureEvent[]=[];while(j<sorted.length&&sorted[j]!.timestampMs<b){events.push(sorted[j++]!);}
   if(events.some(e=>anchor(e)&&Math.abs(e.timestampMs-a)<=Math.max(30,period*.10)))anchorBeats++;
   for(const e of events){
    const f=(e.timestampMs-a)/period;if(!midHigh(e)||f<.10||f>.90)continue;eligible++;if(!near(rawTimes,e.timestampMs,25))continue;
    const s=nearestDistance(f,[.25,.5,.75]),t=nearestDistance(f,[1/3,2/3]),sf=s<=.055,tf=t<=.055;
    observed.push({phase:f,beat:i-base,family:sf&&tf?"ambiguous":sf?"straight":tf?"three":"none"});
   }
  }
  const n=observed.length,matchedBeats=new Set(observed.map(x=>x.beat)).size,rawCoverage=n/Math.max(1,eligible);
  const straightShare=observed.filter(x=>x.family==="straight").length/Math.max(1,n),threePartShare=observed.filter(x=>x.family==="three").length/Math.max(1,n),ambiguousShare=observed.filter(x=>x.family==="ambiguous").length/Math.max(1,n);
  const halfSupports=(family:"straight"|"three")=>[0,1].every(h=>{const rows=observed.filter(x=>Math.floor(x.beat/8)===h),ok=rows.filter(x=>x.family===family);return new Set(ok.map(x=>x.beat)).size>=4&&ok.length/Math.max(1,rows.length)>=.65;});
  const threeParts=[1/3,2/3].every(f=>new Set(observed.filter(x=>x.family==="three"&&Math.abs(x.phase-f)<=.055).map(x=>x.beat)).size>=3);
  let family:MeasuredSubdivisionFamily="unverified";
  if(anchorBeats>=8&&n>=12&&matchedBeats>=8&&rawCoverage>=.65&&ambiguousShare<=.20){
   if(straightShare>=.75&&threePartShare<=.20&&halfSupports("straight"))family="straight-subdivision-candidate";
   if(threePartShare>=.75&&straightShare<=.20&&threeParts&&halfSupports("three"))family="three-part-subdivision-candidate";
  }
  windows.push({startMs:g[base]!,endMs:g[base+16]!,matchedEvents:n,matchedBeats,anchorBeats,rawCoverage,straightShare,threePartShare,ambiguousShare,family});
 }
 const regions:FamilyRegion[]=[];
 for(let i=0;i<windows.length;){const a=windows[i]!;if(a.family==="unverified"){i++;continue;}let j=i+1;while(j<windows.length&&windows[j]!.family===a.family&&windows[j-1]!.endMs===windows[j]!.startMs)j++;
  if(j-i>=3)regions.push({startMs:a.startMs,endMs:windows[j-1]!.endMs,family:a.family,windows:j-i,matchedEvents:windows.slice(i,j).reduce((s,w)=>s+w.matchedEvents,0)});i=j;
 }
 return {windows,regions};
}

export type RecurringSubdivisionEvidence={family:Exclude<MeasuredSubdivisionFamily,"unverified">;supportedWindows:number;measuredWindows:number;matchedEvents:number;measuredCoverage:number;intervals:{startMs:number;endMs:number}[]};
/** Repeated non-adjacent evidence can identify a recurring subdivision
 * without pretending the unsupported sections use it. Opposing qualified
 * windows veto a single recurring-family statement. */
export function summarizeRecurringSubdivisionEvidence(windows:readonly FamilyWindow[],durationMs:number):RecurringSubdivisionEvidence|null{
 if(!Number.isFinite(durationMs)||durationMs<45000||windows.length<3||windows.some((w,i)=>!Number.isFinite(w.startMs)||!Number.isFinite(w.endMs)||w.startMs<0||w.endMs<=w.startMs||w.endMs>durationMs+2||i>0&&w.startMs<windows[i-1]!.endMs))return null;
 const supported=windows.filter(w=>w.family!=="unverified");
 if(supported.length<3||new Set(supported.map(w=>w.family)).size!==1||supported.some(w=>w.matchedEvents<12||w.matchedBeats<8||w.anchorBeats<8||w.rawCoverage<.65))return null;
 const first=supported[0]!,last=supported.at(-1)!,family=first.family;
 if(family==="unverified"||last.endMs-first.startMs<durationMs*.5||!supported.some(w=>w.endMs<=durationMs*.5)||!supported.some(w=>w.startMs>=durationMs*.5))return null;
 return {family,supportedWindows:supported.length,measuredWindows:windows.length,matchedEvents:supported.reduce((s,w)=>s+w.matchedEvents,0),measuredCoverage:supported.reduce((s,w)=>s+w.endMs-w.startMs,0)/durationMs,intervals:supported.map(({startMs,endMs})=>({startMs,endMs}))};
}

// Map measured source context through the same complete prepared-source crop
// used by the native role renderer. This is nominal planned exposure, not a
// measurement of the transformed audio or a statement of musical goodness.
import type {NativeRolePlacement} from "./native-lead-role-clock";
export type BoundRecurringSubdivisionEvidence={sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;sourceFrames:number;sampleRate:44100;evidence:RecurringSubdivisionEvidence};
type MappedRange={startFrame:number;endFrame:number};
const sha=(v:string)=>typeof v==="string"&&/^[a-f0-9]{64}$/i.test(v);
const frame=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function mapRecurringSubdivisionExposure(context:BoundRecurringSubdivisionEvidence,role:NativeRolePlacement,timelineFrames:number):MappedRange[]|null{
 const {evidence:e,sourceFrames:n}=context,m=role.preparedOutputFrames,ratio=m/n;
 if(!sha(context.sourceChecksumSha256)||!sha(context.drumChecksumSha256)||context.sourceId!==role.sourceId||context.sourceChecksumSha256!==role.sourceChecksumSha256||
    (role.role==="drums"&&context.drumChecksumSha256!==role.stemChecksumSha256)||context.sampleRate!==44100||!frame(n)||n===0||n!==role.preparedSourceFrames||
    !frame(m)||m===0||!frame(timelineFrames)||timelineFrames===0||!Number.isFinite(role.durationRatio)||role.durationRatio<=0||
    Math.abs(m-n*role.durationRatio)>2||role.warpPoints?.length||role.renderMode==="drum-variable-clock-v1"||!role.passes.length||role.passes.length>128||
    !e||!(e.family==="straight-subdivision-candidate"||e.family==="three-part-subdivision-candidate")||e.intervals.length<3||
    e.supportedWindows!==e.intervals.length||e.measuredWindows<e.supportedWindows||e.matchedEvents<12*e.supportedWindows)return null;
 const ranges:MappedRange[]=[];let lastSource=0,sourceCoverage=0;
 for(const i of e.intervals){
  const a=Math.ceil(i.startMs*44.1),b=Math.floor(i.endMs*44.1);
  if(!frame(a)||!frame(b)||a<lastSource||b<=a||b>n)return null;
  ranges.push({startFrame:a,endFrame:b});lastSource=b;sourceCoverage+=b-a;
 }
 if(!Number.isFinite(e.measuredCoverage)||Math.abs(e.measuredCoverage-sourceCoverage/n)>1e-4)return null;
 const out:MappedRange[]=[];let lastEnd=0;
 const gap=role.native?(role.nativeBackingRestartGapFrames??0):(role.restartGapFrames??0),ending=role.vocalEndingGapFrames??role.drumQuietTailGapFrames??0;
 if(!frame(gap)||!frame(ending)||gap>17640||ending>(role.drumQuietTailGapFrames!==undefined?22050:17640)||role.native&&role.durationRatio!==1)return null;
 for(const [index,p] of role.passes.entries()){
  if(!frame(p.timelineStartFrame)||!frame(p.durationFrames)||!frame(p.sourceDurationFrames)||p.sourceOffsetFrame!==0||!p.durationFrames||
     p.timelineStartFrame!==(index===0?role.entryFrame:lastEnd+(role.native&&index!==1?0:gap))||p.durationFrames>m||p.timelineStartFrame+p.durationFrames>timelineFrames||
     p.sourceDurationFrames>n||Math.abs(p.durationFrames-p.sourceDurationFrames*ratio)>2)return null;
  if(p.tempoMap){const points=p.tempoMap.points;if(points.length<2||points[0]?.sourceMs!==0||points[0]?.outputMs!==0||
    points.some((q,i)=>!Number.isFinite(q.sourceMs)||!Number.isFinite(q.outputMs)||q.sourceMs<0||q.outputMs<0||
      i>0&&(q.sourceMs<=points[i-1]!.sourceMs||q.outputMs<=points[i-1]!.outputMs)||Math.abs((q.outputMs-q.sourceMs*ratio)*44.1)>2)||
    Math.abs(points.at(-1)!.outputMs*44.1-p.durationFrames)>2)return null;}
  else if(!role.native||m!==n)return null;
  for(const s of ranges){const a=Math.ceil(s.startFrame*ratio),b=Math.min(p.durationFrames,Math.floor(Math.min(s.endFrame,p.sourceDurationFrames)*ratio));if(b>a)out.push({startFrame:p.timelineStartFrame+a,endFrame:p.timelineStartFrame+b});}
  lastEnd=p.timelineStartFrame+p.durationFrames;
 }
 if(role.native&&role.role==="vocals"?lastEnd!==n:lastEnd!==timelineFrames-ending)return null;
 return out;
}
export function compareMappedRecurringSubdivisions(input:{a:{context:BoundRecurringSubdivisionEvidence;role:NativeRolePlacement};b:{context:BoundRecurringSubdivisionEvidence;role:NativeRolePlacement};timelineFrames:number}){
 const {a,b,timelineFrames}=input;
 if(a.context.sourceId===b.context.sourceId||a.context.sourceChecksumSha256===b.context.sourceChecksumSha256)return null;
 const x=mapRecurringSubdivisionExposure(a.context,a.role,timelineFrames),y=mapRecurringSubdivisionExposure(b.context,b.role,timelineFrames);
 if(!x||!y)return null;
 const overlaps:MappedRange[]=[];let i=0,j=0;
 while(i<x.length&&j<y.length){const A=x[i]!,B=y[j]!,startFrame=Math.max(A.startFrame,B.startFrame),endFrame=Math.min(A.endFrame,B.endFrame);if(endFrame>startFrame)overlaps.push({startFrame,endFrame});if(A.endFrame<=B.endFrame)i++;else j++;}
 const comparedFrames=overlaps.reduce((sum,r)=>sum+r.endFrame-r.startFrame,0);
 if(comparedFrames<44100*8)return null;
 return {relation:a.context.evidence.family===b.context.evidence.family?"same-recurring-family" as const:"contrasting-recurring-families" as const,comparedFrames,overlaps,sourceFamilies:[a.context.evidence.family,b.context.evidence.family],selectedRoles:[a.role.role,b.role.role],interpretation:"planned-source-subdivision-context" as const};
}
