import {timeStretch,timeStretchDrumAttacks} from "../elastic";
export const TRIPLET_DRUM_LEVEL_MODE="triplet-drum-level-anchored-v1" as const;
export const tripletDrumLevelEligible=(ratio:number,pitch:number)=>Number.isFinite(ratio)&&ratio>=.92&&ratio<=1.12&&ratio!==1&&pitch===0;
const db=(x:number)=>20*Math.log10(Math.max(1e-10,x));
function power(a:Float32Array,x:number,z:number){let s=0;for(let i=x*2;i<z*2;i++)s+=a[i]!**2;return Math.sqrt(s/Math.max(1,(z-x)*2))}
function stereo(a:Float32Array,x:number,z:number){let l=0,r=0,c=0;for(let i=x*2;i<z*2;i+=2){const u=a[i]!,v=a[i+1]!;l+=u*u;r+=v*v;c+=u*v;}return c/Math.max(1e-12,Math.sqrt(l*r));}
/** Keep transient geometry intact; a shared, smoothly interpolated level
 * adjustment only moderates measured active-window drift from the ordinary
 * same-rate preparation, never mixes two phase-displaced waveforms. */
export function prepareTripletDrumLevel(source:Float32Array,ratio:number){
 if(!tripletDrumLevelEligible(ratio,0)||source.length%2)throw Error("Unverified triplet drum rate.");
 const frames=source.length/2,standard=timeStretch(source,ratio,44100),pcm=timeStretchDrumAttacks(source,ratio,44100);
 if(pcm.length!==standard.length||pcm.length!==Math.round(frames*ratio)*2)throw Error("Triplet drum preparation length mismatch.");
 const knots:{center:number;gain:number}[]=[];
 for(let a=0;a<frames;a+=4410){const z=Math.min(frames,a+4410),i=Math.round(a*ratio),j=Math.round(z*ratio),s=power(source,a,z),b=power(standard,i,j),c=power(pcm,i,j);let gain=1;
  if(s>=.014&&b>=.007&&c>=.007){const x=db(c/b),target=Math.max(-.6,Math.min(.6,x));gain=10**(Math.max(-1,Math.min(1,target-x))/20);}
  knots.push({center:Math.round((i+j)/2),gain});
 }
 for(let i=0,j=0;i<pcm.length/2;i++){while(j+1<knots.length&&knots[j+1]!.center<i)j++;const a=knots[j]!,b=knots[j+1]??a,g=a.gain+(b.gain-a.gain)*Math.max(0,Math.min(1,(i-a.center)/Math.max(1,b.center-a.center)));pcm[2*i]*=g;pcm[2*i+1]*=g;}
 return {pcm,standard};
}
export type TripletDrumLevelProof={activeWindows:number;activeLevelDeltaP90Db:number;stereoDeltaP90:number;quietViolations:number};
export function measureTripletDrumLevel(source:Float32Array,standard:Float32Array,pcm:Float32Array,ratio:number):TripletDrumLevelProof{
 const frames=source.length/2,levels:number[]=[],stereos:number[]=[];let quietViolations=0;
 for(let at=4410;at+4410<frames-4410;at+=4410){const i=Math.round(at*ratio),j=Math.round((at+4410)*ratio),s=power(source,at,at+4410),a=power(standard,i,j),b=power(pcm,i,j);
  if(s<.005&&db(b)>Math.max(-43,db(a)+1.5))quietViolations++;
  else if(s>=.014&&a>=.007){levels.push(Math.abs(db(b/a)));stereos.push(Math.abs(stereo(standard,i,j)-stereo(pcm,i,j)));}
 }
 const q=(a:number[])=>a.sort((x,y)=>x-y)[Math.floor(.9*(a.length-1))]??Infinity;
 return {activeWindows:levels.length,activeLevelDeltaP90Db:q(levels),stereoDeltaP90:q(stereos),quietViolations};
}
export function tripletDrumLevelProofAccepted(p:TripletDrumLevelProof|undefined){return !!p&&Number.isSafeInteger(p.activeWindows)&&p.activeWindows>=100&&Number.isFinite(p.activeLevelDeltaP90Db)&&p.activeLevelDeltaP90Db>=0&&p.activeLevelDeltaP90Db<=1&&Number.isFinite(p.stereoDeltaP90)&&p.stereoDeltaP90>=0&&p.stereoDeltaP90<=.12&&p.quietViolations===0;}
