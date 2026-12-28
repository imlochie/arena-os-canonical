/** Restore the original delivery intensity only on an already fitted source
 * clock. One bounded stereo gain; no timing, pitch, syllable or stem decision.
 * Never boost a quiet source region, or amplify a missing prepared event.
 * This remains a candidate until actual per-channel source fidelity improves. */
export function restoreVocalIntensityEnvelope(source:Float32Array,prepared:Float32Array,ratio:number){
 const sr=44100,S=source.length/2,F=prepared.length/2,step=Math.round(sr*.010),radius=Math.round(sr*.030);
 if(!Number.isSafeInteger(S)||S<sr||F!==Math.round(S*ratio)||!Number.isFinite(ratio)||ratio<.85||ratio>1.2||ratio===1)return null;
 const prefix=(pcm:Float32Array)=>{const n=pcm.length/2,arr=new Float64Array(Math.ceil(n/step)+1);for(let i=0;i<n;i++){const a=pcm[2*i]!,b=pcm[2*i+1]!;if(!Number.isFinite(a)||!Number.isFinite(b))return null;arr[Math.floor(i/step)+1]!+=(a*a+b*b)/2;}for(let i=1;i<arr.length;i++)arr[i]!+=arr[i-1]!;return arr;};
 const a=prefix(source),b=prefix(prepared);if(!a||!b)return null;
 const power=(arr:Float64Array,frames:number,center:number,r:number)=>{
  const lo=Math.max(0,Math.round((center-r)/step)),hi=Math.min(arr.length-1,Math.round((center+r)/step));
  return hi>lo?(arr[hi]!-arr[lo]!)/Math.max(1,Math.min(frames,hi*step)-lo*step):0;
 };
 const count=Math.ceil(F/step)+1,gain=new Float64Array(count);
 for(let i=0;i<count;i++){
  const out=Math.min(F-1,i*step),s=Math.round(out/ratio),src=power(a,S,s,radius/ratio),dst=power(b,F,out,radius);
  const db=10*Math.log10(Math.max(1e-15,src)),actual=10*Math.log10(Math.max(1e-15,dst));
  // On source rests, a gain curve cannot turn leakage into audible speech.
  // On missing prepared events, gain cannot synthesize the absent material.
  if(db< -40||actual< -45||Math.abs(db-actual)>8)continue;
  gain[i]=Math.max(-3,Math.min(3,db-actual));
 }
 const result=prepared.slice();
 for(let i=0;i<F;i++){const k=Math.floor(i/step),t=i/step-k,db=gain[k]!*(1-t)+(gain[k+1]??0)*t,g=10**(db/20);result[2*i]*=g;result[2*i+1]*=g;}
 return result;
}
