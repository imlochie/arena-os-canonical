/** Actual acoustic quiet intervals, not lyrics, inferred syllables, or
 * places to fabricate silence. Measure at 20 ms source boundaries with a
 * conservative dynamic threshold, require active vocal on both sides. */
export type VocalQuietGap={startMs:number;endMs:number;maxDb:number;beforeActiveMs:number;afterActiveMs:number};
export type VocalGapTrack={durationMs:number;thresholdDb:number;gaps:VocalQuietGap[]};
export function measureVocalQuietGaps(pcm:Float32Array,sampleRate:number,thresholdOverride?:number):VocalGapTrack|null{
 if(!Number.isFinite(sampleRate)||sampleRate<8000||pcm.length%2||pcm.length<sampleRate*4)return null;
 const frames=Math.round(sampleRate*.02),block=frames*2,step=frames/sampleRate*1000,db:number[]=[];
 for(let i=0;i+block<=pcm.length;i+=block){let sum=0;for(let j=i;j<i+block;j++){const x=pcm[j]!;if(!Number.isFinite(x))return null;sum+=x*x;}db.push(10*Math.log10(Math.max(1e-20,sum/block)));}
 const sorted=[...db].sort((a,b)=>a-b),p90=sorted[Math.floor(.9*sorted.length)]!;
 if(!Number.isFinite(p90)||p90< -48)return null;
 const threshold=thresholdOverride??Math.min(-45,p90-28);
 if(!Number.isFinite(threshold)||threshold> -42||threshold< -100)return null;
 const activeThreshold=Math.max(-45,p90-18),gaps:VocalQuietGap[]=[];
 const check=(a:number,b:number)=>{let count=0;for(let i=Math.max(0,a);i<Math.min(db.length,b);i++)if(db[i]!>=activeThreshold)count++;return count*step;};
 const radius=Math.round(400/step);
 for(let i=0;i<db.length;){if(db[i]!>threshold){i++;continue;}let end=i+1,maxDb=db[i]!;while(end<db.length&&db[end]!<=threshold){maxDb=Math.max(maxDb,db[end]!);end++;}
  // Do not assume global track edges are between phrases.
  if(i>0&&end<db.length&&(end-i)*step>=180){const beforeActiveMs=check(i-radius,i),afterActiveMs=check(end,end+radius);if(beforeActiveMs>=100&&afterActiveMs>=100)gaps.push({startMs:i*step,endMs:end*step,maxDb,beforeActiveMs,afterActiveMs});}
  i=end;
 }
 return {durationMs:pcm.length/2/sampleRate*1000,thresholdDb:threshold,gaps};
}
type MapPoint={sourceMs:number;outputMs:number};
const validMap=(p:readonly MapPoint[])=>p.length>=2&&p[0]!.sourceMs===0&&p[0]!.outputMs===0&&p.every((q,i)=>Number.isFinite(q.sourceMs)&&Number.isFinite(q.outputMs)&&(!i||q.sourceMs>p[i-1]!.sourceMs&&q.outputMs>p[i-1]!.outputMs));
function at(p:readonly MapPoint[],t:number){const i=p.findIndex(q=>q.sourceMs>=t);if(i<0)return null;if(!i)return p[0]!.outputMs;const a=p[i-1]!,b=p[i]!;return a.outputMs+(b.outputMs-a.outputMs)*(t-a.sourceMs)/(b.sourceMs-a.sourceMs);}
/** Compare source gaps with actual prepared vocal. A low-energy pause that
 * cannot be mapped or matched is unverified, not permission to cut or warp. */
export function comparePreparedVocalGaps(source:VocalGapTrack,prepared:VocalGapTrack,points:readonly MapPoint[]){
 if(!validMap(points)||Math.abs(points.at(-1)!.sourceMs-source.durationMs)>2||Math.abs(points.at(-1)!.outputMs-prepared.durationMs)>2||
  !Number.isFinite(source.thresholdDb)||source.thresholdDb!==prepared.thresholdDb)return null;
 const rows=source.gaps.flatMap(g=>{const a=at(points,g.startMs),b=at(points,g.endMs);if(a===null||b===null||b-a<160)return [];
  const candidates=prepared.gaps.filter(x=>Math.abs(x.startMs-a)<=100&&Math.abs(x.endMs-b)<=100).sort((x,y)=>(Math.abs(x.startMs-a)+Math.abs(x.endMs-b))-(Math.abs(y.startMs-a)+Math.abs(y.endMs-b)));
  const match=candidates[0],startError=match?match.startMs-a:null,endError=match?match.endMs-b:null,lengthError=match?match.endMs-match.startMs-(b-a):null;
  return [{sourceStartMs:g.startMs,sourceEndMs:g.endMs,expectedStartMs:a,expectedEndMs:b,actualStartMs:match?.startMs??null,actualEndMs:match?.endMs??null,startErrorMs:startError,endErrorMs:endError,lengthErrorMs:lengthError,
   status:match&&candidates.length===1&&Math.abs(startError!)<=60&&Math.abs(endError!)<=60&&Math.abs(lengthError!)<=60?"preserved" as const:"unverified" as const}];
 });
 return {thresholdDb:source.thresholdDb,measured:rows.length,preserved:rows.filter(r=>r.status==="preserved").length,rows};
}
