import {createHash} from "node:crypto";
import {createWriteStream} from "node:fs";
import {open,stat,statfs} from "node:fs/promises";
import {pipeline} from "node:stream/promises";
import {Transform} from "node:stream";
import {spawn} from "node:child_process";
import {freemem} from "node:os";
import type {StorageProvider} from "../storage";
import {resolveToolPath} from "../ffmpeg";
import type {NativeRawBankReconstruction,NativeRawBankReconstructionWindow} from "../studio/native-rhythm-bank-comparison";
import type {NativeRolePcm} from "../studio/native-lead-role-render";

const MAX_FRAMES=44100*900;
const MAX_STEM_BYTES=MAX_FRAMES*4+1024*1024;
const BLOCK=16384;
const MAX_SOURCE_BYTES=500*1024*1024;
const DISK_RESERVE=128*1024*1024;
export const RAW_BANK_CAPTURE_SCOPE="verified-stored-audio-snapshot-v1" as const;
export function rawBankRequiredDiskBytes(maxSourceBytes:number,roleCount:number){
 if(!Number.isSafeInteger(maxSourceBytes)||maxSourceBytes<1||![4,6].includes(roleCount))throw Error("Invalid audit storage bounds.");
 return Math.min(MAX_SOURCE_BYTES,maxSourceBytes)+MAX_FRAMES*8+roleCount*MAX_STEM_BYTES+DISK_RESERVE;
}
const sha=(v:string)=>/^[a-f0-9]{64}$/.test(v);
type Reader={frames:number;read(start:number,frames:number):Promise<Float32Array>;close():Promise<void>};
type BoundFile={storageKey:string;checksumSha256:string};
type Role=NativeRolePcm["role"];
export type RawBankStreamingResult={reconstruction:NativeRawBankReconstruction;rawBankPeak:number;overRangeSamples:number};
type Power={source:number;bank:number;residual:number;cross:number};
const power=():Power=>({source:0,bank:0,residual:0,cross:0});
const db=(a:number,b:number)=>a>0&&b>0?10*Math.log10(a/b):null;
const finish=(v:Power,startFrame:number,endFrame:number):NativeRawBankReconstructionWindow=>{
 const count=(endFrame-startFrame)*2;
 return {startFrame,endFrame,sourceMeanSquare:v.source/count,bankMeanSquare:v.bank/count,residualMeanSquare:v.residual/count,snrDb:db(v.source,v.residual),combinedDeltaDb:db(v.bank,v.source),signedCorrelation:v.source>0&&v.bank>0?Math.max(-1,Math.min(1,v.cross/Math.sqrt(v.source*v.bank))):null,exactSum:v.residual===0};
};
/** Match V1 sum order and per-sample accumulation, including quarter split.
 * No sum audio is written. Bounded chunks, no input-dependent alignment. */
export async function measureNativeRawBankChunks(source:Reader,lanes:readonly {role:Role;stemChecksumSha256:string;reader:Reader}[],identity:{sourceId:string;sourceChecksumSha256:string;bankFingerprint:string;model:string},signal:AbortSignal):Promise<RawBankStreamingResult>{
 const frames=source.frames;
 const expected=lanes.length===6?["vocals","drums","bass","other","guitar","piano"]:["vocals","drums","bass","other"];
 if(!identity.sourceId||!sha(identity.sourceChecksumSha256)||!sha(identity.bankFingerprint)||!identity.model||!Number.isSafeInteger(frames)||frames<4||frames>MAX_FRAMES||lanes.length!==expected.length||expected.some(role=>lanes.filter(l=>l.role===role).length!==1)||lanes.some(l=>!sha(l.stemChecksumSha256)||l.reader.frames!==frames))throw Error("Invalid complete-bank geometry.");
 const ordered=expected.map(role=>lanes.find(l=>l.role===role)!);
 const quarters:NativeRawBankReconstructionWindow[]=[],total=power();
 let rawBankPeak=0,overRangeSamples=0;
 for(let q=0;q<4;q++){
  const start=Math.floor(frames*q/4),end=Math.floor(frames*(q+1)/4),v=power();
  for(let p=start;p<end;p+=BLOCK){
   signal.throwIfAborted();
   const n=Math.min(BLOCK,end-p),x=await source.read(p,n),ys=await Promise.all(ordered.map(l=>l.reader.read(p,n)));
   if(x.length!==n*2||ys.some(y=>y.length!==x.length))throw Error("Incomplete bank samples.");
   for(let i=0;i<x.length;i++){
    let y=0;for(const lane of ys)y+=lane[i]!;
    const o=x[i]!;if(!Number.isFinite(o)||!Number.isFinite(y))throw Error("Non-finite source samples.");
    const d=o-y;v.source+=o*o;v.bank+=y*y;v.residual+=d*d;v.cross+=o*y;
    rawBankPeak=Math.max(rawBankPeak,Math.abs(y));if(Math.abs(y)>1)overRangeSamples++;
   }
  }
  total.source+=v.source;total.bank+=v.bank;total.residual+=v.residual;total.cross+=v.cross;
  quarters.push(finish(v,start,end));
 }
 signal.throwIfAborted();
 return {reconstruction:{version:"raw-primary-bank-reconstruction-v1",...identity, sampleRate:44100,frames,roles:ordered.map(l=>({role:l.role,stemChecksumSha256:l.stemChecksumSha256})),full:finish(total,0,frames),quarters,roleQuality:"not-established"},rawBankPeak,overRangeSamples};
}

