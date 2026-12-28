import {analyseDrumTexture,findRapidTextureRuns,type DrumTextureBand,type DrumTextureEvent} from "./drum-texture-context";
const SR=44100,BANDS=["low","low-mid","mid","high"] as const;
const q=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*p)]??null;
const valid=(e:DrumTextureEvent)=>Number.isFinite(e.timestampMs)&&e.timestampMs>=0&&e.strength>=.2&&e.strength<=1&&e.bands.length>0&&e.energyShares.length===4&&e.energyShares.every(x=>Number.isFinite(x)&&x>=0&&x<=1);
function texture(a:DrumTextureEvent,b:DrumTextureEvent){return Math.min(1,a.energyShares.reduce((s,x,i)=>s+Math.sqrt(x*b.energyShares[i]!),0));}
type Row={source:number;beforeMatched:number;afterMatched:number;lostPreviouslyMatched:number;beforeTimingP90Ms:number|null;afterTimingP90Ms:number|null;beforeTextureP10:number|null;afterTextureP10:number|null;beforeBandLevelErrorP90Db:number|null;afterBandLevelErrorP90Db:number|null};
type Match={source:DrumTextureEvent;output:DrumTextureEvent|null;error:number|null;texture:number|null;levelErrorDb:number|null};
/** One-to-one source-selected acoustic hits, scored separately in each band.
 * Adjacent output hits cannot both claim the same input event. Choose
 * nearest matching-band time, never the most convenient energy profile. */
function match(source:readonly DrumTextureEvent[],output:readonly DrumTextureEvent[],ratio:number,band:DrumTextureBand){
 const eligible=source.filter(e=>valid(e)&&e.bands.includes(band)),out=output.filter(e=>valid(e)&&e.bands.includes(band));
 let next=0;
 return eligible.map(s=>{
  const t=s.timestampMs*ratio;while(next<out.length&&out[next]!.timestampMs<t-30)next++;
  let best=-1,bestDist=Infinity;for(let i=next;i<out.length&&out[i]!.timestampMs<=t+30;i++){const d=Math.abs(out[i]!.timestampMs-t);if(d<bestDist){best=i;bestDist=d;}}
  const hit=best>=0?out[best]!:null;if(hit)next=best+1;
  return {source:s,output:hit,error:hit?bestDist:null,texture:hit?texture(s,hit):null,levelErrorDb:hit&&s.bandEnergyDb&&hit.bandEnergyDb?Math.abs(s.bandEnergyDb[BANDS.indexOf(band)]!-hit.bandEnergyDb[BANDS.indexOf(band)]!):null};
 });
}
function summary(a:Match[],b:Match[]):Row{
 const matched=(x:Match[])=>x.filter(y=>y.output!==null);
 const x=matched(a),y=matched(b);
 return {source:a.length,beforeMatched:x.length,afterMatched:y.length,lostPreviouslyMatched:a.filter((r,i)=>r.output&&!b[i]!.output).length,
 beforeTimingP90Ms:q(x.map(r=>r.error!),.9),afterTimingP90Ms:q(y.map(r=>r.error!),.9),beforeTextureP10:q(x.map(r=>r.texture!),.1),afterTextureP10:q(y.map(r=>r.texture!),.1),beforeBandLevelErrorP90Db:q(x.flatMap(r=>r.levelErrorDb!==null?[r.levelErrorDb]:[]),.9),afterBandLevelErrorP90Db:q(y.flatMap(r=>r.levelErrorDb!==null?[r.levelErrorDb]:[]),.9)};
}
/** Independently compare actual band events and dense percussion runs. No
 * claim that an acoustic band is a named percussion instrument or technique. */
