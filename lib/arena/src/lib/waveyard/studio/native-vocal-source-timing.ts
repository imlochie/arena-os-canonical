/** Report-only, source-selected acoustic vocal attacks and releases.
 * This measures preparation timing, not lyrics, beat alignment, or whether
 * a singer is actually in the pocket of another song. A missing or ambiguous
 * output event remains in the denominator. No production audio correction. */
export type VocalTimingKnot={sourceFrame:number;outputFrame:number};
export type VocalTimingObservation={
 sourceFrame:number;expectedOutputFrame:number;kind:"attack"|"release";
 contrastDb:number;lagMs:number|null;correlation:number|null;runnerUp:number|null;
 status:"matched"|"ambiguous"|"unmatched"
};
const quantile=(a:number[],q:number)=>a.length?[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*q)]!:null;
const validKnots=(ks:readonly VocalTimingKnot[],s:number,o:number)=>ks.length>=2&&ks[0]!.sourceFrame===0&&ks[0]!.outputFrame===0&&ks.at(-1)!.sourceFrame===s&&ks.at(-1)!.outputFrame===o&&ks.every((k,i)=>Number.isSafeInteger(k.sourceFrame)&&Number.isSafeInteger(k.outputFrame)&&(!i||k.sourceFrame>ks[i-1]!.sourceFrame&&k.outputFrame>ks[i-1]!.outputFrame));
function mapFrame(ks:readonly VocalTimingKnot[],frame:number,inverse=false){
 const a=inverse?"outputFrame":"sourceFrame",b=inverse?"sourceFrame":"outputFrame";
 if(frame<0||frame>ks.at(-1)![a])return null;
 let lo=0,hi=ks.length-1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(ks[m]![a]<=frame)lo=m;else hi=m;}
 const l=ks[lo]!,r=ks[hi]!;return l[b]+(frame-l[a])*(r[b]-l[b])/(r[a]-l[a]);
}
function envelope(pcm:Float32Array,cell:number){
 const n=Math.floor(pcm.length/(cell*2)),db=new Float64Array(n);
 for(let i=0;i<n;i++){let s=0;for(let j=i*cell*2;j<(i+1)*cell*2;j++){const x=pcm[j]!;if(!Number.isFinite(x))return null;s+=x*x;}db[i]=10*Math.log10(Math.max(1e-12,s/(cell*2)));}
 const top=quantile(Array.from(db),.9);if(top===null||top < -55)return null;
 // Report shape independent of constant fader gain; bound deep noise so
 // tiny differences in digital zero cannot dominate the correlation.
 for(let i=0;i<n;i++)db[i]=Math.max(-45,db[i]!-top);
 return {db,top};
}
function sample(e:Float64Array,x:number){if(x<0||x>e.length-1)return null;const a=Math.floor(x),b=Math.min(e.length-1,a+1),t=x-a;return e[a]!*(1-t)+e[b]!*t;}
function mean(a:Float64Array,lo:number,hi:number){let t=0;for(let i=lo;i<hi;i++)t+=a[i]!;return t/(hi-lo);}
type Event={i:number;contrast:number};
function events(e:Float64Array){
 const r:Event[]=[];const edge=(i:number)=>mean(e,i+2,i+10)-mean(e,i-10,i-2);
 for(let i=70;i<e.length-70;i++){
  const v=edge(i);
  if(Math.abs(v)<12||Math.max(mean(e,i+2,i+10),mean(e,i-10,i-2))<-22)continue;
  if(Math.abs(edge(i-1))>Math.abs(v)||Math.abs(edge(i+1))>=Math.abs(v))continue;
  const last=r.at(-1);
  if(last&&i-last.i<48){if(Math.abs(v)>Math.abs(last.contrast))r[r.length-1]={i,contrast:v};}else r.push({i,contrast:v});
 }
 return r;
}
function correlation(a:readonly number[],b:readonly number[]){
 let sa=0,sb=0,saa=0,sbb=0,sab=0;
 for(let i=0;i<a.length;i++){const x=a[i]!,y=b[i]!;sa+=x;sb+=y;saa+=x*x;sbb+=y*y;sab+=x*y;}
 const n=a.length,va=saa-sa*sa/n,vb=sbb-sb*sb/n;
 if(va<1e-7||vb<1e-7||Math.sqrt(vb/n)<3)return null;
 return (sab-sa*sb/n)/Math.sqrt(va*vb);
}
export function measurePreparedVocalTiming(source:Float32Array,prepared:Float32Array,sampleRate:number,knots:readonly VocalTimingKnot[]){
 const s=source.length/2,o=prepared.length/2;
 if(!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>192000||!Number.isSafeInteger(s)||!Number.isSafeInteger(o)||Math.min(s,o)<sampleRate*2||!validKnots(knots,s,o))return null;
 const cell=Math.round(sampleRate*.005),step=cell*1000/sampleRate,a=envelope(source,cell),b=envelope(prepared,cell);
 if(!a||!b)return null;
 const rows:VocalTimingObservation[]=[];
 for(const event of events(a.db)){
  const sourceFrame=(event.i+.5)*cell,expected=mapFrame(knots,sourceFrame)!;
  const row:VocalTimingObservation={sourceFrame:Math.round(sourceFrame),expectedOutputFrame:Math.round(expected),kind:event.contrast>0?"attack":"release",contrastDb:Math.abs(event.contrast),lagMs:null,correlation:null,runnerUp:null,status:"unmatched"};
  const template:number[]=[];
  for(let j=-20;j<=20;j++){const f=mapFrame(knots,expected+j*cell,true);const x=f===null?null:sample(a.db,f/cell-.5);if(x===null)break;template.push(x);}
  // Keep boundary cases visible but don't use an incomplete support window.
  if(template.length!==41){rows.push(row);continue;}
  const candidates:{lag:number;corr:number}[]=[];
  for(let lag=-32;lag<=32;lag++){
   const target:number[]=[];for(let j=-20;j<=20;j++){const x=sample(b.db,expected/cell-.5+j+lag);if(x===null)break;target.push(x);}
   if(target.length!==template.length)continue;
   const c=correlation(template,target);if(c!==null)candidates.push({lag,corr:c});
  }
  candidates.sort((x,y)=>y.corr-x.corr||Math.abs(x.lag)-Math.abs(y.lag));
  const top=candidates[0],runner=top?candidates.find(x=>Math.abs(x.lag-top.lag)>=8):undefined;
  if(top){row.correlation=top.corr;row.runnerUp=runner?.corr??null;
   if(top.corr>=.8){if(!runner||top.corr-runner.corr<.035||Math.abs(top.lag)===32)row.status="ambiguous";
   else{row.status="matched";row.lagMs=top.lag*step;}}
  }
  rows.push(row);
 }
 const quarters=Array.from({length:4},(_,q)=>{
  const v=rows.filter(r=>r.sourceFrame>=s*q/4&&r.sourceFrame<s*(q+1)/4);
  const lags=v.flatMap(r=>r.lagMs===null?[]:[r.lagMs]);
  return {sourceEvents:v.length,matched:lags.length,ambiguous:v.filter(r=>r.status==="ambiguous").length,unmatched:v.filter(r=>r.status==="unmatched").length,medianLagMs:quantile(lags,.5),absoluteLagP90Ms:quantile(lags.map(Math.abs),.9),largeLagEvents:lags.filter(x=>Math.abs(x)>=50).length};
 });
 return {cellFrames:cell,sourceFrames:s,outputFrames:o,sourceEvents:rows.length,quarters,rows};
}
