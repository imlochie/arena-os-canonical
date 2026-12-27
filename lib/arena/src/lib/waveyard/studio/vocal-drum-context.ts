import type { RapidTextureRun } from "./drum-texture-context";
export type DrumPhraseContext={sourceStartMs:number;sourceEndMs:number;targetStartMs:number;targetEndMs:number;nativeRunShare:number;targetRunShare:number;status:"native-density-preserved"|"new-rapid-context"|"lower-rapid-context"|"similar-rapid-context"};
const gridValid=(g:readonly number[])=>g.length>=2&&g.every((x,i)=>Number.isFinite(x)&&x>=0&&(!i||x>g[i-1]!));
function position(g:readonly number[],t:number){
 if(t<g[0]!||t>g.at(-1)!)return null;
 let l=0,r=g.length-1;while(r-l>1){const m=(l+r)>>>1;if(g[m]!<=t)l=m;else r=m;}
 return l+(t-g[l]!)/(g[l+1]!-g[l]!);
}
function time(g:readonly number[],index:number){
 const i=Math.floor(index),f=index-i;
 return i>=0&&i<g.length&&(f===0||i+1<g.length)?g[i]!+f*((g[i+1]??g[i]!)-g[i]!):null;
}
function share(runs:readonly RapidTextureRun[],start:number,end:number){
 const clipped=runs.flatMap(r=>{const a=Math.max(start,r.startMs),b=Math.min(end,r.endMs);return a<b?[{a,b}]:[]}).sort((a,b)=>a.a-b.a);
 let total=0,at=start;
 for(const r of clipped){if(r.b<=at)continue;total+=r.b-Math.max(at,r.a);at=r.b;}
 return Math.min(1,total/(end-start));
}
/** Compare texture occupancy around the singer's original phrases at a
 * candidate beat-map position. Not a score for every syllable; a new
 * rapid context is an inspection cue, never proof the song is out of time. */
export function compareVocalDrumContext(input:{phrases:readonly {startMs:number;endMs:number}[];donorGrid:readonly number[];leadGrid:readonly number[];shift:number;donorRuns:readonly RapidTextureRun[];leadRuns:readonly RapidTextureRun[]}){
 const {phrases,donorGrid,leadGrid,shift,donorRuns,leadRuns}=input;
 if(!gridValid(donorGrid)||!gridValid(leadGrid)||!Number.isInteger(shift))return null;
 const valid=(r:{startMs:number;endMs:number})=>Number.isFinite(r.startMs)&&Number.isFinite(r.endMs)&&r.endMs>r.startMs&&r.startMs>=0;
 if(![...donorRuns,...leadRuns].every(valid))return null;
 const rows:DrumPhraseContext[]=[];
 for(const p of phrases){
  if(!valid(p)||p.endMs-p.startMs<200)continue;
  const a=position(donorGrid,p.startMs),b=position(donorGrid,p.endMs);
  if(a===null||b===null)continue;
  const from=time(leadGrid,a+shift),to=time(leadGrid,b+shift);
  if(from===null||to===null||to<=from)continue;
  const nativeRunShare=share(donorRuns,p.startMs,p.endMs),targetRunShare=share(leadRuns,from,to);
  const status=nativeRunShare>=.2&&Math.abs(nativeRunShare-targetRunShare)<=.15?"native-density-preserved":
   targetRunShare-nativeRunShare>=.2?"new-rapid-context":nativeRunShare-targetRunShare>=.2?"lower-rapid-context":"similar-rapid-context";
  rows.push({sourceStartMs:p.startMs,sourceEndMs:p.endMs,targetStartMs:from,targetEndMs:to,nativeRunShare,targetRunShare,status});
 }
 if(rows.length<3||rows.length<phrases.filter(p=>valid(p)&&p.endMs-p.startMs>=200).length*.75)return null;
 const newBusy=rows.filter(x=>x.status==="new-rapid-context");
 const nativePreserved=rows.filter(x=>x.status==="native-density-preserved");
 return {coverage:rows.length/Math.max(1,phrases.filter(p=>valid(p)&&p.endMs-p.startMs>=200).length),phraseCount:rows.length,newRapidContextCount:newBusy.length,nativeDensityPreservedCount:nativePreserved.length,mostChanged:newBusy.sort((a,b)=>(b.targetRunShare-b.nativeRunShare)-(a.targetRunShare-a.nativeRunShare)).slice(0,8)};
}

/** Finer inspection of actual source-relative attacks (or independently
 * corroborated local word onsets), rather than averaging a dense verse.
 * A contact is not necessarily a conflict: preserving native coexistence
 * can be desirable. Output remains evidence only. */
