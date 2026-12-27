/** Independently measured, bounded 3:2 / 2:3 role-clock hypothesis.
 * A close tempo ratio alone is NOT evidence of compatible musical groove.
 * Require repeated onset structure on each selected rhythm group in both
 * halves. This is clock evidence only, not a pitch or listening verdict. */
export type PulseEnvelope={envelope:Float32Array;frameMs:number};
export type PulseEvidence={periodMs:number;windows:number;first:number;second:number;firstSupport:number;secondSupport:number};
export type NativeCrossPulse={leadBeats:2|3;donorBeats:2|3;durationRatio:number;lead:PulseEvidence;donor:PulseEvidence};
const median=(a:number[])=>{const b=[...a].sort((x,y)=>x-y);return b.length?b[Math.floor(b.length/2)]!:0;};
export function measurePulseEvidence(input:PulseEnvelope,periodMs:number):PulseEvidence{
 const {envelope,frameMs}=input;
 const result={periodMs,windows:0,first:0,second:0,firstSupport:0,secondSupport:0};
 if(!Number.isFinite(periodMs)||periodMs<250||!Number.isFinite(frameMs)||frameMs<=0||frameMs>30)return result;
 const window=Math.round(16000/frameMs), lag=periodMs/frameMs,half=envelope.length/2;
 if(window<lag*6||envelope.length<window*4)return result;
 const halves:number[][]=[[],[]];
 for(let start=0;start+window<=envelope.length;start+=window){
  if(start<half&&start+window>half)continue;
  const x=envelope.subarray(start,start+window);let mean=0;for(const v of x)mean+=v;mean/=x.length;
  let power=0;for(const v of x)power+=(v-mean)**2;
  if(power/x.length<0.00001)continue;
  let best=-1;
  for(let k=Math.max(1,Math.floor(lag*.975));k<=Math.ceil(lag*1.025);k++){
   let cross=0,a=0,b=0;
   for(let i=k;i<x.length;i++){const u=x[i]!-mean,v=x[i-k]!-mean;cross+=u*v;a+=u*u;b+=v*v;}
   best=Math.max(best,cross/(Math.sqrt(a*b)||1));
  }
  halves[start>=half?1:0]!.push(best);
 }
 return {periodMs,windows:halves[0]!.length+halves[1]!.length,first:median(halves[0]!),second:median(halves[1]!),
  firstSupport:halves[0]!.length>=2?halves[0]!.filter(v=>v>=.15).length/halves[0]!.length:0,
  secondSupport:halves[1]!.length>=2?halves[1]!.filter(v=>v>=.15).length/halves[1]!.length:0};
}
export function proposeNativeCrossPulse(input:{leadBpm:number;donorBpm:number;usualRatio:number;lead:PulseEnvelope;donor:PulseEnvelope}): NativeCrossPulse|null{
 const {leadBpm,donorBpm,usualRatio}=input;
 if(![leadBpm,donorBpm,usualRatio].every(v=>Number.isFinite(v)&&v>0))return null;
 const modes=([[2,3],[3,2]] as const).map(([leadBeats,donorBeats])=>({leadBeats,donorBeats,durationRatio:leadBeats*donorBpm/(donorBeats*leadBpm)}))
 .filter(m=>Math.abs(Math.log(m.durationRatio))<=Math.log(1.04)&&Math.abs(Math.log(usualRatio))-Math.abs(Math.log(m.durationRatio))>=.16);
 if(modes.length!==1)return null;
 const mode=modes[0]!;
 const lead=measurePulseEvidence(input.lead,mode.leadBeats*60000/leadBpm);
 const donor=measurePulseEvidence(input.donor,mode.donorBeats*60000/donorBpm);
 const strong=(x:PulseEvidence)=>x.windows>=4&&Math.min(x.first,x.second)>=.15&&Math.min(x.firstSupport,x.secondSupport)>=.66;
 return strong(lead)&&strong(donor)?{...mode,lead,donor}:null;
}

/** Accent envelope from changes in log energy in three bands. Different from
 * a relative spectral-flux envelope: loudness transitions and pitch-note
 * register changes should retain their weight rather than normalizing every
 * isolated frame by its instantaneous energy. */
export function measureAccentEnvelope(pcm:Float32Array,sampleRate=22050):PulseEnvelope{
 const hop=Math.round(sampleRate*.01),frameMs=hop/sampleRate*1000;
 if(hop<1||!Number.isFinite(sampleRate)||sampleRate<8000)return {frameMs,envelope:new Float32Array()};
 const n=Math.floor(pcm.length/hop),bands=[new Float32Array(n),new Float32Array(n),new Float32Array(n)];
 const alpha=(hz:number)=>1-Math.exp(-2*Math.PI*hz/sampleRate);
 const co=[alpha(180),alpha(1000)];let low=0,mid=0;
 for(let i=0;i<n;i++){
  let el=0,em=0,eh=0;
  for(let j=i*hop;j<(i+1)*hop;j++){
   const v=pcm[j]!;low+=co[0]!*(v-low);mid+=co[1]!*(v-mid);
   el+=low*low;em+=(mid-low)**2;eh+=(v-mid)**2;
  }
  for(const [k,e] of [el,em,eh].entries())bands[k]![i]=10*Math.log10(Math.max(e/hop,1e-9));
 }
 const novelty=bands.map(b=>{
  const v=Float32Array.from(b,(x,i)=>i?Math.max(0,x-b[i-1]!):0);
  const sorted=Array.from(v).sort((a,b)=>a-b),n90=Math.max(.25,sorted[Math.floor(.9*sorted.length)]??0);
  return v.map(x=>Math.min(5,x/n90));
 });
 return {frameMs,envelope:novelty[0]!.map((x,i)=>(x+novelty[1]![i]!+novelty[2]![i]!)/3)};
}
