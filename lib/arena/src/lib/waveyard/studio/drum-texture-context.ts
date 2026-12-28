import {fftInPlace,ANALYSIS_PCM_RATE} from "../worker-local/analysis-engine";
export type DrumTextureBand="low"|"low-mid"|"mid"|"high";
type Bands=[number,number,number,number];
export type DrumBandAttack={band:DrumTextureBand;timestampMs:number;strength:number;energyShare:number};
export type DrumTextureEvent={
 timestampMs:number;strength:number;
 bands:DrumTextureBand[];
 energyShares:Bands;
 /** Absolute per-band energy in the measured event window, before normalization. */
 bandEnergyDb?:Bands;
 /** Exact band novelty peak, not the timestamp of whichever simultaneous
  * band was loudest. The grouped event remains useful for texture labels. */
 bandAttacks?:DrumBandAttack[];
 highDecayDb100ms:number|null;
 texture:"low-impact"|"broad-impact"|"high-attack"|"mixed";
};
export type DrumTextureWindow={startMs:number;endMs:number;rmsDb:number;eventCount:number;bandAttacks:Record<DrumTextureBand,number>;highSustainShare:number|null};
const NAMES=["low","low-mid","mid","high"] as const;
const db=(x:number)=>10*Math.log10(Math.max(1e-20,x));
const percentile=(a:Float32Array,p:number)=>{const v=Float32Array.from(a).sort();return v[Math.min(v.length-1,Math.floor(p*v.length))]??0;};
/** Acoustic descriptors, not drum-instrument names. A low impact can be
 * bleed, and a high attack can be snare, hat or cymbal. Require independent
 * evidence before ever treating it as a kick/snare/hat technique. */
export function drumTextureLabel(bands:readonly DrumTextureBand[],shares:readonly number[]):DrumTextureEvent["texture"]{
 if(shares.length!==4||shares.some(x=>!Number.isFinite(x)||x<0||x>1)||Math.abs(shares.reduce((a,b)=>a+b,0)-1)>.01)return "mixed";
 if(bands.includes("low")&&shares[0]!>=.65)return "low-impact";
 if(bands.includes("high")&&shares[3]!>=.50&&shares[0]!<.15)return "high-attack";
 if(bands.includes("mid")&&bands.includes("high")&&shares[1]!+shares[2]!>=.35&&shares[3]!>=.15&&shares[0]!<.35)return "broad-impact";
 return "mixed";
}
/** One FFT pass across the original full isolated drum stem at its verified
 * source clock. Separate absolute power and relative novelty; quiet leakage
 * does not create a technique. Simultaneous bands are retained explicitly.
 * This module produces metadata only and does not synthesize or modify PCM. */
