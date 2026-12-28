import { mkdtemp, open, writeFile, statfs } from "node:fs/promises";
import { rmSync, mkdtempSync, writeFileSync, statfsSync } from "node:fs";
import { freemem, tmpdir } from "node:os";
import { join } from "node:path";

const MiB = 1024 * 1024;
export const PREPARED_RAM_BYTES = 96 * MiB;
export const PREPARED_MAX_BYTES = 192 * MiB;
const TTL_MS = 10 * 60 * 1000;

type Entry = { key: string; frames: number; last: number; readers: number }
  & ({ pcm: Float32Array } | { path: string; directory: string });
type Request = {
  key: string; sourceFrames: number; preparedFrames: number;
  pitchSemitones: number; from: number; to: number;
  /** Optional full-clock scratch budget for a cropped exact role whose
   * parent shared replay is substantially longer than the returned clip. */
  workingBytes?:number;
  prepare: () => Promise<Float32Array>;
};
type Result = { status: 200; samples: Float32Array } | { status: 409 | 422; error: string };

/** One whole-source transform at a time. Short transforms retain one RAM
 * entry; long transforms retain at most two private, process-local disk
 * entries. A range read never repeats a whole-track transform or changes its
 * sample clock. All source authorization and identity checks are upstream. */
export class PreparedRoleRangeCache {
  private entries = new Map<string, Entry>();
  private pending: { key: string; promise: Promise<Entry> } | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly ramBytes: number;
  private readonly maxBytes: number;
  private readonly freeMemory: () => number;
  private readonly ttl: number;
  private readonly clock: () => number;
  private readonly onExit = () => { this.dispose(); };

  constructor(options: { ramBytes?: number; maxBytes?: number; freeMemory?: () => number;
    ttlMs?: number; clock?: () => number } = {}) {
    this.ramBytes = options.ramBytes ?? PREPARED_RAM_BYTES;
    this.maxBytes = options.maxBytes ?? PREPARED_MAX_BYTES;
    this.freeMemory = options.freeMemory ?? freemem;
    this.ttl = options.ttlMs ?? TTL_MS;
    this.clock = options.clock ?? Date.now;
  }

  private startCleanup() {
    if (this.timer) return;
    process.once("exit", this.onExit);
    this.timer = setInterval(() => {
      try { this.expire(); } catch (err) { console.warn("Prepared audio cache cleanup failed", err); }
    }, Math.max(1000, Math.min(60_000, this.ttl)));
    this.timer.unref();
  }

  private drop(entry: Entry) {
    if (entry.readers) return false;
    if ("directory" in entry) rmSync(entry.directory, { recursive: true, force: true });
    this.entries.delete(entry.key);
    return true;
  }

  private expire() {
    for (const entry of this.entries.values())
      if (this.clock() - entry.last >= this.ttl) this.drop(entry);
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    process.removeListener("exit", this.onExit);
    for (const entry of this.entries.values()) {
      try { this.drop(entry); } catch (err) { console.warn("Prepared audio cache cleanup failed", err); }
    }
  }

