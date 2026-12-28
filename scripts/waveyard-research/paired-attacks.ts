/** Non-semantic cross-role event diagnostic. It requires a distinct local
 * attack on both source lanes and re-identifies the same waveform envelope
 * in each output independently. A pair does not establish separate notes,
 * kick identity, or that a human hears an error. Never shifts audio. */
export type Envelope={step:number;sampleRate:number;fine:Float64Array;coarse:Float64Array};
export type Attack={bin:number;strength:number};
export type Pair={a:Attack;b:Attack};
export type Match={errorMs:number;score:number};
const db=(x:number)=>10*Math.log10(Math.max(x,1e-10));
function average(x:Float64Array,r:number){const out=new Float64Array(x.length);for(let i=0;i<x.length;i++){let sum=0,n=0;for(let j=Math.max(0,i-r);j<=Math.min(x.length-1,i+r);j++){sum+=x[j]!;n++}out[i]=db(sum/n)}return out;}
export function envelope(pcm:Float32Array,sampleRate:number):Envelope{
 if(!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||pcm.length%2||pcm.length<sampleRate||!pcm.every(Number.isFinite))throw Error("invalid source PCM");
 const step=Math.round(sampleRate*.0025),n=Math.floor(pcm.length/2/step),left=new Float64Array(n),right=new Float64Array(n);
 // Channel maximum excludes false quiet due to anti-phase cancellation.
 for(let i=0;i<n;i++)for(let j=0;j<step;j++){const a=pcm[2*(i*step+j)]!,b=pcm[2*(i*step+j)+1]!;left[i]+=a*a/step;right[i]+=b*b/step;}
 const energy=left.map((v,i)=>Math.max(v,right[i]!));
 return {step,sampleRate,fine:average(energy,1),coarse:average(energy,3)};
}
export function attacks(e:Envelope):Attack[]{
 const x=e.fine,y=e.coarse,candidates:Attack[]=[];
 // Require 10 dB / 10 ms rise: fine and broad rise at same acoustic event.
 // Suppress adjacent candidates before pairing, never pair competing events.
 for(let i=32;i<x.length-32;i++){
  const strength=x[i]!-x[i-4]!;
  if(x[i]!< -34||strength<10||y[i+2]!-y[i-4]!<7)continue;
  candidates.push({bin:i,strength});
 }
 const selected:Attack[]=[];for(const c of candidates.sort((a,b)=>b.strength-a.strength))if(!selected.some(p=>Math.abs(c.bin-p.bin)<32))selected.push(c);
 return selected.sort((a,b)=>a.bin-b.bin);
}
export function pairAttacks(a:readonly Attack[],b:readonly Attack[],radiusBins=8):Pair[]{
 const out:Pair[]=[];
 for(const x of a){
  const near=b.filter(y=>Math.abs(y.bin-x.bin)<=radiusBins);
  if(near.length!==1||a.filter(z=>Math.abs(z.bin-near[0]!.bin)<=radiusBins).length!==1)continue;
  out.push({a:x,b:near[0]!});
 }
 return out;
}
const clip=(x:number)=>Math.max(-20,Math.min(20,x));
const lerp=(x:Float64Array,i:number)=>{const j=Math.floor(i),f=i-j;return x[j]!*(1-f)+x[j+1]!*f};
function matchView(x:Float64Array,y:Float64Array,bin:number,ratio:number):{k:number;score:number}|null{
 const target=bin*ratio,scores:{k:number;score:number}[]=[];
 for(let k=-16;k<=16;k++){
  if(target+k-16<0||target+k+26>=y.length)continue;
  let ab=0,aa=0,bb=0;
  for(let j=-10;j<=16;j++){
   const u=clip(x[bin+j]!-x[bin+j-2]!);
   const v=clip(lerp(y,target+k+j*ratio)-lerp(y,target+k+(j-2)*ratio));
   aa+=u*u;bb+=v*v;ab+=u*v;
  }
  const score=aa>1&&bb>1?ab/Math.sqrt(aa*bb):0;
  scores.push({k,score});
 }
 scores.sort((a,b)=>b.score-a.score);const top=scores[0];if(!top||top.score<.75||Math.abs(top.k)===16)return null;
 const rival=scores.find(s=>Math.abs(s.k-top.k)>4);
 if(rival&&top.score-rival.score<.07)return null;
 return top;
}
export function reidentify(source:Envelope,target:Envelope,attack:Attack,ratio:number):Match|null{
 if(source.step!==target.step||source.sampleRate!==target.sampleRate||!Number.isFinite(ratio)||ratio<.8||ratio>1.25||attack.bin<32||attack.bin>=source.fine.length-32)return null;
 const a=matchView(source.fine,target.fine,attack.bin,ratio),b=matchView(source.coarse,target.coarse,attack.bin,ratio);
 if(!a||!b||Math.abs(a.k-b.k)>2)return null;
 return {errorMs:(a.k+b.k)*.5*source.step*1000/source.sampleRate,score:Math.min(a.score,b.score)};
}
export function quant(a:number[],p:number){return a.length?[...a].sort((a,b)=>a-b)[Math.floor((a.length-1)*p)]!:null;}
export type PairResult={sourcePairs:number;bothMatched:number;onlyOneMatched:number;neitherMatched:number;relativeErrorsMs:(number|null)[];absoluteA:(number|null)[];absoluteB:(number|null)[]};
export function relativeEvidence(a:Envelope,b:Envelope,aOut:Envelope,bOut:Envelope,pairs:Pair[],ratio:number):PairResult{
 const errors:(number|null)[]=[],absoluteA:(number|null)[]=[],absoluteB:(number|null)[]=[];let onlyOneMatched=0,neitherMatched=0;
 for(const p of pairs){const x=reidentify(a,aOut,p.a,ratio),y=reidentify(b,bOut,p.b,ratio);absoluteA.push(x?.errorMs??null);absoluteB.push(y?.errorMs??null);if(!x||!y){errors.push(null);if(x||y)onlyOneMatched++;else neitherMatched++;}else errors.push(y.errorMs-x.errorMs);}
 return {sourcePairs:pairs.length,bothMatched:errors.filter(x=>x!==null).length,onlyOneMatched,neitherMatched,relativeErrorsMs:errors,absoluteA,absoluteB};
}