export function analyseDrumTexture(pcm:Float32Array){
 const sr=ANALYSIS_PCM_RATE,size=1024,hop=Math.round(sr*.01),center=size/2,frameMs=hop/sr*1000;
 if(pcm.length<sr||!pcm.every(Number.isFinite))return {events:[] as DrumTextureEvent[],windows:[] as DrumTextureWindow[]};
 const length=Math.floor((pcm.length-size)/hop)+1,win=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)));
 const scale=win.reduce((a,b)=>a+b,0),r=new Float64Array(size),im=new Float64Array(size),prior=new Float64Array(size/2),current=new Float64Array(4),change=new Float64Array(4);
 const powers=Array.from({length:4},()=>new Float32Array(length)),flux=Array.from({length:4},()=>new Float32Array(length)),rms=new Float32Array(length);
 const bins=Array.from({length:size/2},(_,i)=>{const hz=i*sr/size;return hz<40||hz>10000?-1:hz<180?0:hz<800?1:hz<3500?2:3;});
 for(let i=0;i<length;i++){
  let square=0;for(let j=0;j<size;j++){const v=pcm[i*hop+j]!;square+=v*v;r[j]=v*win[j]!;im[j]=0;}rms[i]=square/size;
  fftInPlace(r,im);current.fill(0);change.fill(0);
  for(let k=1;k<size/2;k++){const b=bins[k]!;if(b<0)continue;const power=(r[k]!**2+im[k]!**2)*4/(scale*scale);
   current[b]!+=power;change[b]!+=i?Math.max(0,power-prior[k]!):0;prior[k]=power;}
  for(let b=0;b<4;b++){powers[b]![i]=current[b]!;flux[b]![i]=change[b]!;}
 }
 const overallGate=Math.max(10**(-45/10),percentile(rms,.9)*.0025);
 const peakBands=flux.map(x=>percentile(x,.95)),bandPowers=powers.map(x=>percentile(x,.9));
 const candidates:{frame:number;band:number;strength:number}[]=[];
 for(let b=0;b<4;b++){
  const f=flux[b]!,p=powers[b]!,threshold=Math.max(1e-9,peakBands[b]!*.45),floor=Math.max(1e-9,bandPowers[b]!*.01);
  let last=-999;
  for(let i=2;i<length-3;i++){
   const v=f[i]!,near=Math.max(rms[i-1]!,rms[i]!,rms[i+1]!);
   if(i-last<4||near<overallGate||p[i]!<floor||v<threshold||v<f[i-1]!||v<=f[i+1]!)continue;
   const base=(f[i-2]!+f[i+2]!)/2;if(v-base<threshold*.33)continue;
   const localPrevious=(p[i-2]!+p[i-1]!)/2;
   if(v/Math.max(p[i]!+localPrevious,1e-9)<.12)continue;
   candidates.push({frame:i,band:b,strength:Math.min(1,v/Math.max(1e-9,peakBands[b]!))});last=i;
  }
 }
 candidates.sort((a,b)=>a.frame-b.frame||b.strength-a.strength);
 const events:DrumTextureEvent[]=[];
 for(let i=0;i<candidates.length;){
  const start=candidates[i]!.frame,group=candidates.slice(i,i+1);i++;
  while(i<candidates.length&&candidates[i]!.frame-start<=2){group.push(candidates[i]!);i++;}
  const strongest=group.reduce((a,b)=>a.strength>=b.strength?a:b),f=strongest.frame;
  const bands=[...new Set(group.map(x=>NAMES[x.band]!))],power=powers.map(a=>Math.max(a[f-1]??0,a[f]??0,a[f+1]??0)),sum=power.reduce((a,b)=>a+b,0);
  if(sum<=1e-10)continue;
  const energyShares=power.map(p=>p/sum) as Bands;
  const after=Math.round(100/frameMs),highDecayDb100ms=bands.includes("high")&&f+after<length?db(powers[3]![f+after]!)-db(power[3]!):null;
  const bandAttacks=group.map(({frame,band,strength})=>{
   const at=powers.map(a=>Math.max(a[frame-1]??0,a[frame]??0,a[frame+1]??0));
   const total=at.reduce((a,b)=>a+b,0);
   return {band:NAMES[band]!,timestampMs:Math.round(frame*frameMs+center/sr*1000),strength,energyShare:total>0?at[band]!/total:0};
  });
  events.push({timestampMs:Math.round(f*frameMs+center/sr*1000),strength:strongest.strength,bands,energyShares,bandEnergyDb:power.map(db) as Bands,bandAttacks,highDecayDb100ms,texture:drumTextureLabel(bands,energyShares)});
 }
 const windows:DrumTextureWindow[]=[];
 for(let start=0;start<pcm.length;start+=sr){
  const end=Math.min(pcm.length,start+sr),startMs=start/sr*1000,endMs=end/sr*1000;
  let power=0;for(let i=start;i<end;i++)power+=pcm[i]!**2;
  const hits=events.filter(x=>x.timestampMs>=startMs&&x.timestampMs<endMs),bandAttacks={low:0,"low-mid":0,mid:0,high:0};
  const highs=hits.filter(x=>x.highDecayDb100ms!==null);
  for(const hit of hits)for(const b of hit.bands)bandAttacks[b]++;
  windows.push({startMs,endMs,rmsDb:db(power/(end-start)),eventCount:hits.length,bandAttacks,highSustainShare:highs.length?highs.filter(x=>x.highDecayDb100ms!>=-6).length/highs.length:null});
 }
 return {events,windows};
}

export type DrumTextureTransition={atMs:number;kind:"level-rise"|"level-drop"|"texture-shift";deltaDb:number;bandShareDistance:number};
/** Sustained transitions, tested against two measured windows on each side.
 * Events do not establish a semantic verse, count-in or fill by themselves. */
