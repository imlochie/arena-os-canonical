import {test} from "node:test";
import assert from "node:assert/strict";
import {parseSemanticTimingSidecar,BEAT_THIS_SMALL0,SEMANTIC_WRAPPER_SHA,LEGACY_LINUX_SEMANTIC_WRAPPER_SHA,type SemanticTimingSourceBinding} from "./semantic-timing-sidecar.ts";
const hash=(c:string)=>c.repeat(64);
const source:SemanticTimingSourceBinding={projectId:"p",sourceAssetId:"s",sourceAnalysisId:"a",sourceChecksumSha256:hash("a"),canonicalFrames:44101,canonicalSampleRate:44100,canonicalChannels:2,canonicalPcmSha256:hash("b"),monoSamples:22051,monoPcmSha256:hash("c"),runtimeManifestSha256:hash("d"),decoderVersion:"decoder-v1",wrapperSha256:SEMANTIC_WRAPPER_SHA,dependencies:{"beat-this":"1.1.0",torch:"2.11.0+cpu",torchaudio:"2.11.0+cpu",numpy:"locked",soxr:"locked",einops:"locked","rotary-embedding-torch":"locked"}};
const mk=()=>{
 const b=Array(51).fill(-1),d=Array(51).fill(-1);b[2]=2;b[30]=3;d[3]=4;d[49]=5;
 const peak=(frame:number,logit:number)=>({frame,source_sample:frame*441,logit});
 return {version:"research-beatthis-raw-logit-v1",source_identity:{kind:"authorized-local-exact",source_sha256:source.sourceChecksumSha256},pcm_sha256:source.monoPcmSha256,pcm_rate:22050,pcm_samples:source.monoSamples,hop:441,frame_time_uncertainty_samples_quantization_only:220,timestamp_convention:"frame index * 441 in decoded 22,050 Hz sample coordinates; model error not inferred",truth:null,model:"small0",upstream_checkpoint_sha256:BEAT_THIS_SMALL0.upstream,converted_numeric_sha256:BEAT_THIS_SMALL0.converted,converted_numeric_bytes:BEAT_THIS_SMALL0.bytes,deps:source.dependencies,beat_logits:b,downbeat_logits:d,raw_beat_peaks:[peak(2,2),peak(30,3)],raw_downbeat_peaks:[peak(3,4),peak(49,5)],bounded_unique_raw_links:[{raw_downbeat_frame:3,beat_frame:2,difference_samples:441}],official_decoder_seconds:{beats:[99],downbeats:[999]}};
};
test("candidate receipt preserves original raw 20ms coordinates, never snapped fake decoder times or authority",()=>{
 const v=parseSemanticTimingSidecar(mk(),source)!;assert.equal(v.status,"unverified-model-candidates");assert.equal(v.downbeatPeaks[0]?.source_sample,1323);assert.equal(v.boundedUniqueRawLinks[0]?.difference_samples,441);assert(!JSON.stringify(v).includes("official_decoder"));assert.equal(v.source.canonicalFrames,44101);
});
test("reject source, model, geometry, dependency, forged peak/link or nonfinite/non-f32 mismatch",()=>{
 const raw=mk();
 for(const bad of [{...raw,pcm_sha256:hash("f")},{...raw,converted_numeric_sha256:hash("f")},{...raw,pcm_samples:22050},{...raw,hop:220},{...raw,deps:{...raw.deps,torch:"bad"}},{...raw,raw_beat_peaks:[...raw.raw_beat_peaks,{frame:50,source_sample:22050,logit:5}]},{...raw,bounded_unique_raw_links:[{raw_downbeat_frame:3,beat_frame:2,difference_samples:0}]},{...raw,beat_logits:[NaN,...raw.beat_logits.slice(1)]},{...raw,beat_logits:[.123456789,...raw.beat_logits.slice(1)]},{...raw,source_identity:{kind:"generated-nonmusical",source_sha256:source.sourceChecksumSha256}}])assert.equal(parseSemanticTimingSidecar(bad,source),null);
 assert.equal(parseSemanticTimingSidecar(raw,{...source,canonicalFrames:44090}),null);
});
test("raw padded frame is not retained and boundary beyond decoded extent refused",()=>{
 const s={...source,monoSamples:22050,canonicalFrames:44100};
 const raw=mk();raw.pcm_samples=s.monoSamples;raw.beat_logits[50]=4;
 assert(parseSemanticTimingSidecar(raw,s));
 raw.raw_beat_peaks.push({frame:50,source_sample:22050,logit:4});assert.equal(parseSemanticTimingSidecar(raw,s),null);
});

test("legacy Linux source-bound receipts remain valid; unreviewed wrapper bytes fail closed",()=>{
 const legacy=parseSemanticTimingSidecar(mk(),{...source,wrapperSha256:LEGACY_LINUX_SEMANTIC_WRAPPER_SHA});
 assert(legacy);assert.equal(legacy.source.wrapperSha256,LEGACY_LINUX_SEMANTIC_WRAPPER_SHA);
 assert.equal(parseSemanticTimingSidecar(mk(),{...source,wrapperSha256:hash("f")}),null);
});