async function stage(storage:StorageProvider,input:BoundFile,path:string,max:number,signal:AbortSignal){
 signal.throwIfAborted();
 if(!sha(input.checksumSha256))throw Error("Missing exact checksum.");
 const read=await storage.openReadStream(input.storageKey);
 if(!Number.isSafeInteger(read.size)||read.size<1||read.size>max||read.start!==0||read.end!==read.size-1){read.stream.destroy();throw Error("Storage object exceeds bounds.");}
 const hash=createHash("sha256");let size=0;
 await pipeline(read.stream,new Transform({transform(chunk,_encoding,done){size+=chunk.length;if(size>read.size)return done(Error("Storage length mismatch."));hash.update(chunk);done(null,chunk);}}),createWriteStream(path,{flags:"wx",mode:0o600}),{signal});
 if(size!==read.size||hash.digest("hex")!==input.checksumSha256)throw Error("Storage checksum mismatch.");
}

/** Strict native PCM16 parser. Match existing native source geometry for
 * canonical mono/stereo 44100; unsupported non-WAV source uses identical
 * ffmpeg arguments. Never reinterpret malformed canonical role files. */
async function wavReader(path:string,allowMono:boolean):Promise<Reader|null>{
 const f=await open(path,"r");let owned=true;
 try{
  const size=(await f.stat()).size;
  const head=Buffer.alloc(12);if((await f.read(head,0,12,0)).bytesRead!==12)return null;
  if(head.toString("ascii",0,4)!=="RIFF"||head.toString("ascii",8,12)!=="WAVE")return null;
  const riffEnd=head.readUInt32LE(4)+8;if(riffEnd!==size)throw Error("Malformed WAV length.");
  let channels=0,rate=0,bits=0,format=0;let offset=12;
  for(let count=0;offset+8<=size&&count<1024;count++){
   const chunk=Buffer.alloc(8);if((await f.read(chunk,0,8,offset)).bytesRead!==8)throw Error("Truncated WAV chunk.");
   const id=chunk.toString("ascii",0,4),len=chunk.readUInt32LE(4),at=offset+8;
   if(at+len>size)throw Error("Truncated WAV data.");
   if(id==="fmt "){
    if(channels||len<16)throw Error("Invalid WAV format.");
    const fmt=Buffer.alloc(16);if((await f.read(fmt,0,16,at)).bytesRead!==16)throw Error("Truncated WAV format.");
    format=fmt.readUInt16LE(0);channels=fmt.readUInt16LE(2);rate=fmt.readUInt32LE(4);bits=fmt.readUInt16LE(14);
    if(format===1&&bits===16&&(fmt.readUInt16LE(12)!==channels*2||fmt.readUInt32LE(8)!==rate*channels*2))throw Error("Invalid WAV geometry.");
   }else if(id==="data"){
    if(format!==1||bits!==16||rate!==44100||!(channels===2||allowMono&&channels===1))return null;
    const stride=channels*2,frames=len/stride;if(!Number.isSafeInteger(frames)||frames<4||frames>MAX_FRAMES)throw Error("WAV frames out of bounds.");
    owned=false;
    return {frames,async read(start,n){
      if(start<0||n<1||n>BLOCK||start+n>frames)throw Error("Invalid read range.");
      const b=Buffer.alloc(n*stride);if((await f.read(b,0,b.length,at+start*stride)).bytesRead!==b.length)throw Error("Short PCM read.");
      const x=new Float32Array(n*2);
      for(let i=0;i<n;i++){x[i*2]=b.readInt16LE(i*stride)/32768;x[i*2+1]=b.readInt16LE(i*stride+(channels===2?2:0))/32768;}
      return x;
    },close:()=>f.close()};
   }
   offset=at+len+(len%2);
  }
  throw Error("WAV data unavailable.");
 }finally{if(owned)await f.close();}
}
async function ffmpegReader(source:string,out:string,signal:AbortSignal):Promise<Reader>{
 const tool=await resolveToolPath("ffmpeg");if(!tool)throw Error("Source decode requires FFmpeg.");
 const child=spawn(tool.path,["-nostdin","-protocol_whitelist","file,pipe","-format_whitelist","wav,flac,mp3,ogg,aac,aiff","-threads","1","-i",source,"-ac","2","-ar","44100","-f","f32le","-"],{stdio:["ignore","pipe","ignore"],signal});
 const done=new Promise<void>((resolve,reject)=>{child.once("error",reject);child.once("close",code=>code===0?resolve():reject(Error("Source decode failed.")));});
 let size=0;
 const writing=pipeline(child.stdout,new Transform({transform(chunk,_enc,cb){size+=chunk.length;cb(size>MAX_FRAMES*8?Error("Source decode exceeds bounds."):null,chunk);}}),createWriteStream(out,{flags:"wx",mode:0o600}),{signal});
 try{await Promise.all([done,writing]);}
 catch(e){child.kill("SIGKILL");await Promise.allSettled([done,writing]);throw e;}
 const frames=size/8;if(!Number.isSafeInteger(frames)||frames<4||frames>MAX_FRAMES||(await stat(out)).size!==size)throw Error("Invalid decoded source geometry.");
 const f=await open(out,"r");
 return {frames,async read(start,n){if(start<0||n<1||n>BLOCK||start+n>frames)throw Error("Invalid range.");
  const b=Buffer.alloc(n*8);if((await f.read(b,0,b.length,start*8)).bytesRead!==b.length)throw Error("Short source read.");
  const x=new Float32Array(n*2);for(let i=0;i<x.length;i++)x[i]=b.readFloatLE(i*4);return x;},close:()=>f.close()};
}
/** Caller supplies an isolated disposable temp directory and verifies all
 * DB bindings before and after. Temporary files never contain summed audio. */
