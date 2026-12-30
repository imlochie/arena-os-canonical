import {timeStretch,timeStretchDrumAttacks} from "../elastic";
const SR=44100,CELL=88;
type Attack={i:number;v:number};
const db=(x:number)=>20*Math.log10(Math.max(1e-9,x));
export const DRUM_SELECTIVE_HIGH_ATTACK_MODE="drum-selective-high-attack-v1" as const;
function peakEnvelope(pcm:Float32Array){const env=new Float32Array(Math.floor(pcm.length/2/CELL));for(let i=0;i<env.length;i++){let peak=0;for(let j=i*CELL*2;j<(i+1)*CELL*2;j++)peak=Math.max(peak,Math.abs(pcm[j]!));env[i]=peak;}return env;}
function maxAt(e:Float32Array,a:number,b:number){let i=Math.max(0,a),v=0;for(let j=i;j<=Math.min(e.length-1,b);j++)if(e[j]!>v){v=e[j]!;i=j;}return {i,v};}
function sourceAttacks(e:Float32Array){const result:Attack[]=[];for(let i=30;i<e.length-30;i++){const v=e[i]!;if(v<.036||v<1.03*e[i-1]!||v<e[i+1]!||maxAt(e,i-10,i+10).i!==i)continue;const prior=maxAt(e,i-9,i-3).v,runner=Math.max(maxAt(e,i-12,i-3).v,maxAt(e,i+3,i+12).v);if(v<1.8*prior||v<1.28*runner)continue;if(result.length&&i-result.at(-1)!.i<45){if(v>result.at(-1)!.v)result[result.length-1]={i,v};}else result.push({i,v});}return result;}
export type SelectiveHighAttackPatch={begin:number;end:number};
export function selectiveHighAttackEligible(ratio:number,pitch:number){return Number.isFinite(ratio)&&ratio>=.8&&ratio<=1.33&&ratio!==1&&pitch===0;}
/** Correct only independently selected isolated drum attacks. The original
 * preparation remains exact outside short local windows; a symmetric
 * highpass of the correction (not the accepted signal) protects low-band
 * body and keeps phase. This is not approval: full stereo band, level,
 * quiet interval and source attack gates separately validate each render. */
export function prepareSelectiveHighDrumAttacks(source:Float32Array,ratio:number,existing?:Float32Array){
 const frames=source.length/2;
 if(!selectiveHighAttackEligible(ratio,0)||!Number.isSafeInteger(frames)||frames<SR*45||frames>SR*360||!source.every(Number.isFinite))throw new RangeError("Invalid selective high drum attack transform.");
 const old=existing??timeStretch(source,ratio,SR),candidate=timeStretchDrumAttacks(source,ratio,SR),out=Float32Array.from(old);
 if(old.length!==Math.round(frames*ratio)*2||candidate.length!==old.length||!old.every(Number.isFinite)||!candidate.every(Number.isFinite))throw new RangeError("Incomplete drum attack preparation.");
 const events=sourceAttacks(peakEnvelope(source)),oldEnv=peakEnvelope(old),candEnv=peakEnvelope(candidate);
 const patches:SelectiveHighAttackPatch[]=[];
 const fade=Math.round(.006*SR);
 for(const event of events){
  const target=Math.round(event.i*ratio),a=maxAt(oldEnv,target-13,target+13),b=maxAt(candEnv,target-13,target+13);
  const ae=Math.abs(a.i-target)*CELL*1000/SR,be=Math.abs(b.i-target)*CELL*1000/SR,al=db(a.v/event.v),bl=db(b.v/event.v);
  if(be>Math.min(4,ae)||bl<Math.max(-3,al-.35)||bl>4||!(ae-be>=1.9||bl-al>=.6))continue;
  const center=target*CELL,begin=center-Math.round(.016*SR),end=center+Math.round(.024*SR);
  if(begin<0||end>out.length/2||patches.some(p=>begin<p.end))continue;
  for(let i=begin;i<end;i++){const dist=Math.min(i-begin,end-1-i),w=dist>=fade?1:.5-.5*Math.cos(Math.PI*dist/fade);for(let c=0;c<2;c++)out[i*2+c]=old[i*2+c]!*(1-w)+candidate[i*2+c]!*w;}
  patches.push({begin,end});
 }
 const radius=512,cut=350/SR,lp=new Float64Array(radius*2+1);
 let norm=0;for(let k=-radius;k<=radius;k++){const x=k===0?2*cut:Math.sin(2*Math.PI*cut*k)/(Math.PI*k),w=.42+.5*Math.cos(Math.PI*k/radius)+.08*Math.cos(2*Math.PI*k/radius);lp[k+radius]=x*w;norm+=x*w;}
 for(let k=0;k<lp.length;k++)lp[k]!/=norm;
 for(const patch of patches){
  const a=patch.begin,b=patch.end,n=b-a,delta=new Float32Array(n*2);for(let i=0;i<n*2;i++)delta[i]=out[a*2+i]!-old[a*2+i]!;
  for(let i=Math.max(0,a-radius);i<Math.min(out.length/2,b+radius);i++)for(let ch=0;ch<2;ch++){
   let low=0;const lo=Math.max(a,i-radius),hi=Math.min(b,i+radius+1);for(let j=lo;j<hi;j++)low+=delta[(j-a)*2+ch]!*lp[i-j+radius]!;
   const direct=i>=a&&i<b?delta[(i-a)*2+ch]!:0;out[i*2+ch]=old[i*2+ch]!+direct-low;
  }
  patch.begin=Math.max(0,a-radius);patch.end=Math.min(out.length/2,b+radius);
 }
 return {pcm:out,patches};
}
