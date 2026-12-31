import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { sessionPeakStereoPanner, sessionPeakStaticClipFilter } from "./session-peak-static-render";

test("actual FFmpeg static stereo center, half-pan and hard-pan agree with independent WebAudio law", () => {
  const frames = 1599;
  for (const pan of [-1,-.5,0,.5,1]) {
    const trimStart = 3, timelineStart = 7, clipFrames = frames-10;
    const stereo = [0.72, -0.51];
    const filters = sessionPeakStaticClipFilter({inputIndex:0,startFrame:timelineStart,sourceOffsetFrame:trimStart,clipFrames,timelineFrames:frames,gain:.8,trackVolume:.7,pan,label:"mix"});
    const out = spawnSync(process.env.ARENA_FFMPEG_PATH || "ffmpeg", ["-hide_banner","-loglevel","error","-f","lavfi","-i",`aevalsrc=${stereo[0]}|${stereo[1]}:s=44100:d=0.1`,"-filter_complex",filters,"-map","[mix]","-f","f32le","-c:a","pcm_f32le","pipe:1"], {maxBuffer:1024*1024});
    assert.equal(out.status,0,out.stderr?.toString() || String(out.error));
    assert.equal(out.stdout.length,frames*8);
    const [left,right] = stereo.map(x=>x*.8*.7);
    const angle = (pan < 0 ? pan+1 : pan)*Math.PI/2;
    const expected = pan===0 ? [left,right] : pan < 0 ? [left+Math.cos(angle)*right,Math.sin(angle)*right] : [Math.cos(angle)*left,right+Math.sin(angle)*left];
    for(let i=0;i<frames;i++) for(let c=0;c<2;c++) assert.ok(Math.abs(out.stdout.readFloatLE(i*8+c*4)-(i>=timelineStart && i<timelineStart+clipFrames ? expected[c]!:0))<1e-6, `pan ${pan} frame ${i} channel ${c}`);
  }
});

test("hard pan permits float overload before output limiting, not an integer clipping stage",()=>{
 const filters=sessionPeakStaticClipFilter({inputIndex:0,startFrame:0,sourceOffsetFrame:0,clipFrames:441,timelineFrames:441,gain:2,trackVolume:2,pan:-1,label:"mix"});
 const result=spawnSync(process.env.ARENA_FFMPEG_PATH||"ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i","aevalsrc=0.8|0.7:s=44100:d=0.1","-filter_complex",filters,"-map","[mix]","-f","f32le","-c:a","pcm_f32le","pipe:1"],{maxBuffer:1024*1024});
 assert.equal(result.status,0,result.stderr?.toString());
 assert.ok(Math.abs(result.stdout.readFloatLE(0)-6)<1e-6);
 assert.equal(result.stdout.readFloatLE(4),0);
});

test("invalid static geometry and pan fail rather than silently clamp or rewrite",()=>{
 const base={inputIndex:0,startFrame:0,sourceOffsetFrame:0,clipFrames:50,timelineFrames:100,gain:1,trackVolume:1,pan:0,label:"mix"};
 for(const bad of [{pan:1.1},{clipFrames:0},{startFrame:100},{sourceOffsetFrame:-1},{gain:Infinity},{trackVolume:-1},{label:"unsafe;"}]) assert.throws(()=>sessionPeakStaticClipFilter({...base,...bad}));
 assert.throws(()=>sessionPeakStereoPanner(NaN));
});

test("canonical PCM16 role header validates exact odd frame geometry", async()=>{
 const {canonicalSessionPeakWavFrames}=await import("./session-peak-static-render");
 const header=Buffer.alloc(44), frames=44213, size=44+frames*4;
 header.write("RIFF",0);header.writeUInt32LE(size-8,4);header.write("WAVEfmt ",8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22);header.writeUInt32LE(44100,24);header.writeUInt32LE(176400,28);header.writeUInt16LE(4,32);header.writeUInt16LE(16,34);header.write("data",36);header.writeUInt32LE(size-44,40);
 assert.equal(canonicalSessionPeakWavFrames(header,size),frames);
 assert.equal(canonicalSessionPeakWavFrames(header,size-4),null);
 assert.equal(canonicalSessionPeakWavFrames(header.subarray(0,43),size),null);
 for(const [offset,value] of [[20,3],[22,1],[24,48000],[34,32]]){const bad=Buffer.from(header);bad.writeUInt16LE(value,offset);assert.equal(canonicalSessionPeakWavFrames(bad,size),null);}
});