export function compareVocalDrumAttackContext(input:{sourceAttackMs:readonly number[];donorGrid:readonly number[];leadGrid:readonly number[];shift:number;donorRuns:readonly {startMs:number;endMs:number}[];leadRuns:readonly {startMs:number;endMs:number}[]}){
 const {sourceAttackMs,donorGrid,leadGrid,shift,donorRuns,leadRuns}=input;
 if(!gridValid(donorGrid)||!gridValid(leadGrid)||!Number.isInteger(shift)||[...donorRuns,...leadRuns].some(r=>!Number.isFinite(r.startMs)||!Number.isFinite(r.endMs)||r.endMs<=r.startMs))return null;
 const valid=sourceAttackMs.filter(x=>Number.isFinite(x)&&x>=0).sort((a,b)=>a-b).filter((x,i,a)=>!i||x-a[i-1]!>=35);
 const hit=(runs:readonly {startMs:number;endMs:number}[],t:number)=>runs.some(r=>t>=r.startMs-45&&t<=r.endMs+45);
 const rows=valid.flatMap(sourceMs=>{const a=position(donorGrid,sourceMs);if(a===null)return [];const targetMs=time(leadGrid,a+shift);return targetMs===null?[]:[{sourceMs,targetMs,native:hit(donorRuns,sourceMs),target:hit(leadRuns,targetMs)}];});
 if(rows.length<20||rows.length<.8*valid.length)return null;
 const newlyExposed=rows.filter(r=>!r.native&&r.target),preserved=rows.filter(r=>r.native&&r.target),nativeOnly=rows.filter(r=>r.native&&!r.target);
 return {eligible:valid.length,measured:rows.length,nativeRapidContacts:preserved.length+nativeOnly.length,targetRapidContacts:preserved.length+newlyExposed.length,newlyExposedCount:newlyExposed.length,preservedCount:preserved.length,firstNewlyExposed:newlyExposed.slice(0,12)};
}

/** Compare the actual candidate output clock, not a nominal beat shift.
 * The supplied map is a complete, monotone source/output mapping; this
 * is still inspection evidence for that candidate, never a retiming rule. */
export function compareMappedVocalDrumContext(input:{
 phrases:readonly {startMs:number;endMs:number}[];
 sourceAttackMs:readonly number[];
 points:readonly {sourceMs:number;outputMs:number}[];
 entryMs:number;
 donorRuns:readonly RapidTextureRun[];
 leadRuns:readonly RapidTextureRun[];
}){
 const {points,entryMs,...rest}=input;
 if(!Number.isFinite(entryMs)||entryMs<0||points.length<2||points[0]!.sourceMs!==0||points[0]!.outputMs!==0)return null;
 const donorGrid=points.map(p=>p.sourceMs),leadGrid=points.map(p=>entryMs+p.outputMs);
 if(!gridValid(donorGrid)||!gridValid(leadGrid))return null;
 const phrases=compareVocalDrumContext({...rest,donorGrid,leadGrid,shift:0});
 const attacks=compareVocalDrumAttackContext({...rest,donorGrid,leadGrid,shift:0});
 return phrases||attacks?{scope:"candidate-clock" as const,entryMs,sourceEndMs:donorGrid.at(-1)!,targetEndMs:leadGrid.at(-1)!,phrases,attacks}:null;
}
/** Energy attacks on existing interleaved stereo, not syllables or lyrics.
 * Match the 20 ms source-energy diagnostic and keep silence excluded. */
export function measureVocalEnergyAttacks(pcm:Float32Array,sampleRate:number):number[]{
 if(!Number.isFinite(sampleRate)||sampleRate<=0||pcm.length%2!==0)return [];
 const block=Math.round(sampleRate*.02)*2;
 if(block<2||pcm.length<block*10)return [];
 const db:number[]=[];
 for(let i=0;i+block<=pcm.length;i+=block){
  let power=0;for(let j=i;j<i+block;j++){const x=pcm[j]!;if(!Number.isFinite(x))return [];power+=x*x;}
  db.push(10*Math.log10(Math.max(1e-20,power/block)));
 }
 const sorted=[...db].sort((a,b)=>a-b),threshold=Math.max(-45,sorted[Math.floor(.9*sorted.length)]!-24);
 const rise=db.map((v,i)=>i>1?v-(db[i-1]!+db[i-2]!)/2:0),attacks:number[]=[];
 let last=-999;
 for(let i=2;i+1<db.length;i++){
  const ms=(i+.5)*block/sampleRate/2*1000;
  if(ms-last>=80&&db[i]!>=threshold&&rise[i]!>=3&&rise[i]!>=rise[i-1]!&&rise[i]!>rise[i+1]!){attacks.push(ms);last=ms;}
 }
 return attacks;
}
/** A distinct report for same-pulse-changing-texture regions. Conditional
 * on the source meter hypotheses, not a percussion technique verdict. */
export function compareMappedBandPatternContacts(input:{
 sourceAttackMs:readonly number[];points:readonly {sourceMs:number;outputMs:number}[];
 entryMs:number;nativeRegions:readonly {startMs:number;endMs:number}[];
 targetRegions:readonly {startMs:number;endMs:number}[];
}){
 const {points,entryMs,nativeRegions,targetRegions,sourceAttackMs}=input;
 if(!Number.isFinite(entryMs)||entryMs<0||points.length<2||points[0]!.sourceMs!==0||points[0]!.outputMs!==0)return null;
 const result=compareVocalDrumAttackContext({sourceAttackMs,donorGrid:points.map(p=>p.sourceMs),
   leadGrid:points.map(p=>entryMs+p.outputMs),shift:0,donorRuns:nativeRegions,leadRuns:targetRegions});
 if(!result)return null;
 return {scope:"candidate-clock-four-beat-hypotheses" as const,measured:result.measured,eligible:result.eligible,
  nativeTextureContacts:result.nativeRapidContacts,targetTextureContacts:result.targetRapidContacts,
  newlyExposedContacts:result.newlyExposedCount,preservedContacts:result.preservedCount,
  firstNewlyExposed:result.firstNewlyExposed};
}