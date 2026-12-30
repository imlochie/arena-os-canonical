import {open} from "node:fs/promises";
import {createHash} from "node:crypto";
import {canonicalStemPcmGeometry} from "@workspace/arena/lib/waveyard/library/pcm-stem-geometry";
import {recoveryBindingKey,type RecoveryStemBinding} from "@workspace/arena/lib/waveyard/native-poisoned-bank-recovery";
/** Local only, same open file handle. Verify actual immutable bytes once per
 * inode/size/timestamp/checksum identity. Never cache PCM or trust a DB hash
 * instead of the actual contents. Remote objects fail closed upstream. */
const verified=new Map<string,true>();
async function readAllAt(file:Awaited<ReturnType<typeof open>>,buffer:Buffer,position:number,signal?:AbortSignal){
 let read=0;while(read<buffer.length){signal?.throwIfAborted();const r=await file.read(buffer,read,buffer.length-read,position+read);if(!r.bytesRead)throw Error("Native recovery source truncated.");read+=r.bytesRead;}
}
export async function readVerifiedNativeRecoveryRange(path:string,binding:RecoveryStemBinding,range:string|null,signal?:AbortSignal){
 const match=/^bytes=(\d+)-(\d+)$/.exec(range??"");
 if(!match)throw Error("Native recovery needs an exact bounded byte range.");
 const start=Number(match[1]),end=Number(match[2]),size=binding.frames*4+44;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>=size||end-start+1>1048576)throw Error("Native recovery range exceeds source extent.");
 const file=await open(path,"r");
 try{
  const identity=async()=>{const s=await file.stat({bigint:true});if(!s.isFile()||s.size!==BigInt(size))throw Error("Native recovery source size changed.");
    return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(":")+":"+binding.checksumSha256;};
  const key=await identity();
  const header=Buffer.alloc(44);await readAllAt(file,header,0,signal);
  if(canonicalStemPcmGeometry(header,size)?.frames!==binding.frames)throw Error("Native recovery source geometry changed.");
  if(!verified.has(key)){
   const hash=createHash("sha256"),scratch=Buffer.alloc(Math.min(1048576,size));
   for(let at=0;at<size;at+=scratch.length){const block=scratch.subarray(0,Math.min(scratch.length,size-at));await readAllAt(file,block,at,signal);hash.update(block);}
   if(hash.digest("hex")!==binding.checksumSha256||await identity()!==key)throw Error("Native recovery source checksum changed.");
   verified.set(key,true);if(verified.size>32)verified.delete(verified.keys().next().value!);
  }
  const bytes=Buffer.alloc(end-start+1);await readAllAt(file,bytes,start,signal);
  if(await identity()!==key)throw Error("Native recovery source changed during read.");
  return new Response(new Uint8Array(bytes),{status:206,headers:{"Content-Type":"audio/wav","Content-Range":`bytes ${start}-${end}/${size}`,"Content-Length":String(bytes.length),"Accept-Ranges":"bytes","Cache-Control":"private, no-store","X-Waveyard-Native-Recovery":recoveryBindingKey(binding)}});
 }finally{await file.close();}
}