test("generated four-role marked pipeline retains odd frames and applies one shared peak stage before one HP TPDF encode", async()=>{
 const {mkdtemp,readFile,rm}=await import("node:fs/promises");
 const {tmpdir}=await import("node:os"); const {join}=await import("node:path");
 const {mixSumFilters}=await import("./render-helpers");
 const {renderOfflineStereoPeak}=await import("./offline-stereo-peak-render");
 const {OutputPeakLimiter}=await import("../output-peak-limiter");
 const {parsePcm16WavHeader}=await import("../arrangement-preview-segments");
 const folder=await mkdtemp(join(tmpdir(),"waveyard-static-peak-"));
 try {
  const n=5001, paths={raw:join(folder,"raw.f32"),limited:join(folder,"limited.f32"),wav:join(folder,"export.wav")};
  const args=["-hide_banner","-loglevel","error"];
  const filters:string[]=[];
  for(let i=0;i<4;i++){
   args.push("-f","lavfi","-i",`aevalsrc=${.5+i*.1}|${-(.4+i*.1)}:s=44100:d=0.2`);
   filters.push(sessionPeakStaticClipFilter({inputIndex:i,startFrame:0,sourceOffsetFrame:0,clipFrames:n,timelineFrames:n,gain:1,trackVolume:1,pan:0,label:`c${i}`}));
  }
  filters.push(...mixSumFilters(["[c0]","[c1]","[c2]","[c3]"],"premaster"),`[premaster]volume=1,apad=whole_len=${n},atrim=end_sample=${n},aformat=sample_fmts=flt:channel_layouts=stereo[mix]`);
  const ffmpeg=process.env.ARENA_FFMPEG_PATH||"ffmpeg";
  function run(args:string[]){const result=spawnSync(ffmpeg,args,{maxBuffer:1024*1024});assert.equal(result.status,0,result.stderr?.toString()||String(result.error));}
  run([...args,"-filter_complex",filters.join(";"),"-map","[mix]","-c:a","pcm_f32le","-ar","44100","-ac","2","-f","f32le",paths.raw]);
  const premaster=await readFile(paths.raw);assert.equal(premaster.length,n*8);assert.ok(Math.abs(premaster.readFloatLE(0)-2.6)<1e-6);assert.ok(Math.abs(premaster.readFloatLE(4)+2.2)<1e-6);
  await renderOfflineStereoPeak({inputPath:paths.raw,outputPath:paths.limited,frames:n,sampleRate:44100,ceiling:.98,chunkFrames:129});
  const limited=await readFile(paths.limited);assert.equal(limited.length,n*8);
  const limiter=new OutputPeakLimiter(44100),delay=limiter.delayFrames;
  const L=new Float32Array(n+delay),R=new Float32Array(n+delay),oL=new Float32Array(n+delay),oR=new Float32Array(n+delay);
  for(let i=0;i<n;i++){L[i]=premaster.readFloatLE(i*8);R[i]=premaster.readFloatLE(i*8+4);}
  limiter.process([L,R],[oL,oR]);
  for(let i=0;i<n;i++){assert.equal(limited.readFloatLE(i*8),oL[i+delay]);assert.equal(limited.readFloatLE(i*8+4),oR[i+delay]);}
  run(["-hide_banner","-loglevel","error","-f","f32le","-ar","44100","-ac","2","-i",paths.limited,"-af","aresample=out_sample_fmt=s16:dither_method=triangular_hp","-c:a","pcm_s16le","-ar","44100","-ac","2",paths.wav]);
  const wav=await readFile(paths.wav), view=Uint8Array.from(wav);
  const h=parsePcm16WavHeader(view.buffer,wav.length);assert.ok(h);assert.equal(h.dataBytes,n*4);
  for(let i=0;i<n*2;i++){
   const sample=wav.readInt16LE(h.dataOffsetBytes+i*2)/32768;
   assert.ok(Math.abs(sample-limited.readFloatLE(i*4))<=2.1/32768,`dither sample ${i}`);assert.ok(Math.abs(sample)<.98);
  }
  assert.ok(Math.abs(wav.readInt16LE(h.dataOffsetBytes+(n-1)*4))>1000,"tail must remain present");
 } finally {await rm(folder,{recursive:true,force:true});}
});