export async function measureStoredNativeRawBank(input:{storage:StorageProvider;source:BoundFile;roles:readonly (BoundFile&{role:Role})[];identity:{sourceId:string;sourceChecksumSha256:string;bankFingerprint:string;model:string};tempDir:string;signal:AbortSignal;maxSourceBytes:number}){
 const {storage,source,roles,identity,tempDir,signal}=input;
 if(source.checksumSha256!==identity.sourceChecksumSha256||!Number.isSafeInteger(input.maxSourceBytes)||input.maxSourceBytes<1||![4,6].includes(roles.length))throw Error("Invalid source binding.");
 const disk=await statfs(tempDir);
 const freeBytes=disk.bavail*disk.bsize,required=rawBankRequiredDiskBytes(input.maxSourceBytes,roles.length);
 // Linux tmpfs consumes memory as well as filesystem capacity. Preserve a
 // conservative additional RAM reserve instead of assuming temporary bytes
 // are on physical storage.
 if(!Number.isFinite(freeBytes)||freeBytes<required||(disk.type===0x01021994&&freemem()<required+256*1024*1024))throw Error("Insufficient temporary disk capacity for a full-source audit.");
 const readers:Reader[]=[];
 try{
  const p=tempDir+"/raw-bank-source";await stage(storage,source,p,Math.min(input.maxSourceBytes,MAX_SOURCE_BYTES),signal);
  const raw=await wavReader(p,true)??await ffmpegReader(p,tempDir+"/raw-bank-source.f32",signal);readers.push(raw);
  const lanes=[];
  for(let i=0;i<roles.length;i++){
   const r=roles[i]!,p=tempDir+"/raw-bank-role-"+i;await stage(storage,r,p,MAX_STEM_BYTES,signal);
   const reader=await wavReader(p,false);if(!reader)throw Error("Canonical role WAV required.");readers.push(reader);
   if(reader.frames!==raw.frames)throw Error("Role geometry mismatch.");
   lanes.push({role:r.role,stemChecksumSha256:r.checksumSha256,reader});
  }
  return await measureNativeRawBankChunks(raw,lanes,identity,signal);
 }finally{await Promise.allSettled(readers.map(r=>r.close()));}
}
