/** Experimental common-clock phase propagation. Every role uses exactly the
 * same analysis/synthesis frame clock. Each stereo bin's instantaneous phase
 * difference is retained while its common phase advances at measured
 * frequency, rather than imposing the phase of another instrumental lane.
 * Not an automatic fit; actual attacks, pitch and level need verification. */
import {fftInPlace,ifftInPlace} from "./separation/fft";
import type {StereoBuffer} from "./mixer/dsp";
const TAU=2*Math.PI;
const wrap=(x:number)=>x-TAU*Math.round(x/TAU);
export function spectralClockStretch(buffer:StereoBuffer,ratio:number,sampleRate:number,{windowSize=4096,lockPeaks=true,resetEntrances=true}: {windowSize?:2048|4096;lockPeaks?:boolean;resetEntrances?:boolean}={}):StereoBuffer {
 const frames=buffer.length/2;
 if(!Number.isSafeInteger(frames)||frames<=0||!Number.isFinite(ratio)||ratio<.75||ratio>1.33||!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>96000||frames>sampleRate*900||![2048,4096].includes(windowSize))throw new RangeError("Invalid spectral clock geometry.");
 if(ratio===1)return buffer.slice();
 const n=windowSize,half=n/2,hop=n/8,bins=half+1,outFrames=Math.round(frames*ratio),result=new Float32Array(outFrames*2),norm=new Float32Array(outFrames);
 const taper=Float64Array.from({length:n},(_,i)=>Math.sqrt(.5-.5*Math.cos(TAU*i/n)));
 const lr=new Float64Array(n),li=new Float64Array(n),rr=new Float64Array(n),ri=new Float64Array(n),prevL=new Float64Array(bins),prevLi=new Float64Array(bins),prevR=new Float64Array(bins),prevRi=new Float64Array(bins),mag=new Float64Array(bins),prevMag=new Float64Array(bins),rot=new Float64Array(bins),applied=new Float64Array(bins),peaks:number[]=[];
 let previousCenter=0,previousOut=0,initialized=false;
 for(let out=0;out<outFrames+half;out+=hop){
  const center=Math.round(out/ratio),srcStart=center-half,dstStart=out-half;
  for(let i=0;i<n;i++){
   const j=i+srcStart,l=j>=0&&j<frames?buffer[2*j]!:0,r=j>=0&&j<frames?buffer[2*j+1]!:0;
   if(!Number.isFinite(l)||!Number.isFinite(r))throw new RangeError("Non-finite spectral source.");
   lr[i]=l*taper[i]!;rr[i]=r*taper[i]!;li[i]=0;ri[i]=0;
  }
  fftInPlace(lr,li);fftInPlace(rr,ri);
  const deltaIn=center-previousCenter,deltaOut=out-previousOut;
  let framePeak=0;
  for(let k=0;k<bins;k++){mag[k]=Math.hypot(lr[k]!,li[k]!,rr[k]!,ri[k]!);framePeak=Math.max(framePeak,mag[k]!);}
  const floor=Math.max(1e-8,framePeak*1e-5);
  for(let k=0;k<bins;k++){
   if(!initialized||k===0||k===half||mag[k]!<floor||prevMag[k]!<floor||resetEntrances&&mag[k]!>Math.max(prevMag[k]!*3,framePeak*.025))rot[k]=0;
   else {
    // Combined cross-product estimates one phase advance without collapsing
    // stereo channels or depending on whichever channel was louder today.
    const real=lr[k]!*prevL[k]!+li[k]!*prevLi[k]!+rr[k]!*prevR[k]!+ri[k]!*prevRi[k]!;
    const imag=li[k]!*prevL[k]!-lr[k]!*prevLi[k]!+ri[k]!*prevR[k]!-rr[k]!*prevRi[k]!;
    const expected=TAU*k*deltaIn/n,omega=(expected+wrap(Math.atan2(imag,real)-expected))/deltaIn;
    rot[k]=wrap(rot[k]!+omega*(deltaOut-deltaIn));
   }
   prevL[k]=lr[k]!;prevLi[k]=li[k]!;prevR[k]=rr[k]!;prevRi[k]=ri[k]!;prevMag[k]=mag[k]!;applied[k]=rot[k]!;
  }
  if(lockPeaks){
   peaks.length=0;for(let k=1;k<half;k++)if(mag[k]!>floor&&mag[k]!>=mag[k-1]!&&mag[k]!>mag[k+1]!)peaks.push(k);
   let pi=0;for(let k=1;k<half&&pi<peaks.length;k++){
    while(pi+1<peaks.length&&Math.abs(peaks[pi+1]!-k)<Math.abs(peaks[pi]!-k))pi++;
    if(Math.abs(peaks[pi]!-k)<=4)applied[k]=rot[peaks[pi]!]!;
   }
  }
  for(let k=0;k<bins;k++){
   const cos=Math.cos(applied[k]!),sin=Math.sin(applied[k]!),l=lr[k]!,i=li[k]!,r=rr[k]!,j=ri[k]!;
   lr[k]=l*cos-i*sin;li[k]=i*cos+l*sin;rr[k]=r*cos-j*sin;ri[k]=j*cos+r*sin;
   // Restore conjugate symmetry; real DC/Nyquist bins remain real.
   if(k>0&&k<half){lr[n-k]=lr[k]!;li[n-k]=-li[k]!;rr[n-k]=rr[k]!;ri[n-k]=-ri[k]!;}else{li[k]=0;ri[k]=0;}
  }
  ifftInPlace(lr,li);ifftInPlace(rr,ri);
  for(let i=0;i<n;i++){const j=i+dstStart;if(j>=0&&j<outFrames){const w=taper[i]!;result[j*2]!+=lr[i]!*w;result[j*2+1]!+=rr[i]!*w;norm[j]!+=w*w;}}
  previousOut=out;previousCenter=center;initialized=true;
 }
 for(let i=0;i<outFrames;i++){const m=norm[i]!;if(m>1e-9){result[i*2]!/=m;result[i*2+1]!/=m;}}
 return result;
}

