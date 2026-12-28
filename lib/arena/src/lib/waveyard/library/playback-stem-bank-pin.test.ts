import test from "node:test";
import assert from "node:assert/strict";
import { selectPlaybackStemBank,selectPinnedPlaybackStemBank } from "./playback-stem-bank";

const complete=(job:string,createdAt:Date,deep=false,correction=false)=>[
  "vocals","drums","bass","other",...(deep?["guitar","piano"]:[]),...(correction?["mix-correction"]:[])
].map(stemType=>({id:job+"-"+stemType,separationJobId:job,stemType,engine:stemType==="mix-correction"?"waveyard-source-residual":"demucs",
  model:deep?"deep_6s":"standard",createdAt}));
const visible=(rows:ReturnType<typeof complete>)=>rows.filter(s=>s.stemType!=="mix-correction").map(s=>s.id);
test("a retained historical bank is selected by complete exact IDs, never ranked as the current library bank",()=>{
  for(const deep of [false,true]){
    const old=complete("old",new Date(1000),deep,true),latest=complete("latest",new Date(2000),deep,true);
    const rows=[...old,...latest];
    assert.deepEqual(selectPlaybackStemBank(rows),latest);
    const pin={stemAssetIds:visible(old),mixCorrectionAssetId:"old-mix-correction"};
    const selected=selectPinnedPlaybackStemBank(rows,pin);
    assert.equal(selected?.historical,true);assert.deepEqual(selected?.bank,old);
    // A caller cannot assemble one bed from different separation jobs.
    assert.equal(selectPinnedPlaybackStemBank(rows,{...pin,stemAssetIds:[...visible(old).slice(0,-1),visible(latest).at(-1)!]}),null);
    assert.equal(selectPinnedPlaybackStemBank(rows,{...pin,mixCorrectionAssetId:"latest-mix-correction"}),null);
    assert.equal(selectPinnedPlaybackStemBank(rows.filter(s=>s.id!=="old-drums"),pin),null);
    assert.equal(selectPinnedPlaybackStemBank(rows,{...pin,stemAssetIds:visible(old).slice(0,-1)}),null);
    assert.equal(selectPinnedPlaybackStemBank(rows,{...pin,stemAssetIds:[...visible(old),"old-drums"]}),null);
  }
});
test("a hidden correction is included only when its exact identity was accepted",()=>{
  const old=complete("old",new Date(1000),false,false),latest=complete("latest",new Date(2000),false,true);
  const lateCorrection={...latest.at(-1)!,id:"old-mix-correction",separationJobId:"old"};
  const rows=[...old,...latest,lateCorrection];
  assert.deepEqual(selectPinnedPlaybackStemBank(rows,{stemAssetIds:visible(old),mixCorrectionAssetId:null})?.bank,old);
  assert.equal(selectPinnedPlaybackStemBank(rows,{stemAssetIds:visible(old)}),null,"legacy receipt cannot guess a historical residual");
  assert.deepEqual(selectPinnedPlaybackStemBank([...old,...latest],{stemAssetIds:visible(old)})?.bank,old);
  assert.deepEqual(selectPinnedPlaybackStemBank(rows,{stemAssetIds:visible(latest)})?.bank,latest,"unchanged legacy bank retains playback behavior");
  assert.equal(selectPinnedPlaybackStemBank(rows,{stemAssetIds:visible(old),mixCorrectionAssetId:"missing"}),null);
});
