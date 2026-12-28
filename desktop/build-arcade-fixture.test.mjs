import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,rm,writeFile,access} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {extractPinnedSdlRuntime} from "./build-arcade-fixture.mjs";

test("SDL runtime extraction refuses altered archive before writing any destination",async()=>{
 const root=await mkdtemp(path.join(tmpdir(),"arena-sdl-pin-test-"));
 try{
  const zip=path.join(root,"SDL2.zip"),destination=path.join(root,"extracted");
  await writeFile(zip,Buffer.alloc(608965,1));
  await assert.rejects(extractPinnedSdlRuntime(zip,destination),/digest mismatch/);
  await assert.rejects(access(destination));
 }finally{await rm(root,{recursive:true,force:true})}
});
