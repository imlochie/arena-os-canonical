/** Optional source-faithful Bass preparation after the legacy fit failed.
 * This is a bounded multiplicative correction, not note replacement or
 * normalization. Silence and large mismatches cannot become gain targets.
 * Caller must independently verify the actual transformed audio. */
export function bassSourceEnvelopeGainDb(sourceDb:number,preparedDb:number):number{
 if(!Number.isFinite(sourceDb)||!Number.isFinite(preparedDb)||sourceDb< -45||preparedDb< -45||Math.abs(sourceDb-preparedDb)>2.5)return 0;
 return Math.max(-.8,Math.min(.8,(sourceDb-preparedDb)*.8));
}
/** Versioned bounded gain correction. V1 is the original 150ms/50ms
 * geometry; V2 observes shorter 100ms/25ms dynamics without changing the
 * gain, quiet or large-mismatch rules. Never rewrite V1 saved renders.
 * Only mutates the owned prepared copy, never source. */
export function restoreBassSourceEnvelope(source:Float32Array,prepared:Float32Array,ratio:number,version:"v1"|"v2"="v1"):Float32Array {
 const sf=source.length/2,yf=prepared.length/2,step=version==="v2"?1103:2205,half=version==="v2"?2205:3308;
 if(!Number.isFinite(ratio)||ratio<.75||ratio>1.33||!Number.isSafeInteger(sf)||sf<=0||yf!==Math.round(sf*ratio)||prepared===source)
   throw Error("Invalid source-envelope frame clock.");
 const db=(a:Float32Array,lo:number,hi:number)=>{
  lo=Math.max(0,Math.round(lo));hi=Math.min(a.length/2,Math.round(hi));
  let sum=0;for(let i=lo*2;i<hi*2;i++)sum+=a[i]!*a[i]!;
  return 10*Math.log10(Math.max(1e-20,sum/Math.max(1,(hi-lo)*2)));
 };
 const knots:number[]=[];
 for(let f=0;f<=sf+step;f+=step)knots.push(bassSourceEnvelopeGainDb(db(source,f-half,f+half),db(prepared,(f-half)*ratio,(f+half)*ratio)));
 for(let i=0;i<yf;i++){
  const t=i/ratio/step,k=Math.min(knots.length-2,Math.floor(t)),a=t-k,d=knots[k]!*(1-a)+knots[k+1]!*a,g=10**(d/20);
  prepared[i*2]=prepared[i*2]!*g;prepared[i*2+1]=prepared[i*2+1]!*g;
 }
 return prepared;
}
