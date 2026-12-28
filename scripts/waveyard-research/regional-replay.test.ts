import test from "node:test";import assert from "node:assert/strict";
import {replayRegion} from "./regional-replay";
import {replaySharedUniformStretch,type SharedPlan} from "./shared-stretch";
for(const sr of [8000,44100,48000,192000])for(const ratio of [.8,1,1.06,1.25]){
 test("absolute crop equality "+sr+" "+ratio,()=>{
  const inputFrames=Math.round(sr*.2021),outputFrames=Math.round(inputFrames*ratio),hop=Math.min(8192,Math.max(64,Math.floor(sr*.04)&~1))/2;
  const lane={role:"bass" as const,bankId:"fixture",pcm:Float32Array.from({length:inputFrames*2},(_,i)=>Math.sin(i*1.23457)*.4)};
  const p:SharedPlan={sampleRate:sr,inputFrames,outputFrames,ratio,sourceBankId:"fixture",guideRole:"bass",choices:ratio===1?[]:Array.from({length:Math.ceil(outputFrames/hop)},(_,i)=>({outputFrame:i*hop,inputFrame:i===0?0:Math.round(i*hop/ratio)+Math.round(Math.sin(i)*sr*.008)}))};
  const full=replaySharedUniformStretch(lane,p)!;assert(full);
  for(const [a,b] of [[0,1],[0,Math.round(hop*.9)],[hop-1,hop+3],[hop+7,hop*3+9],[outputFrames-37,outputFrames],[0,outputFrames]])assert.deepEqual(replayRegion(lane,p,a,b),full.slice(a*2,b*2));
  assert.equal(replayRegion(lane,p,-1,1),null);assert.equal(replayRegion(lane,p,0,outputFrames+1),null);assert.equal(replayRegion({...lane,bankId:"different"},p,0,1),null);
 });
}