export function findDrumTextureTransitions(windows:readonly DrumTextureWindow[]):DrumTextureTransition[]{
 const blend=(w:readonly DrumTextureWindow[])=>{const p=w.reduce((a,v)=>a+10**(v.rmsDb/10),0)/w.length;
  const counts=NAMES.map(b=>w.reduce((a,v)=>a+v.bandAttacks[b],0)),n=counts.reduce((a,b)=>a+b,0);return {db:db(p),counts,n};};
 const result:DrumTextureTransition[]=[];
 for(let i=2;i+1<windows.length;i++){
  const left=windows.slice(i-2,i),right=windows.slice(i,i+2);
  if([...left,...right].some(w=>!Number.isFinite(w.rmsDb)||w.endMs-w.startMs<900)||Math.abs(left[1]!.endMs-right[0]!.startMs)>1)continue;
  const a=blend(left),b=blend(right),deltaDb=b.db-a.db;
  const distance=a.n>=6&&b.n>=6?a.counts.reduce((s,n,j)=>s+Math.abs(n/a.n-b.counts[j]!/b.n),0)/2:0;
  const persistent=deltaDb>0?Math.min(...right.map(w=>w.rmsDb))-Math.max(...left.map(w=>w.rmsDb)):Math.min(...left.map(w=>w.rmsDb))-Math.max(...right.map(w=>w.rmsDb));
  let kind:DrumTextureTransition["kind"]|null=null;
  if(Math.abs(deltaDb)>=6&&persistent>=3&&Math.max(a.db,b.db)>=-35)kind=deltaDb>0?"level-rise":"level-drop";
  else if(distance>=.35&&Math.min(a.db,b.db)>=-35&&a.n>=6&&b.n>=6){
   const firstLeft=blend([left[0]!]),secondLeft=blend([left[1]!]),firstRight=blend([right[0]!]),secondRight=blend([right[1]!]);
   const dist=(p:ReturnType<typeof blend>,q:ReturnType<typeof blend>)=>p.n&&q.n?p.counts.reduce((s,n,j)=>s+Math.abs(n/p.n-q.counts[j]!/q.n),0)/2:1;
   if(dist(firstLeft,secondLeft)<=.22&&dist(firstRight,secondRight)<=.22)kind="texture-shift";
  }
  if(kind)result.push({atMs:right[0]!.startMs,kind,deltaDb,bandShareDistance:distance});
 }
 return result;
}

export type RapidTextureRun={startMs:number;endMs:number;eventCount:number;medianGapMs:number;bands:DrumTextureBand[];densityContrast:number;kind:"rapid-percussion-run-candidate"};
/** Short, dense runs of measured mid/high transients, not proof of a played
 * drum roll. Preserve a source's own contrast: a constantly busy pattern
 * should not be labelled as a series of fills. */
export function findRapidTextureRuns(events:readonly DrumTextureEvent[]):RapidTextureRun[]{
 const e=events.filter(x=>Number.isFinite(x.timestampMs)&&x.timestampMs>=0).sort((a,b)=>a.timestampMs-b.timestampMs);
 const runs:RapidTextureRun[]=[];
 const midHigh=(x:DrumTextureEvent)=>x.bands.includes("mid")||x.bands.includes("high");
 for(let i=0;i<e.length;){
  if(!midHigh(e[i]!)){i++;continue;}
  let j=i+1;while(j<e.length&&midHigh(e[j]!)&&e[j]!.timestampMs-e[j-1]!.timestampMs>=35&&e[j]!.timestampMs-e[j-1]!.timestampMs<=110)j++;
  const group=e.slice(i,j),startMs=group[0]!.timestampMs,endMs=group.at(-1)!.timestampMs,span=endMs-startMs;
  if(group.length>=4&&span>=120&&span<=1800){
   const n=e.filter(x=>midHigh(x)&&((x.timestampMs>=startMs-1500&&x.timestampMs<startMs)||(x.timestampMs>endMs&&x.timestampMs<=endMs+1500))).length;
   const contrast=(group.length/(span/1000))/Math.max(1,n/3);
   const gaps=group.slice(1).map((x,k)=>x.timestampMs-group[k]!.timestampMs).sort((a,b)=>a-b);
   const bands=NAMES.filter(b=>group.filter(x=>x.bands.includes(b)).length>=2);
   if(contrast>=1.8&&bands.some(b=>b==="mid"||b==="high"))runs.push({startMs,endMs,eventCount:group.length,medianGapMs:gaps[Math.floor(gaps.length/2)]!,bands:[...bands],densityContrast:contrast,kind:"rapid-percussion-run-candidate"});
  }
  i=j;
 }
 return runs;
}
