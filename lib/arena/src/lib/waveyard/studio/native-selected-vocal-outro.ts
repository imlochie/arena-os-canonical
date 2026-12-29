import type {QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
const RATE=44100;
const db=(x:number)=>20*Math.log10(Math.max(1e-12,x));
function level(pcm:Float32Array,lo:number,hi:number){
 if(!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi)||lo<0||hi>pcm.length/2||hi<=lo)return null;
 let sq=0,peak=0;for(let i=lo*2;i<hi*2;i++){const x=pcm[i]!;if(!Number.isFinite(x))return null;sq+=x*x;peak=Math.max(peak,Math.abs(x));}
 return {rmsDb:db(Math.sqrt(sq/((hi-lo)*2))),peakDb:db(peak)};
}
export type SelectedVocalOutroWitness={status:"word-release-audition-unverified";cutFrame:number;extensionFrames:number;echoFrames:number;previewFrames:number;sourceRmsDb:number;preparedRmsDb:number;beforeCut:{rmsDb:number;peakDb:number};afterCut:{rmsDb:number;peakDb:number};};
/** A loud mid-performance crop is a risk, not an inferred word boundary.
 * Prepare a bounded listening option only if continuation uses the actual
 * original-prepared active region, before any compacted tail. The default
 * route remains untouched and the user must confirm the release by ear. */
export function measureSelectedVocalOutro(input:{source:Float32Array;prepared:Float32Array;quiet:QuietArrangementWitness;ratio:number;leadBpm:number;manualExtensionMs?:number}):SelectedVocalOutroWitness|null{
 const {source,prepared,quiet,ratio,leadBpm,manualExtensionMs}=input;
 if(!Number.isFinite(ratio)||ratio<.96||ratio>1.04||!Number.isFinite(leadBpm)||leadBpm<60||leadBpm>180||
  !Number.isSafeInteger(quiet.cycleFrames)||quiet.cycleFrames<=0||quiet.durationFrames>RATE*900||!quiet.compactSpans.length)return null;
 const cut=(quiet.durationFrames+quiet.trimFrames)%quiet.cycleFrames;
 if(cut<4410||cut+4410>=quiet.compactSpans[0]!.from)return null;
 const beforeCut=level(prepared,cut-4410,cut),afterCut=level(prepared,cut,cut+4410);
 if(!beforeCut||!afterCut||[beforeCut,afterCut].some(x=>x.rmsDb< -28||x.peakDb< -18))return null;
 const times=manualExtensionMs===undefined?Array.from({length:371},(_,i)=>150+i*5):[manualExtensionMs];
 const choices:{extensionFrames:number;sourceRmsDb:number;preparedRmsDb:number;score:number}[]=[];
 for(const ms of times){
  if(!Number.isFinite(ms)||ms<150||ms>3000)continue;
  const ext=Math.round(ms*44.1),at=cut+ext,src=Math.round(at/ratio);
  if(at+1323>=quiet.compactSpans[0]!.from)continue;
  const a=level(source,src-1323,src+1323),b=level(prepared,at-1323,at+1323);
  if(!a||!b)continue;
  choices.push({extensionFrames:ext,sourceRmsDb:a.rmsDb,preparedRmsDb:b.rmsDb,score:(a.rmsDb+b.rmsDb)/2});
 }
 choices.sort((a,b)=>a.score-b.score||a.extensionFrames-b.extensionFrames);const choice=choices[0];if(!choice)return null;
 const echoFrames=Math.round(RATE*60/leadBpm)*4;
 return {status:"word-release-audition-unverified",cutFrame:cut,extensionFrames:choice.extensionFrames,echoFrames,previewFrames:quiet.durationFrames+choice.extensionFrames+echoFrames,sourceRmsDb:choice.sourceRmsDb,preparedRmsDb:choice.preparedRmsDb,beforeCut,afterCut};
}
/** Exact previously accepted preview plus actual subsequent prepared voice
 * and an effect tail. No pre-cut samples are modified. Re-measure this
 * witness from the current checked source and prepared PCM before use. */
export function appendSelectedVocalOutro(existing:Float32Array,prepared:Float32Array,w:SelectedVocalOutroWitness){
 if(w.status!=="word-release-audition-unverified"||!Number.isSafeInteger(w.previewFrames)||w.previewFrames>RATE*910||
  !Number.isSafeInteger(w.cutFrame)||w.cutFrame<0||!Number.isSafeInteger(w.extensionFrames)||w.extensionFrames<Math.round(150*44.1)||w.extensionFrames>RATE*3||
  !Number.isSafeInteger(w.echoFrames)||w.echoFrames<4||w.echoFrames%4!==0||
  w.cutFrame+w.extensionFrames>prepared.length/2||existing.length/2+w.extensionFrames+w.echoFrames!==w.previewFrames)return null;
 const out=new Float32Array(w.previewFrames*2);out.set(existing);
 const end=existing.length/2+w.extensionFrames;
 out.set(prepared.subarray(w.cutFrame*2,(w.cutFrame+w.extensionFrames)*2),existing.length);
 const fade=Math.min(w.extensionFrames,Math.round(.065*RATE));
 for(let i=0;i<fade;i++){const g=.5+.5*Math.cos(Math.PI*(i+1)/fade);const pos=(end-fade+i)*2;out[pos]*=g;out[pos+1]*=g;}
 const echoLength=Math.round(.7*RATE),echoFrom=end-echoLength,period=w.echoFrames/4;
 if(echoFrom<0)return null;
 for(const [j,g] of [[1,.26],[2,.13],[3,.065]] as const){
  let l=0,r=0;
  for(let i=0;i<echoLength;i++){const a=(echoFrom+i)*2,b=(end+(j-1)*period+i)*2;l=.24*out[a]!+.76*l;r=.24*out[a+1]!+.76*r;
   const env=Math.min(1,i/882,(echoLength-i)/1764);if(b+1<out.length){out[b]+=l*g*env;out[b+1]+=r*g*env;}
  }
 }
 return out.every(Number.isFinite)?out:null;
}