type Entrance={start:number;end:number;peak:number;channel:0|1};
/** Only short isolated energy bursts with quiet source guards are eligible.
 * A sustained bass/vocal phrase is never replaced by this operation. */
function isolatedEntrances(buffer:StereoBuffer,sr:number,channel:0|1,guard:number):Entrance[]{
 const cell=Math.max(1,Math.round(sr*.002)),n=Math.floor(buffer.length/2/cell),env=new Float32Array(n),guardCells=Math.ceil(guard/cell),result:Entrance[]=[];
 for(let i=0;i<n;i++){let s=0;for(let j=0;j<cell;j++)s+=buffer[2*(i*cell+j)+channel]!**2;env[i]=Math.sqrt(s/cell);}
 // Threshold is deliberately absolute and conservative; no invented event
 // when a separated role contains only quiet bleed. Guard tests below are
 // relative to each actual isolated burst, not a genre-wide loudness target.
 for(let i=guardCells;i<n-guardCells;){
  if(env[i]!<.006){i++;continue;}
  let start=i;let peak=0;while(i<n&&env[i]!>=.006){peak=Math.max(peak,env[i]!);i++;}
  let end=i;const quietLimit=Math.max(.0008,peak*.08);
  // The initial trigger is not the full event. Include its low-level attack
  // and release until the actual surrounding acoustic-quiet threshold.
  while(start>0&&env[start-1]!>quietLimit)start--;while(end<n&&env[end]!>quietLimit)end++;i=end;
  if(peak<.016||(end-start)*cell>sr*.05||start<guardCells||end+guardCells>=n)continue;
  let surrounding=0;for(let j=start-guardCells;j<start;j++)surrounding=Math.max(surrounding,env[j]!);for(let j=end;j<end+guardCells;j++)surrounding=Math.max(surrounding,env[j]!);
  if(surrounding>Math.max(.0008,peak*.08))continue;
  result.push({start:start*cell,end:end*cell,peak,channel});
 }
 return result;
}
function stereoCorrelation(buffer:StereoBuffer,lo:number,hi:number){let ll=0,rr=0,lr=0;for(let i=lo;i<hi;i++){const l=buffer[i*2]!,r=buffer[i*2+1]!;ll+=l*l;rr+=r*r;lr+=l*r;}return Math.abs(lr)/Math.max(1e-12,Math.sqrt(ll*rr));}
/** Chance correlation between a single impulse and an independently steady
 * low carrier is not proof of a stereo-linked transient. Require one and the
 * same periodic prediction to hold before, during and after that event on the
 * opposite channel. If it contains a second transient or changing phrase,
 * abstain from a single-channel source transfer. */
