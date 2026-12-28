import { open, rm } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";

export const DEEP_PCM_COPY_CHUNK_BYTES = 256 * 1024;

export function assertDeepOutputRoles(
  stems: readonly { stemType: string; path: string }[], expected: readonly string[],
): void {
  const roles = stems.map(s => s.stemType);
  if (roles.length !== expected.length || new Set(roles).size !== roles.length ||
      !expected.every(role => roles.includes(role)) ||
      new Set(stems.map(s => s.path)).size !== stems.length) {
    throw new Error("Deep separation returned an incomplete, duplicate, or unexpected stem bank.");
  }
}

async function readExact(file: FileHandle, buffer: Buffer, size: number, position: number): Promise<void> {
  let done = 0;
  while (done < size) {
    const {bytesRead} = await file.read(buffer, done, size-done, position+done);
    if (!bytesRead) throw new Error("Truncated Deep PCM file.");
    done += bytesRead;
  }
}
async function writeExact(file: FileHandle, buffer: Buffer, size: number, position: number): Promise<void> {
  let done = 0;
  while (done < size) {
    const {bytesWritten} = await file.write(buffer, done, size-done, position+done);
    if (!bytesWritten) throw new Error("Could not write Deep PCM file.");
    done += bytesWritten;
  }
}

/** Store the exact 16-bit samples in Waveyard's canonical 44-byte RIFF layout,
 * rejecting a wrong clock instead of trimming, padding or requantizing.
 * Header walking and sample copying are bounded even for long tracks. */
export async function canonicalizeDeepOutputPcm(
  input: string, output: string, expectedFrames: number,
): Promise<{frames: number; bytes: number}> {
  if (!Number.isSafeInteger(expectedFrames) || expectedFrames <= 0 || expectedFrames*4 > 0xffffffff-36)
    throw new Error("Invalid expected Deep PCM frame count.");
  const source = await open(input, "r");
  let target: FileHandle | undefined;
  let created = false;
  try {
    const info = await source.stat();
    if (!info.isFile() || info.size < 44 || info.size > 0xffffffff+8)
      throw new Error("Invalid Deep PCM RIFF size.");
    const header = Buffer.alloc(44);
    await readExact(source, header, 12, 0);
    if (header.toString("ascii",0,4)!=="RIFF" || header.toString("ascii",8,12)!=="WAVE" ||
        header.readUInt32LE(4)!==info.size-8)
      throw new Error("Invalid Deep PCM RIFF header.");
    let format = false, dataOffset = -1, dataSize = 0;
    // Exact file geometry, including pad bytes. Bound pathological metadata
    // chunk count to protect the worker from malformed headers.
    let offset = 12, chunks = 0;
    for (; offset < info.size;) {
      if (++chunks>4096 || offset+8>info.size) throw new Error("Invalid Deep PCM chunk geometry.");
      await readExact(source, header, 8, offset);
      const tag = header.toString("ascii",0,4), size = header.readUInt32LE(4);
      const start = offset+8, next = start+size+(size&1);
      if (next>info.size) throw new Error("Truncated Deep PCM chunk.");
      if (tag==="fmt ") {
        if (format || size<16) throw new Error("Invalid Deep PCM format chunk.");
        await readExact(source,header,Math.min(size,40),start);
        const code=header.readUInt16LE(0);
        // Standard PCM or explicit WAVE_FORMAT_EXTENSIBLE PCM subtype with
        // sixteen valid bits. No compressed data mislabeled as PCM.
        const isPcm = code===1 || (code===0xfffe && size>=40 &&
          header.readUInt16LE(16)>=22 && header.readUInt16LE(18)===16 &&
          header.subarray(24,40).equals(Buffer.from("0100000000001000800000aa00389b71","hex")));
        if (!isPcm || header.readUInt16LE(2)!==2 || header.readUInt32LE(4)!==44100 ||
            header.readUInt32LE(8)!==176400 || header.readUInt16LE(12)!==4 ||
            header.readUInt16LE(14)!==16) throw new Error("Deep output must be 44100 Hz stereo PCM16.");
        format=true;
      } else if (tag==="data") {
        if (!format || dataOffset>=0) throw new Error("Invalid Deep PCM data chunk.");
        dataOffset=start; dataSize=size;
      }
      offset=next;
    }
    if (!format || dataOffset<0 || dataSize!==expectedFrames*4)
      throw new Error("Deep output frame count does not match the exact decoded source clock.");
    // Canonical header ensures the existing bounded geometry reader and all
    // downstream consumers keep their current format contract.
    header.fill(0);
    header.write("RIFF",0); header.writeUInt32LE(36+dataSize,4); header.write("WAVEfmt ",8);
    header.writeUInt32LE(16,16); header.writeUInt16LE(1,20); header.writeUInt16LE(2,22);
    header.writeUInt32LE(44100,24); header.writeUInt32LE(176400,28);
    header.writeUInt16LE(4,32); header.writeUInt16LE(16,34);
    header.write("data",36); header.writeUInt32LE(dataSize,40);
    target=await open(output,"wx"); created=true;
    await writeExact(target,header,44,0);
    const block=Buffer.alloc(Math.min(dataSize,DEEP_PCM_COPY_CHUNK_BYTES));
    for(let copied=0;copied<dataSize;) {
      const n=Math.min(block.length,dataSize-copied);
      await readExact(source,block,n,dataOffset+copied);
      await writeExact(target,block,n,44+copied);
      copied+=n;
    }
    if ((await source.stat()).size!==info.size) throw new Error("Deep PCM source changed during copy.");
    await target.close(); target=undefined;
    return {frames:expectedFrames,bytes:44+dataSize};
  } catch(error) {
    if(target)await target.close().catch(()=>undefined);
    if(created)await rm(output,{force:true});
    throw error;
  } finally {await source.close();}
}