  async read(request: Request): Promise<Result> {
    const { key, sourceFrames, preparedFrames, from, to, pitchSemitones } = request;
    const sourceBytes = sourceFrames * 8, preparedBytes = preparedFrames * 8;
    if (![sourceFrames, preparedFrames, from, to].every(Number.isSafeInteger) ||
        sourceFrames <= 0 || preparedFrames <= 0 || from < 0 || to <= from ||
        to > preparedFrames || to - from > 44100 * 15 ||
        sourceBytes > this.maxBytes || preparedBytes > this.maxBytes)
      return { status: 422, error: "Prepared role exceeds the server preview budget or range." };
    this.expire();
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.pending) {
        if (this.pending.key !== key) return { status: 409, error: "Another prepared role is loading. Retry shortly." };
      } else {
        if(request.workingBytes!==undefined&&(!Number.isSafeInteger(request.workingBytes)||request.workingBytes<0||
          this.freeMemory()<request.workingBytes))
          return {status:409,error:"Not enough free memory for the complete accepted lead clock. Retry shortly."};
        const disk = Math.max(sourceBytes, preparedBytes) > this.ramBytes;
        if (disk) {
          // Budget the input, decoded stereo, elastic output + working arrays,
          // and extra pitch transform buffers, with headroom for the host.
          const needed = 512 * MiB + sourceBytes * 2 + preparedBytes * (pitchSemitones ? 7 : 4);
          if (this.freeMemory() < needed)
            return { status: 409, error: "Not enough free memory to prepare this long role. Retry shortly." };
          // No idle large RAM array should compete with the long transform.
          for (const existing of this.entries.values()) if ("pcm" in existing) this.drop(existing);
          const longEntries = [...this.entries.values()].filter(e => "path" in e).sort((a,b) => a.last-b.last);
          if (longEntries.length >= 2 && !longEntries.some(e => this.drop(e)))
            return { status: 409, error: "Prepared roles are in use. Retry shortly." };
        } else {
          for (const existing of this.entries.values())
            if ("pcm" in existing && !this.drop(existing))
              return { status: 409, error: "Another prepared role is in use. Retry shortly." };
        }
        this.startCleanup();
        const promise = this.prepare(request, disk);
        this.pending = { key, promise };
      }
      const pending = this.pending!;
      try { entry = await pending.promise; }
      finally { if (this.pending === pending) this.pending = null; }
    }
    if (entry.frames !== preparedFrames)
      return { status: 422, error: "Prepared audio clock does not match the saved role." };
    entry.readers++;
    entry.last = this.clock();
    try {
      if ("pcm" in entry) return { status: 200, samples: entry.pcm.slice(from * 2, to * 2) };
      const buffer = Buffer.allocUnsafeSlow((to-from)*8);
      const handle = await open(entry.path, "r");
      try {
        if ((await handle.stat()).size !== preparedBytes) throw Error("Prepared audio cache size mismatch.");
        for (let written=0;written<buffer.length;) {
          const { bytesRead } = await handle.read(buffer,written,buffer.length-written,from*8+written);
          if (!bytesRead) throw Error("Incomplete prepared audio range.");
          written+=bytesRead;
        }
      } finally { await handle.close(); }
      // Cache files contain this process's native Float32 layout. The HTTP
      // route serializes the returned samples explicitly as little endian.
      return { status: 200, samples: new Float32Array(buffer.buffer,buffer.byteOffset,buffer.length/4) };
    } finally {
      entry.readers--;
      entry.last = this.clock();
    }
  }

  /** Reuse the exact whole-role PCM already prepared by a verified preview.
   * No second transform or additional whole-role allocation is needed. This
   * is opportunistic: a full cache, competing request, or disk failure must
   * never change the preview or the saved fit. */
  seedLong(key:string,sourceFrames:number,preparedFrames:number,pcm:Float32Array):boolean {
    const sourceBytes=sourceFrames*8,preparedBytes=preparedFrames*8;
    if(!Number.isSafeInteger(sourceFrames)||!Number.isSafeInteger(preparedFrames)||sourceFrames<=0||
      preparedFrames<=0||sourceBytes>this.maxBytes||preparedBytes>this.maxBytes||
      Math.max(sourceBytes,preparedBytes)<=this.ramBytes||pcm.length!==preparedFrames*2||this.pending) return false;
    this.expire();
    const cached=this.entries.get(key);
    if(cached){cached.last=this.clock();return cached.frames===preparedFrames;}
    const space=statfsSync(tmpdir());
    if(space.bavail*space.bsize<preparedBytes+256*MiB)return false;
    const longEntries=[...this.entries.values()].filter(e=>"path" in e).sort((a,b)=>a.last-b.last);
    if(longEntries.length>=2&&!longEntries.some(e=>this.drop(e)))return false;
    const directory=mkdtempSync(join(tmpdir(),"waveyard-prepared-")),path=join(directory,"role.f32");
    try{
      writeFileSync(path,Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength),{flag:"wx",mode:0o600});
      this.entries.set(key,{key,frames:preparedFrames,last:this.clock(),readers:0,path,directory});
      this.startCleanup();
      return true;
    }catch(err){rmSync(directory,{recursive:true,force:true});throw err;}
  }

  private async prepare(request: Request, disk: boolean): Promise<Entry> {
    if (disk) {
      const space = await statfs(tmpdir());
      if (space.bavail * space.bsize < request.preparedFrames * 8 + 256 * MiB)
        throw Error("Insufficient temporary disk space for prepared audio.");
    }
    const pcm = await request.prepare();
    if (pcm.length !== request.preparedFrames*2) throw Error("Prepared role output length mismatch.");
    const identity = { key: request.key, frames: request.preparedFrames, last: this.clock(), readers: 0 };
    let entry: Entry;
    if (disk) {
      const directory = await mkdtemp(join(tmpdir(),"waveyard-prepared-"));
      const path = join(directory,"role.f32");
      try {
        await writeFile(path,Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength),{ flag:"wx", mode:0o600 });
        entry={...identity,path,directory};
      } catch (err) {
        rmSync(directory,{recursive:true,force:true});
        throw err;
      }
    } else entry={...identity,pcm};
    this.entries.set(request.key,entry);
    return entry;
  }
}

// One server-process cache for the verified render and saved asset range route.
export const preparedRoleRanges = new PreparedRoleRangeCache();
export function preparedRoleKey(assetId:string,checksum:string,ratio:number,pitch:number,mode:string|undefined,sourceFrames:number,preparedFrames:number,warpPoints?:readonly {inputFrame:number;outputFrame:number}[],quietPhraseRotation?:unknown):string{
  return assetId+":"+checksum+":"+ratio+":"+pitch+":"+(mode??"legacy")+":"+sourceFrames+":"+preparedFrames+(warpPoints?":"+JSON.stringify(warpPoints):"")+(quietPhraseRotation?":quiet-phrase:"+JSON.stringify(quietPhraseRotation):"");
}
