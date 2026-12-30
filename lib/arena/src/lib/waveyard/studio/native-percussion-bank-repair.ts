import {encodeWav16} from "../mixer/synth";
import type {NativeRolePcm} from "./native-lead-role-render";

export const NATIVE_PERCUSSION_REPAIR_MODEL="corroborated-percussion-v1";
type Original={sourceId:string;sourceChecksumSha256:string;sampleRate:44100;pcm:Float32Array};
type Bank={jobId:string;fingerprint:string;model:string;roles:readonly NativeRolePcm[]};
type Event={at:number;correlation:number;sourceCorrelation:number;projectionBeforeDb:number;projectionAfterDb:number};
export type NativePercussionRepairReport={
 version:typeof NATIVE_PERCUSSION_REPAIR_MODEL;sourceId:string;sourceChecksumSha256:string;
 baseJobId:string;witnessJobId:string;baseFingerprint:string;witnessFingerprint:string;
 baseRoles:Record<string,string>;witnessRoles:Record<string,string>;
 status:"corroborated"|"no-corroborated-transfer"|"unverified";reason:string;
 events:Event[];controls:number;touchedFrames:number;touchedSeconds:number;integerBankSumExact:boolean;
};
const sha=(value:string)=>/^[a-f0-9]{64}$/.test(value);
/** Render an exact signed PCM16 bank, without re-quantizing unchanged samples.
 * The generic mixer encoder intentionally uses 32767 scaling. Here each input
 * float is already on the signed PCM16 lattice and must round-trip identically. */
export function encodeExactPercussionBankWav(pcm:Float32Array){
 if(!Number.isSafeInteger(pcm.length/2)||pcm.length===0)throw Error("Exact stereo PCM16 samples are required.");
 const wav=encodeWav16(pcm,44100),view=new DataView(wav.buffer,wav.byteOffset,wav.byteLength);
 for(let i=0;i<pcm.length;i++){const q=pcm[i]!*32768;if(!Number.isInteger(q)||q< -32768||q>32767)throw Error("Exact PCM16 samples are required.");view.setInt16(44+i*2,q,true);}
 return wav;
}
const roleNames=["bass","drums","other","vocals"];
const roleHashes=(b:Bank)=>Object.fromEntries(b.roles.map(r=>[r.role,r.stemChecksumSha256]));
/** The caller must verify original asset bytes, role asset bytes, and completed
 * bank identity using immutable stored checksums. An independent complete model
 * is a corroborating witness, never a replacement for the selected bank.
 * Only role-balanced integer PCM16 transfers are allowed. */
export function deriveNativePercussionBank(original:Original,base:Bank,witness:Bank){
 const report:NativePercussionRepairReport={version:NATIVE_PERCUSSION_REPAIR_MODEL,
 sourceId:original.sourceId,sourceChecksumSha256:original.sourceChecksumSha256,
 baseJobId:base.jobId,witnessJobId:witness.jobId,baseFingerprint:base.fingerprint,witnessFingerprint:witness.fingerprint,
 baseRoles:roleHashes(base),witnessRoles:roleHashes(witness),status:"unverified",reason:"Two independent, complete, exact-clock PCM16 four-role banks are required.",
 events:[],controls:0,touchedFrames:0,touchedSeconds:0,integerBankSumExact:false};
 const refuse=()=>({report,drums:null,other:null});
 const frames=original.pcm.length/2;
 if(!original.sourceId||!sha(original.sourceChecksumSha256)||original.sampleRate!==44100||
 !Number.isSafeInteger(frames)||frames<44100*30||frames>44100*360||!base.jobId||!witness.jobId||base.jobId===witness.jobId||
 base.model===witness.model||base.model===NATIVE_PERCUSSION_REPAIR_MODEL||witness.model===NATIVE_PERCUSSION_REPAIR_MODEL||
 !base.model||!witness.model||!sha(base.fingerprint)||!sha(witness.fingerprint)||base.fingerprint===witness.fingerprint||
 !original.pcm.every(Number.isFinite))return refuse();
 for(const bank of [base,witness]){
  if(bank.roles.length!==4||[...bank.roles.map(r=>r.role)].sort().join(",")!==roleNames.join(",")||
   bank.roles.some(r=>r.sampleRate!==44100||r.sourceId!==original.sourceId||r.sourceChecksumSha256!==original.sourceChecksumSha256||
   !sha(r.stemChecksumSha256)||r.pcm.length!==original.pcm.length||!r.pcm.every(x=>Number.isFinite(x)&&x>=-1&&x<1&&Number.isInteger(x*32768))))return refuse();
 }
 const get=(b:Bank,role:string)=>b.roles.find(x=>x.role===role)!.pcm;
 const out=analyze(original.pcm,get(base,"drums"),get(base,"other"),get(witness,"drums"),get(witness,"other"));
 return {report:{...report,...out.report,status:out.report.events.length?"corroborated":"no-corroborated-transfer",
 reason:out.report.events.length?"Independent same-time source and alternate drum evidence corroborates a sparse Instruments-to-Drums transfer; audition the derived bank before adoption.":"No sparse percussion transfer met the independent source, split-window, displaced-control and instrument-preservation gates."} as NativePercussionRepairReport,
 drums:out.D,other:out.O};
}

