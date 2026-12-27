/** Read geometry only from canonical Waveyard PCM WAVs. Arbitrary RIFF clips,
 * compressed formats and files with metadata chunks must go through a real
 * decoder; a file size alone is never evidence of duration. */
export type StemPcmGeometry = { frames: number; sampleRate: number; channels: 2 };
export type GeometryRow = {
  id: string; stemType: string; engine: string; separationJobId: string;
  durationSeconds: number; codec: string | null; format: string | null; sampleRate: number | null;
  channels: number | null; fileSizeBytes: number | null; storageKey: string;
};
export function canonicalStemPcmGeometry(header: Uint8Array, actualSize: number): StemPcmGeometry | null {
  if (header.byteLength !== 44 || !Number.isSafeInteger(actualSize) || actualSize <= 44) return null;
  const v = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const tag = (start: number, expected: string) =>
    Array.from(expected).every((c, i) => v.getUint8(start+i) === c.charCodeAt(0));
  const rate = v.getUint32(24,true), data = v.getUint32(40,true);
  if (!tag(0,"RIFF") || !tag(8,"WAVE") || !tag(12,"fmt ") || !tag(36,"data")
    || v.getUint32(4,true) !== actualSize-8 || v.getUint32(16,true) !== 16
    || v.getUint16(20,true) !== 1 || v.getUint16(22,true) !== 2
    || rate !== 44100 || v.getUint32(28,true) !== rate*4
    || v.getUint16(32,true) !== 4 || v.getUint16(34,true) !== 16
    || data !== actualSize-44 || data <= 0 || data%4 !== 0) return null;
  return {frames:data/4,sampleRate:rate,channels:2};
}

export type ReadStemHeader = (storageKey: string) => Promise<{header:Uint8Array; size:number}>;
export async function readExactStemGeometry(row:GeometryRow,read:ReadStemHeader):Promise<StemPcmGeometry|null> {
  if (row.engine === "passthrough-unseparated" || row.format !== "wav" || row.codec !== "pcm_s16le"
    || row.sampleRate!==44100 || row.channels!==2 || row.fileSizeBytes===null || !Number.isSafeInteger(row.fileSizeBytes) || row.fileSizeBytes<=44) return null;
  try {
    const {header,size}=await read(row.storageKey);
    if (size!==row.fileSizeBytes) return null;
    const g=canonicalStemPcmGeometry(header,size);
    if (!g || Math.round(g.frames/g.sampleRate)!==row.durationSeconds) return null;
    return g;
  } catch { return null; }
}
/** Full coherent stem bank only. A missing lane, different geometry/job, or
 * unreadable correction asset must not define an "exact" lead timeline. */
export function coherentFullBankDuration(
  rows: readonly GeometryRow[], geometry: ReadonlyMap<string,StemPcmGeometry>,
): number | null {
  const roles=rows.filter(r=>r.stemType!=="mix-correction").map(r=>r.stemType);
  const expected=["vocals","drums","bass","other"];
  if (roles.length===6) expected.push("guitar","piano");
  if (roles.length!==expected.length || new Set(roles).size!==roles.length || !expected.every(x=>roles.includes(x))
    || new Set(rows.map(r=>r.separationJobId)).size!==1 || new Set(rows.map(r=>r.id)).size!==rows.length
    || rows.filter(r=>r.stemType==="mix-correction").length>1
    || rows.some(r=>r.engine==="passthrough-unseparated")) return null;
  const first=geometry.get(rows[0]?.id ?? "");
  if (!first || rows.some(r=>{ const g=geometry.get(r.id); return !g||g.frames!==first.frames||g.sampleRate!==first.sampleRate||g.channels!==first.channels; })) return null;
  return first.frames/first.sampleRate;
}


// The production storage path is deliberately bounded; LocalStorageProvider
// reports the complete object size even when serving a 44-byte range.
// Do not trust a remote or future provider that changes that contract.
import type { StorageProvider } from "../storage";
export function readExactStemGeometryFromStorage(
  row:GeometryRow,storage:Pick<StorageProvider,"openReadStream">,
):Promise<StemPcmGeometry|null> {
  return readExactStemGeometry(row, async (key) => {
    const object = await storage.openReadStream(key, { start: 0, end: 43 });
    try {
      if(object.start!==0||object.end!==43)throw new Error("Invalid stem header range");
      const chunks:Buffer[]=[];
      let length=0;
      for await(const chunk of object.stream) {
        const bytes=Buffer.from(chunk);
        length+=bytes.byteLength;
        if(length>44)throw new Error("Invalid stem header range");
        chunks.push(bytes);
      }
      return {header:Buffer.concat(chunks),size:object.size};
    } finally {
      object.stream.destroy();
    }
  });
}
