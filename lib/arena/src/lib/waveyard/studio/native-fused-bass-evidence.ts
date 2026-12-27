import {fftInPlace} from "../worker-local/analysis-engine";
type Envelope={values:Float32Array;frameMs:number;originMs:number};
const quantile=(a:number[],q:number)=>{const v=[...a].sort((u,v)=>u-v),at=(v.length-1)*q,i=Math.floor(at);return v[i]!+(v[Math.min(v.length-1,i+1)]!-v[i]!)*(at-i);};
/** Broad-band source novelty is robust to the intentional bass pitch change.
 * Same windows and band definitions for every source/candidate. */
export function broadBandAttackEnvelope(stereo:Float32Array):Envelope{
 const sr=11025,size=512,hop=110,frames=Math.floor(stereo.length/8),pcm=new Float32Array(frames);
 for(let i=0;i<frames;i++){let sum=0;for(let j=0;j<8;j++)sum+=stereo[i*8+j]!;pcm[i]=sum/8;}
 const n=Math.max(0,Math.floor((frames-size)/hop)+1),energy=Array.from({length:4},()=>new Float32Array(n));
 const edges=[30,180,600,1600,5000],bins=Array.from({length:size/2},(_,k)=>edges.findIndex((edge,i)=>i<4&&k*sr/size>=edge&&k*sr/size<edges[i+1]!));
 const win=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/size)),norm=win.reduce((a,b)=>a+b,0),re=new Float64Array(size),im=new Float64Array(size),sums=new Float64Array(4);
 for(let i=0;i<n;i++){
  for(let j=0;j<size;j++){re[j]=pcm[i*hop+j]!*win[j]!;im[j]=0;}
  fftInPlace(re,im);sums.fill(0);
  for(let j=1;j<size/2;j++){const b=bins[j]!;if(b>=0)sums[b]!+=re[j]!**2+im[j]!**2;}
  for(let b=0;b<4;b++)energy[b]![i]=Math.sqrt(sums[b]!)/norm;
 }
 const out=new Float32Array(n);
 for(const band of energy){
  if(!n)continue;const sorted=Float32Array.from(band).sort(),scale=Math.max(1e-5,sorted[Math.floor(.95*(n-1))]!);
  let prior=Math.log1p(20*band[0]!/scale);const flux=new Float32Array(n);
  for(let i=1;i<n;i++){const v=Math.log1p(20*band[i]!/scale);flux[i]=Math.max(0,v-prior);prior=v;}
  const ss=Float32Array.from(flux).sort(),q=Math.max(.05,ss[Math.floor(.95*(n-1))]!);
  for(let i=0;i<n;i++)out[i]!+=Math.min(4,flux[i]!/q)/4;
 }
 return {values:out,frameMs:hop/sr*1000,originMs:size/(2*sr)*1000};
}
function at(e:Envelope,ms:number){const x=(ms-e.originMs)/e.frameMs,j=Math.floor(x);if(j<0||j+1>=e.values.length)return 0;return e.values[j]!+(e.values[j+1]!-e.values[j]!)*(x-j);}
type Match={lagMs:number;corr:number;margin:number};
function matchWindow(src:Envelope,dst:Envelope,center:number,ratio:number):{active:boolean;match:Match|null}{
 const a=Array.from({length:80},(_,i)=>at(src,(center+(i-40)*10)/ratio));
 const m=a.reduce((x,y)=>x+y,0)/a.length,z=a.map(x=>x-m),norm=Math.hypot(...z);
 if(norm<.6)return {active:false,match:null};
 const scores=Array.from({length:31},(_,j)=>{
  const b=Array.from({length:80},(_,i)=>at(dst,center+(i-40+j-15)*10));
  const m=b.reduce((x,y)=>x+y,0)/b.length,v=b.map(x=>x-m);return z.reduce((x,y,i)=>x+y*v[i]!,0)/Math.max(1e-8,norm*Math.hypot(...v));
 });
 const best=scores.indexOf(Math.max(...scores)),other=Math.max(...scores.filter((_,i)=>Math.abs(i-best)>=4)),margin=scores[best]!-other;
 return {active:true,match:best>0&&best<30&&scores[best]!>=.45&&margin>=.08?{lagMs:(best-15)*10,corr:scores[best]!,margin}:null};
}
export function pairedAttackQuarters(input:{sourceBass:Envelope;sourceDrums:Envelope;preparedBass:Envelope;preparedDrums:Envelope;durationMs:number;ratio:number}){
 const q=Array.from({length:4},()=>({active:0,relative:[] as number[],bass:[] as number[],drums:[] as number[]}));
 if(!Number.isFinite(input.durationMs)||input.durationMs<45000||!Number.isFinite(input.ratio)||input.ratio<=0)return null;
 for(let t=900;t<input.durationMs-900;t+=1000){
  const b=matchWindow(input.sourceBass,input.preparedBass,t,input.ratio),d=matchWindow(input.sourceDrums,input.preparedDrums,t,input.ratio),r=q[Math.min(3,Math.floor(4*t/input.durationMs))]!;
  if(b.active&&d.active)r.active++;
  if(b.match&&d.match){r.relative.push(Math.abs(b.match.lagMs-d.match.lagMs));r.bass.push(Math.abs(b.match.lagMs));r.drums.push(Math.abs(d.match.lagMs));}
 }
 return q.map(r=>({active:r.active,matched:r.relative.length,coverage:r.relative.length/(r.active||1),medianRelativeMs:r.relative.length?quantile(r.relative,.5):null,p90RelativeMs:r.relative.length?quantile(r.relative,.9):null,p90BassMs:r.bass.length?quantile(r.bass,.9):null,p90DrumsMs:r.drums.length?quantile(r.drums,.9):null}));
}