const SR=44100,H=441,N=2646,eps=1e-12;
// Fixed Butterworth 3rd-order bandpass SOS at 44.1 kHz, zero phase
// forward/backward. This is diagnostic and does not mutate any input.
const SOS=[[0.019052332626007727,0.03810466525201545,0.019052332626007727,-1.300788332082615,0.5014757155887233],[1,0,-1,-1.0399165754557345,0.6390169222556841],[1,-2,1,-1.7616886670455187,0.8443913800217658]];
function band(input:Float32Array){const o=input.slice();for(const dir of [1,-1])for(const [b0,b1,b2,a1,a2] of SOS){for(let c=0;c<2;c++){let s1=0,s2=0;for(let k=0;k<o.length/2;k++){const i=(dir===1?k:o.length/2-1-k)*2+c,x=o[i]!,y=b0!*x+s1;s1=b1!*x-a1!*y+s2;s2=b2!*x-a2!*y;o[i]=y;}}}return o;}
const pow=(a:Float32Array,i:number,j:number)=>{let s=0;for(let k=i*2;k<j*2;k++)s+=a[k]!*a[k]!;return s/(2*(j-i))+eps;};
function fit(a:Float32Array,b:Float32Array,i:number,j:number,lag=0,parity?:number){let aa=eps,bb=eps,ab=0;for(let t=i;t<j;t++){if(parity!==undefined&&Math.floor((t-i)/H)%2!==parity)continue;for(let c=0;c<2;c++){const x=a[2*t+c]!,y=b[2*(t+lag)+c]!;aa+=x*x;bb+=y*y;ab+=x*y;}}return [ab/aa,ab/Math.sqrt(aa*bb)] as const;}
const db=(p:number)=>10*Math.log10(Math.max(eps,p));
const q=(v:Float32Array,f:number)=>{const s=v.slice().sort();return s[Math.floor((s.length-1)*f)]!;};
function analyze(source:Float32Array,oldDrum:Float32Array,oldOther:Float32Array,altDrum:Float32Array,altOther:Float32Array){
 const n=source.length/2;if(!Number.isSafeInteger(n)||n<SR*30||n>SR*360||[oldDrum,oldOther,altDrum,altOther].some(a=>a.length!==source.length))throw Error("Need exact full banks.");
 const A=band(source),X=band(oldOther),Y=band(oldDrum),V=band(altDrum),U=band(altOther),protectedMask=new Uint8Array(n);
 let controls=0;for(let i=0;i+SR/4<n;i+=SR/4){const j=i+SR/4;if(pow(X,i,j)>2*pow(Y,i,j)&&pow(U,i,j)>2*pow(V,i,j)&&pow(X,i,j)>10**(-38/10)){protectedMask.fill(1,i,j);controls++;}}
 const rms=Float32Array.from({length:Math.floor(n/H)},(_,i)=>Math.sqrt(pow(V,i*H,(i+1)*H)));
 const min=q(rms,.70),prom=q(rms,.75)*.12,peaks:number[]=[];for(let i=1;i<rms.length-1;i++){if(rms[i]!<min||rms[i]!<=rms[i-1]!||rms[i]!<rms[i+1]!)continue;let l=rms[i]!,r=rms[i]!;for(let j=i-1;j>=0;j--){l=Math.min(l,rms[j]!);if(rms[j]!>rms[i]!)break;}for(let j=i+1;j<rms.length;j++){r=Math.min(r,rms[j]!);if(rms[j]!>rms[i]!)break;}if(rms[i]!-Math.max(l,r)>=prom)peaks.push(i);}
 const selected:number[]=[];for(const i of peaks.sort((a,b)=>rms[b]!-rms[a]!)){if(!selected.some(j=>Math.abs(i-j)<12))selected.push(i);}selected.sort((a,b)=>a-b);
 const events=[];let lastEnd=0,modified=0;let D:Float32Array|null=null,O:Float32Array|null=null;
 for(const k of selected){const mid=k*H+Math.floor(H/2),i=mid-N/2,j=i+N;if(i<SR/2||j+SR/2>=n||i<lastEnd||protectedMask.subarray(i,j).some(Boolean))continue;
  const [c,cr]=fit(V,X,i,j),[,ar]=fit(V,A,i,j);
  if(pow(X,i,j)<10**(-45/10)||pow(U,i,j)>pow(X,i,j)*.08||pow(V,i,j)<pow(X,i,j)*.5||c<.15||cr<.68||ar<.65)continue;
  const [c1,r1]=fit(V,X,i,j,0,0),[c2,r2]=fit(V,X,i,j,0,1);
  if(Math.min(c1,c2)<.12||Math.min(r1,r2)<.56||Math.max(c1,c2)>2*Math.min(c1,c2))continue;
  const ctl=Math.max(...[-9702,9702,6835].map(l=>Math.abs(fit(V,X,i,j,l)[0])));if(Math.min(c1,c2)<Math.max(.12,3*ctl))continue;
  const fac=Math.min(.95*Math.min(c1,c2),1);let dot=0,energy=0,safe=true;const q=new Int16Array(N*2);
  for(let t=i;t<j&&safe;t++){const f=(t-i)/(N-1),w=f<.2?.5*(1+Math.cos(Math.PI*(2*f/.4-1))):f>.8?.5*(1+Math.cos(Math.PI*(2*f/.4-2/.4+1))):1;
   for(let c=0;c<2;c++){const s=t*2+c,z=Math.round(fac*V[s]!*w*32768);if(z<-32768||z>32767||Math.round(oldOther[s]!*32768)-z<-32768||Math.round(oldOther[s]!*32768)-z>32767||Math.round(oldDrum[s]!*32768)+z<-32768||Math.round(oldDrum[s]!*32768)+z>32767){safe=false;break;}
    q[(t-i)*2+c]=z;dot+=V[s]!*(X[s]!-z/32768);energy+=V[s]!*V[s]!;}}
  const after=dot/(energy+eps);if(!safe||Math.abs(after)>Math.abs(c)*.8)continue;
  D??=oldDrum.slice();O??=oldOther.slice();for(let t=i;t<j;t++){for(let c=0;c<2;c++){const k=t*2+c,z=q[(t-i)*2+c]!;O[k]=(Math.round(oldOther[k]!*32768)-z)/32768;D[k]=(Math.round(oldDrum[k]!*32768)+z)/32768;if(Math.round(O[k]!*32768)+Math.round(D[k]!*32768)!==Math.round(oldOther[k]!*32768)+Math.round(oldDrum[k]!*32768))throw Error("integer sum changed");}}lastEnd=j;modified+=N;events.push({at:mid/SR,correlation:cr,sourceCorrelation:ar,projectionBeforeDb:db(c*c),projectionAfterDb:db(after*after)});
 }
 return {report:{events,controls,touchedFrames:modified,touchedSeconds:modified/SR,integerBankSumExact:true as const},D,O};
}