function stationaryOtherChannel(buffer:StereoBuffer,sr:number,event:Entrance):boolean {
 const ch=1-event.channel,window=Math.round(sr*.030),center=Math.round((event.start+event.end)/2),frames=buffer.length/2;
 const positions=[center-window,center,center+window];
 const minLag=Math.round(sr*.002),maxLag=Math.round(sr*.035),stride=4;
 if(positions[0]!-window/2-maxLag<0||positions[2]!+window/2>=frames)return false;
 const compare=(at:number,lag:number)=>{let a=0,b=0,ab=0;
  for(let i=Math.round(at-window/2);i<at+window/2;i+=stride){const x=buffer[i*2+ch]!,y=buffer[(i-lag)*2+ch]!;a+=x*x;b+=y*y;ab+=x*y;}
  return Math.min(a,b)>1e-9&&Math.max(a,b)/Math.min(a,b)<1.25?ab/Math.sqrt(a*b):-1;
 };
 let best=-1,lag=0;for(let l=minLag;l<=maxLag;l+=4){const c=compare(positions[0]!,l);if(c>best){best=c;lag=l;}}
 const initial=lag;for(let l=Math.max(minLag,initial-3);l<=Math.min(maxLag,initial+3);l++){const c=compare(positions[0]!,l);if(c>best){best=c;lag=l;}}
 return best>=.97&&positions.every(at=>compare(at,lag)>=.96);
}
/** Phase-continuous common clock plus exact source-sample preservation of
 * isolated transient bursts. Only acoustic silence surrounding a short hit
 * permits replacing the spectral smear; sustained neighbouring notes stay
 * on the phase clock. The same anchor is shared when both stereo channels
 * contain that hit, and a single-channel transfer requires independent
 * evidence that the other channel is uncorrelated. */
export function protectedSpectralClockStretch(buffer:StereoBuffer,ratio:number,sampleRate:number):{pcm:StereoBuffer;transferred:ReadonlyArray<{sourceStart:number;outputStart:number;channels:readonly number[]}>}{
 const pcm=spectralClockStretch(buffer,ratio,sampleRate),frames=buffer.length/2,outFrames=pcm.length/2;
 if(ratio===1)return {pcm,transferred:[]};
 // Longer than half of the 4096-point spectral window at 44.1kHz, plus
 // an independent 12 ms quiet crossfade. Never overlap another source hit.
 const guard=Math.ceil(2048+sampleRate*.022),fade=Math.ceil(sampleRate*.012),edgePad=Math.ceil(sampleRate*.004);
 const groups:Entrance[][]=[];const used=new Set<Entrance>();
 const l=isolatedEntrances(buffer,sampleRate,0,guard),r=isolatedEntrances(buffer,sampleRate,1,guard);
 const paired=sampleRate*.014;
 for(const a of l){const matches=r.filter(b=>!used.has(b)&&Math.abs(b.start-a.start)<=paired);if(matches.length===1){const b=matches[0]!;groups.push([a,b]);used.add(a);used.add(b);}}
 for(const a of [...l,...r])if(!used.has(a)&&!([...l,...r].some(b=>b.channel!==a.channel&&Math.abs(b.start-a.start)<guard*2))&&(stereoCorrelation(buffer,a.start-guard,a.end+guard)<.15||stationaryOtherChannel(buffer,sampleRate,a)))groups.push([a]);
 const transferred:{sourceStart:number;outputStart:number;channels:readonly number[]}[]=[];
 const lastEnd=[0,0];
 for(const g of groups.sort((a,b)=>a[0]!.start-b[0]!.start)){
  const at=Math.min(...g.map(x=>x.start)),end=Math.max(...g.map(x=>x.end)),target=Math.round(at*ratio),sourceLo=at-guard,sourceHi=end+guard;
  const outLo=target-guard,outHi=target+(sourceHi-at),channels=g.map(x=>x.channel);
  if(sourceLo<0||sourceHi>frames||outLo<0||outHi>outFrames||channels.some(ch=>outLo<lastEnd[ch]!))continue;
  // Each channel's original guard covered its own detection, not necessarily
  // the union span of a stereo pair. Inspect the entire exact copied union
  // beyond the measured event boundaries before allowing the transfer.
  let safe=true;
  for(const e of g){let power=0,count=0,peak=0;for(let i=sourceLo;i<sourceHi;i++){if(i>=e.start-edgePad&&i<e.end+edgePad)continue;const v=Math.abs(buffer[i*2+e.channel]!);power+=v*v;count++;peak=Math.max(peak,v);}if(!count||Math.sqrt(power/count)>Math.max(.0008,e.peak*.06)||peak>Math.max(.004,e.peak*.20))safe=false;}
  if(!safe)continue;
  for(let i=outLo;i<outHi;i++){
   const edge=Math.min(1,(i-outLo)/fade,(outHi-1-i)/fade),gain=.5-.5*Math.cos(Math.PI*Math.max(0,edge)),source=sourceLo+i-outLo;
   for(const ch of channels)pcm[2*i+ch]=pcm[2*i+ch]!*(1-gain)+buffer[2*source+ch]!*gain;
  }
  for(const ch of channels)lastEnd[ch]=outHi;
  transferred.push({sourceStart:at,outputStart:target,channels});
 }
 return {pcm,transferred};
}