export function compareDrumBandClock(source:readonly DrumTextureEvent[],before:readonly DrumTextureEvent[],after:readonly DrumTextureEvent[],sourceDurationMs:number,ratio:number){
 if(!Number.isFinite(sourceDurationMs)||sourceDurationMs<45000||!Number.isFinite(ratio)||ratio<.8||ratio>1.33)return null;
 const bandRows=BANDS.map(band=>{
  const x=match(source,before,ratio,band),y=match(source,after,ratio,band);
  return {band,quarters:Array.from({length:4},(_,k)=>{const inside=(r:Match)=>r.source.timestampMs>=k*sourceDurationMs/4&&r.source.timestampMs<(k+1)*sourceDurationMs/4;return summary(x.filter(inside),y.filter(inside));})};
 });
 const rapid=findRapidTextureRuns(source),rapidRows=rapid.map(run=>{
  const src=source.filter(e=>valid(e)&&e.timestampMs>=run.startMs&&e.timestampMs<=run.endMs&&(e.bands.includes("mid")||e.bands.includes("high")));
  // Count each grouped hit once, even when two bands are present.
  const choose=(events:readonly DrumTextureEvent[])=>{
   let last=-1;const out=events.filter(e=>valid(e)&&(e.bands.includes("mid")||e.bands.includes("high")));
   return src.map(s=>{const t=s.timestampMs*ratio;let best=-1,d=Infinity;for(let i=last+1;i<out.length;i++){
    if(out[i]!.timestampMs<t-30)continue;if(out[i]!.timestampMs>t+30)break;
    if(!out[i]!.bands.some(b=>s.bands.includes(b)))continue;const x=Math.abs(out[i]!.timestampMs-t);if(x<d){best=i;d=x;}
   }if(best>=0){last=best;return out[best]!.timestampMs;}return null;});
  };
  const x=choose(before),y=choose(after),gapErrors=(z:(number|null)[])=>z.slice(1).flatMap((t,i)=>t!==null&&z[i]!==null?[Math.abs(t-z[i]!-(src[i+1]!.timestampMs-src[i]!.timestampMs)*ratio)]:[]);
  return {startMs:run.startMs,endMs:run.endMs,source:src.length,beforeMatched:x.filter(t=>t!==null).length,afterMatched:y.filter(t=>t!==null).length,lostPreviouslyMatched:x.filter((t,i)=>t!==null&&y[i]===null).length,beforeGapP90Ms:q(gapErrors(x),.9),afterGapP90Ms:q(gapErrors(y),.9)};
 });
 return {bandRows,rapidRows};
}
/** Analyse each channel independently, never averaging away antiphase
 * cymbal energy or a quiet attack that is panned to one side. */
export function measureDrumBandClock(source:Float32Array,before:Float32Array,after:Float32Array,ratio:number){
 const frames=source.length/2;
 if(!Number.isSafeInteger(frames)||frames<SR*45||frames>SR*360||before.length!==Math.round(frames*ratio)*2||after.length!==before.length)return null;
 const analyse=(p:Float32Array,ch:number)=>{
  const mono=new Float32Array(Math.floor(p.length/4));
  for(let i=0;i<mono.length;i++)mono[i]=(p[i*4+ch]!+p[i*4+2+ch]!)/2;
  return analyseDrumTexture(mono).events;
 };
 const durationMs=frames/44.1;
 return [0,1].map(ch=>compareDrumBandClock(analyse(source,ch),analyse(before,ch),analyse(after,ch),durationMs,ratio));
}
export type DrumBandClockReport=NonNullable<ReturnType<typeof compareDrumBandClock>>;
/** Supplemental guard for fresh fits only. An aggregate attack improvement
 * cannot authorize a missing previously audible high/quiet hit or a
 * degraded dense run. A truly empty band/channel is not evidence. */
export function drumBandClockPreserved(reports:ReturnType<typeof measureDrumBandClock>):boolean{
 if(!reports||reports.length!==2||reports.some(x=>!x))return false;
 let witnessed=0;
 for(const report of reports){
  for(const band of report!.bandRows)for(const row of band.quarters){
   if(!row.source)continue;
   if(row.beforeMatched)witnessed+=row.beforeMatched;
   if(row.lostPreviouslyMatched||row.afterMatched<row.beforeMatched)return false;
   if(row.beforeMatched>=3){
    if(row.beforeTimingP90Ms===null||row.afterTimingP90Ms===null||row.afterTimingP90Ms>row.beforeTimingP90Ms+10||
       row.beforeTextureP10===null||row.afterTextureP10===null||row.afterTextureP10<row.beforeTextureP10-.04||
       row.beforeBandLevelErrorP90Db===null||row.afterBandLevelErrorP90Db===null||row.afterBandLevelErrorP90Db>row.beforeBandLevelErrorP90Db+1.5)return false;
   }
  }
  for(const run of report!.rapidRows){
   if(run.lostPreviouslyMatched||run.afterMatched<run.beforeMatched||
    run.beforeGapP90Ms!==null&&(run.afterGapP90Ms===null||run.afterGapP90Ms>run.beforeGapP90Ms+10))return false;
  }
 }
 return witnessed>=24;
}