/** Require paired source evidence, not the mere absence of measured error. */
export function pairedAttackQuartersAccepted(q:ReturnType<typeof pairedAttackQuarters>){
 return !!q&&q.length===4&&q.every(r=>r.matched>=8&&r.coverage>=.65&&r.medianRelativeMs!==null&&r.medianRelativeMs<=15&&r.p90RelativeMs!==null&&r.p90RelativeMs<=30&&r.p90BassMs!==null&&r.p90BassMs<=30&&r.p90DrumsMs!==null&&r.p90DrumsMs<=30);
}
const rmsDb=(x:Float32Array,a:number,b:number)=>{
 let sum=0;for(let i=a*2;i<b*2;i++)sum+=x[i]!**2;
 return 20*Math.log10(Math.max(1e-10,Math.sqrt(sum/((b-a)*2))));
};
/** Evaluate dynamic preservation against the actual immutable source,
 * never turn a quiet interval into an instruction to mute or synthesize. */
export function measureFusedBassLevels(source:Float32Array,prepared:Float32Array,ratio:number){
 const frames=source.length/2,hop=4410,windows:{end:number;before:number;after:number}[]=[];
 if(!Number.isSafeInteger(frames)||frames<=hop*6||prepared.length!==Math.round(frames*ratio)*2||!Number.isFinite(ratio)||ratio<=0)return null;
 for(let end=hop*3;end<frames-hop*3;end+=hop){
  const a=Math.round((end-hop)*ratio),b=Math.round(end*ratio);
  if(a<0||b>prepared.length/2||b<=a)return null;
  const before=rmsDb(source,end-hop,end),after=rmsDb(prepared,a,b);
  if(!Number.isFinite(before)||!Number.isFinite(after))return null;
  windows.push({end,before,after});
 }
 const upper=quantile(windows.map(w=>w.before),.9),activeThreshold=Math.max(-50,upper-20),quietThreshold=Math.min(-45,upper-35);
 const rows=Array.from({length:4},(_,q)=>{
  const part=windows.filter(w=>w.end>=frames*q/4&&w.end<frames*(q+1)/4);
  const active=part.filter(w=>w.before>=activeThreshold),quiet=windows.filter((w,i)=>w.end>=frames*q/4&&w.end<frames*(q+1)/4&&w.before<=quietThreshold&&i>0&&i+1<windows.length&&windows[i-1]!.before<=quietThreshold&&windows[i+1]!.before<=quietThreshold);
  return {active:active.length,activeMedianDb:active.length?quantile(active.map(w=>w.after-w.before),.5):null,activeP90AbsDb:active.length?quantile(active.map(w=>Math.abs(w.after-w.before)),.9):null,
   quiet:quiet.length,quietSourceP90Db:quiet.length?quantile(quiet.map(w=>w.before),.9):null,quietPreparedP90Db:quiet.length?quantile(quiet.map(w=>w.after),.9):null};
 });
 return rows;
}
export function fusedBassLevelsAccepted(rows:ReturnType<typeof measureFusedBassLevels>){
 return !!rows&&rows.length===4&&rows.every(q=>q.active>=20&&q.activeMedianDb!==null&&Math.abs(q.activeMedianDb)<=.5&&q.activeP90AbsDb!==null&&q.activeP90AbsDb<=1.25&&
   (q.quiet===0||q.quietSourceP90Db!==null&&q.quietPreparedP90Db!==null&&q.quietPreparedP90Db<=-45&&
     (q.quiet<3||q.quietSourceP90Db<-75||q.quietPreparedP90Db-q.quietSourceP90Db<=3)));
}

type Note={startMs:number;endMs:number;midiNote:number};
export function measuredFusedBassPitch(source:readonly Note[],prepared:readonly Note[],sourceMs:number,ratio:number,pitch:number){
 return Array.from({length:4},(_,i)=>{
  let expected=0,observed=0,correct=0;const lo=i*sourceMs/4,hi=(i+1)*sourceMs/4;
  for(const s of source){const a=Math.max(lo,s.startMs),b=Math.min(hi,s.endMs);if(b<=a)continue;expected+=(b-a)*ratio;
   for(const d of prepared){const w=Math.max(0,Math.min(b*ratio,d.endMs)-Math.max(a*ratio,d.startMs));if(w>0){observed+=w;correct+=w*Number(d.midiNote===s.midiNote+pitch);}}}
  return {expectedMs:expected,coverage:observed/(expected||1),exact:correct/(observed||1)};
 });
}
export function fusedBassPitchAccepted(q:ReturnType<typeof measuredFusedBassPitch>){
 return q.length===4&&q.every(r=>r.expectedMs>=3000&&r.coverage>=.8&&r.coverage<=1.001&&r.exact>=.9);
}
