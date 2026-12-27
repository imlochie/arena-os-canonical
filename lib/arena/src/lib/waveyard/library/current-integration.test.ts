import assert from "node:assert/strict";
import test from "node:test";
import { absoluteDonorPitch, queuedNativeDeckKeyAvailable, resolveQueuedNativeDeckKeyMatch, queuedDeckShiftToPersist } from "./absolute-donor-pitch";
import { resolveSessionKeyMatch, shiftMusicalKey } from "./session-key-matching";
import { SUPPORTED_MUSICAL_KEYS } from "../types/musical-key";
import { resolveCompleteBedAuthority, completeBedRoles, planCompleteInstrumentsGroup, canUseRawDonorBedKey, type BedSelection, type BedStem } from "./complete-bed-authority";
import { connectOriginalPitchRoute, attachOriginalPitchProcessor, detachOriginalPitchProcessor } from "./source-pitch-route";
import { canonicalStemPcmGeometry, readExactStemGeometry, coherentFullBankDuration, type GeometryRow, type StemPcmGeometry } from "./pcm-stem-geometry";
import { endAnchoredFadeCapacityMs, endAnchoredFadeOutMs } from "./end-anchored-fade";
const defaults={mode:"match" as const,audibleReferenceKey:"D major",donorKey:"D major",confidentKeyEvidence:true,nativeBedRole:false,stemType:"vocals",savedPassageShift:null,useSavedPassageShift:false};
test("already-audible D receives native D",()=>assert.deepEqual(absoluteDonorPitch(defaults),{semitones:0,basis:"key-match"}));
test("all automatic and manual deck shifts use one absolute target; no octave wrapping",()=>{
  let n=0;
  for(const mode of ["match","camelot"] as const)
    for(const raw of SUPPORTED_MUSICAL_KEYS) for(const donor of SUPPORTED_MUSICAL_KEYS) for(let deck=-11;deck<=11;deck++){
      const audible=shiftMusicalKey(raw,deck);
      const wanted=resolveSessionKeyMatch(mode,audible,donor).semitones;
      const actual=absoluteDonorPitch({...defaults,mode,audibleReferenceKey:audible,donorKey:donor});
      assert.equal(actual.semitones,wanted);n++;
    }
  assert.equal(n,26496);
});
test("independent native bed, percussion, uncertainty, off and preserve do not transpose the donor",()=>{
  for(const params of [
    {mode:"off" as const},{mode:"preserve" as const},{confidentKeyEvidence:false},
    {nativeBedRole:true},{stemType:"drums"},{stemType:"percussion"}]){
    assert.equal(absoluteDonorPitch({...defaults,donorKey:"C major",...params}).semitones,0);
  }
});
test("explicit saved fit remains source-relative, unless caller opts to retain native pitch",()=>{
  const fit={...defaults,donorKey:"G major",savedPassageShift:3,useSavedPassageShift:true};
  assert.deepEqual(absoluteDonorPitch(fit),{semitones:3,basis:"saved-fit"});
  assert.deepEqual(absoluteDonorPitch({...fit,mode:"preserve",useSavedPassageShift:false}),{semitones:0,basis:"native-key-mode"});
  assert.deepEqual(absoluteDonorPitch({...fit,stemType:"drums"}),{semitones:0,basis:"native-percussion"});
  assert.deepEqual(absoluteDonorPitch({...fit,savedPassageShift:12}),{semitones:0,basis:"invalid-fit"});
});

const stem=(track:string,role:string):BedStem=>({id:track+'/'+role,stemType:role,engine:'mdx'});
const bank=(id:string,six=false)=>['vocals','drums','bass','other',...(six?['guitar','piano']:[])].map(r=>stem(id,r));
const swaps=(id:string,roles:readonly string[],b:BedStem[]):BedSelection[]=>roles.map(stemType=>({stemType,donorTrackId:id,donorAssetId:id+'/'+stemType,donorBank:b}));
const core=['drums','bass','other'],six=[...core,'guitar','piano'];
test('native Standard and Deep-six remain truthful complete beds; vocal swap changes neither',()=>{for(const deep of [false,true]){const d=resolveCompleteBedAuthority('A',bank('A',deep),swaps('B',['vocals'],bank('B')));assert.equal(d.nativeComplete,true);assert.equal(d.hasInstrumentalSwap,false);assert.equal(d.donorTrackId,null);}});
test('all four Standard/Deep combinations and every role selection subset',()=>{let checks=0;for(const host of [false,true])for(const donor of [false,true]){const roles=host?six:core;for(let bits=0;bits<(1<<roles.length);bits++){const selected=roles.filter((_,i)=>bits&(1<<i));const d=resolveCompleteBedAuthority('A',bank('A',host),swaps('B',selected,bank('B',donor)));assert.equal(d.donorTrackId,selected.length===roles.length&&host===donor?'B':null);assert.equal(d.hasInstrumentalSwap,selected.length>0);checks++;}}assert.equal(checks,80);});
test('Deep guitar-only or piano-only swaps invalidate whole native key authority',()=>{for(const role of ['guitar','piano']){const d=resolveCompleteBedAuthority('A',bank('A',true),swaps('B',[role],bank('B',true)));assert.equal(d.hasInstrumentalSwap,true);assert.equal(d.nativeComplete,false);assert.equal(d.donorTrackId,null);}});
test('missing, stale, duplicate or per-role alternate asset identity refuses authority',()=>{const b=bank('B');for(const bad of [ [{...swaps('B',core,b)[0]!,donorAssetId:null},...swaps('B',core,b).slice(1)], [{...swaps('B',core,b)[0]!,donorAssetId:'B/stale'},...swaps('B',core,b).slice(1)], swaps('B',core,[...b,{...b[2]!,id:'B/old-bass'}]), [...swaps('B',core,b),...swaps('B',['bass'],b)], [{...swaps('B',core,b)[0]!,donorBank:bank('B2').map(x=>x.stemType==='drums'?stem('B','drums'):x)},...swaps('B',core,b).slice(1)] ]) assert.equal(resolveCompleteBedAuthority('A',bank('A'),bad).donorTrackId,null);});
test('reject mixed source, incomplete native bank, passthrough, extra partial Deep lane',()=>{assert.equal(resolveCompleteBedAuthority('A',bank('A'),[...swaps('B',['drums','other'],bank('B')),...swaps('C',['bass'],bank('C'))]).donorTrackId,null);assert.equal(completeBedRoles(bank('A').filter(s=>s.stemType!=='bass')),null);assert.equal(completeBedRoles([...bank('A'),stem('A','piano')]),null);assert.equal(completeBedRoles(bank('A').map(s=>({...s,engine:'passthrough-unseparated'}))),null);});
test('hidden source residual and layered children do not pretend to be primary roles',()=>{assert.deepEqual(completeBedRoles([...bank('A'),stem('A','mix-correction'),stem('A','other/vocals')]),core);});
test('whole Instruments groups keep all Deep melodic lanes and untouched rhythm/vocal',()=>{
 for(const host of [false,true])for(const donor of [false,true]){
   const a=planCompleteInstrumentsGroup('A',bank('A',host),'B',bank('B',donor));
   assert.equal(a.status,'ready');if(a.status!=='ready')continue;
   assert.deepEqual(a.removeNative.map(s=>s.stemType),host?['other','guitar','piano']:['other']);
   assert.deepEqual(a.addDonor.map(s=>s.stemType),donor?['other','guitar','piano']:['other']);
   assert.deepEqual(a.preserveNative.map(s=>s.stemType),['vocals','drums','bass']);
   assert.equal(a.requiresLaneTopologyChange,host!==donor);
 }
});
test('no imprecise group swap when a Deep lane is missing or assets overlap',()=>{
 assert.equal(planCompleteInstrumentsGroup('A',bank('A',true),'B',bank('B',true).filter(s=>s.stemType!=='piano')).status,'unavailable');
 assert.equal(planCompleteInstrumentsGroup('A',bank('A'),'B',bank('B').map(s=>s.stemType==='other'?stem('A','other'):s)).status,'unavailable');
 assert.equal(planCompleteInstrumentsGroup('A',bank('A'),'A',bank('A')).status,'unavailable');
});

const selection=(stemType:string,id=stemType,sessionTrackId='B')=>({id,sessionTrackId,stemType});
const empty=new Set<string>();
test('native incoming key still matches the existing production resolver',()=>{
 for(const mode of ['match','camelot','off','preserve'] as const){
  const ready=queuedNativeDeckKeyAvailable('B',[],empty);
  assert.equal(ready,true);
  assert.deepEqual(resolveQueuedNativeDeckKeyMatch(mode,'D major','C major',ready),resolveSessionKeyMatch(mode,'D major','C major'));
 }
});
test('queued backing changes block raw global deck correction across role and mode',()=>{
 for(const role of ['drums','bass','other','guitar','piano','bass/layer','unknown','mix-correction'])
 for(const mode of ['match','camelot'] as const){
  const ready=queuedNativeDeckKeyAvailable('B',[selection(role)],empty);
  assert.equal(ready,false);
  const old=resolveSessionKeyMatch(mode,'D major','C major');
  assert.notEqual(old.semitones,null);
  const result=resolveQueuedNativeDeckKeyMatch(mode,'D major','C major',ready);
  assert.equal(result.semitones,null);assert.equal(result.sourceKey,null);assert.equal(result.targetKey,null);
 }
});
test('vocal-only, unrelated and cancelled backing selections leave native deck eligible',()=>{
 assert.equal(queuedNativeDeckKeyAvailable('B',[selection('vocals'),selection('bass','old'),selection('other','other-A','A')],new Set(['old'])),true);
 assert.equal(queuedNativeDeckKeyAvailable('B',[selection('bass','old'),selection('bass','new')],new Set(['old'])),false);
 assert.equal(queuedNativeDeckKeyAvailable(null,[],empty),false);
});
test('off and preserve can still turn global correction off without claiming raw key',()=>{
 for(const mode of ['off','preserve'] as const){
  const result=resolveQueuedNativeDeckKeyMatch(mode,'D major','C major',false);
  assert.equal(result.semitones,0);assert.equal(result.sourceKey,null);assert.equal(result.targetKey,null);
 }
});
test('persist only actual queued shift; obsolete prior automatic shift cleared when backing changes',()=>{
 for(const old of [-3,2]){
  assert.equal(queuedDeckShiftToPersist(null,false,old),0);
  assert.equal(queuedDeckShiftToPersist(null,true,old),null);
 }
 assert.equal(queuedDeckShiftToPersist(null,false,null),null);
 assert.equal(queuedDeckShiftToPersist(null,false,0),null);
 assert.equal(queuedDeckShiftToPersist(-2,true,2),-2);
});

class N {
 edges=new Set<N>();
 readonly label:string; constructor(label:string){this.label=label}
 connect(n:N){this.edges.add(n);return n}
 disconnect(n:N){assert.ok(this.edges.delete(n))}
 paths(target:N,seen=new Set<N>()):string[][]{
  if(this===target)return [[this.label]];
  if(seen.has(this))throw Error("cycle");
  return [...this.edges].flatMap(x=>x.paths(target,new Set([...seen,this])).map(p=>[this.label,...p]));
 }
}
test("original pitch is before original crossfade gain; donor stays outside and shares fader/inserts",()=>{
 const source=new N("lead"),dry=new N("dry"),wet=new N("wet"),originalInput=new N("leadFade"),mixGain=new N("fader"),
 donorInput=new N("donorFade"),donor=new N("donor"),pitch=new N("pitch"),pan=new N("panner"),insert=new N("insert"),out=new N("out");
 const r={source,dry,wet,originalInput,mixGain} as unknown as Parameters<typeof connectOriginalPitchRoute>[0];
 connectOriginalPitchRoute(r);attachOriginalPitchProcessor(r,pitch as unknown as AudioNode);
 donor.connect(donorInput);donorInput.connect(mixGain);mixGain.connect(pan);pan.connect(insert);insert.connect(out);
 assert.deepEqual(source.paths(out),[["lead","dry","leadFade","fader","panner","insert","out"],["lead","pitch","wet","leadFade","fader","panner","insert","out"]]);
 assert.deepEqual(donor.paths(out),[["donor","donorFade","fader","panner","insert","out"]]);
 detachOriginalPitchProcessor(r,pitch as unknown as AudioNode);
 assert.deepEqual(source.paths(out),[["lead","dry","leadFade","fader","panner","insert","out"]]);
 assert.equal(donor.paths(out).length,1);
});

function header(frames:number){const b=Buffer.alloc(44); b.write('RIFF',0);b.writeUInt32LE(36+frames*4,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(176400,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*4,40);return b;}
const row=(role:string,frames:number,job='job'):GeometryRow & {fileSizeBytes:number}=>({id:role,stemType:role,engine:'mdx',separationJobId:job,durationSeconds:Math.round(frames/44100),codec:'pcm_s16le',format:'wav',sampleRate:44100,channels:2,fileSizeBytes:44+4*frames,storageKey:role});
const geom=(frames:number):StemPcmGeometry=>({frames,sampleRate:44100,channels:2});
test('fractional source tail is not rounded out of existence',async()=>{for(const n of [550917,550999,551017,441,44100,44101]){const r=row('vocals',n); assert.deepEqual(await readExactStemGeometry(r,async()=>({header:header(n),size:r.fileSizeBytes})),geom(n));}});
test('header and actual object length must agree; no guess from byte count',async()=>{const n=44101,r=row('other',n);assert.equal(canonicalStemPcmGeometry(header(n),r.fileSizeBytes+4),null);assert.equal(await readExactStemGeometry({...r,fileSizeBytes:r.fileSizeBytes+4},async()=>({header:header(n),size:r.fileSizeBytes})),null);assert.equal(await readExactStemGeometry({...r,durationSeconds:3},async()=>({header:header(n),size:r.fileSizeBytes})),null);assert.equal(await readExactStemGeometry(r,async()=>{throw new Error('missing')}),null);});
test('reject noncanonical WAV, unknown codecs, truncated/extra chunks and invalid PCM',async()=>{const n=44101,r=row('vocals',n);for(const [offset,value] of [[12,0],[20,3],[22,1],[24,48000],[32,2],[34,24],[36,0],[40,1]]){const b=header(n); b.writeUInt16LE(value,offset);assert.equal(canonicalStemPcmGeometry(b,r.fileSizeBytes),null);}assert.equal(canonicalStemPcmGeometry(header(n).subarray(0,40),r.fileSizeBytes),null);assert.equal(await readExactStemGeometry({...r,format:'m4a'},async()=>{throw new Error('must not read');}),null);});
test('all primary and hidden correction lanes use one exact clock',()=>{const n=550917, rows=['vocals','drums','bass','other','mix-correction'].map(x=>row(x,n));const g=new Map(rows.map(r=>[r.id,geom(n)]));assert.equal(coherentFullBankDuration(rows,g),n/44100);const bad=new Map(g);bad.set('other',geom(n+1));assert.equal(coherentFullBankDuration(rows,bad),null);assert.equal(coherentFullBankDuration(rows.map((r,i)=>i===0?{...r,separationJobId:'other'}:r),g),null);assert.equal(coherentFullBankDuration(rows.slice(1),g),null);g.delete('mix-correction');assert.equal(coherentFullBankDuration(rows,g),null);});
test('Deep six-lane and alternative bank geometry stay independent',()=>{const n=550999, rows=['vocals','drums','bass','other','guitar','piano'].map(x=>row(x,n,'deep'));const g=new Map(rows.map(r=>[r.id,geom(n)]));assert.equal(coherentFullBankDuration(rows,g),n/44100);assert.equal(coherentFullBankDuration([...rows,row('other',n,'standard')],g),null);});
test("raw donor key needs complete zero-cue unfitted backing, with actual session DTO mapping", () => {
 const b=bank("B",true), authority=resolveCompleteBedAuthority("A",bank("A",true),swaps("B",six,b));
 const rows=six.map(stemType=>({stemType,toTrackId:"B",atSeconds:0,passageShift:null as number|null}));
 const mapped=(r:typeof rows)=>r.map(swap=>({stemType:swap.stemType,donorTrackId:swap.toTrackId,atSeconds:swap.atSeconds,passageShift:swap.passageShift}));
 assert.equal(canUseRawDonorBedKey(authority,mapped(rows)),true);
 for(const role of six){const delayed=rows.map(r=>r.stemType===role?{...r,atSeconds:1}:r);assert.equal(canUseRawDonorBedKey(authority,mapped(delayed)),false);}
 assert.equal(canUseRawDonorBedKey(authority,mapped(rows.map(r=>r.stemType==="bass"?{...r,passageShift:0}:r))),false);
 assert.equal(canUseRawDonorBedKey(authority,mapped(rows.map(r=>r.stemType==="drums"?{...r,passageShift:0}:r))),true);
 assert.equal(canUseRawDonorBedKey(authority,mapped(rows.map(r=>r.stemType==="other"?{...r,toTrackId:"C"}:r))),false);
});
test("staggered prefix remains at unity; incoming fade uses last clip in shared clock",()=>{
 const clip={timelineStartMs:0,durationMs:100,fadeInMs:0}; const replacement={timelineStartMs:100,durationMs:11900,fadeInMs:0};
 assert.equal(endAnchoredFadeCapacityMs([clip,replacement],12000,2000),2000);
 assert.equal(endAnchoredFadeOutMs(clip,12000,2000),0);assert.equal(endAnchoredFadeOutMs(replacement,12000,2000),2000);
 const late={timelineStartMs:0,durationMs:11000,fadeInMs:0};assert.equal(endAnchoredFadeCapacityMs([late,{timelineStartMs:11000,durationMs:1000,fadeInMs:0}],12000,2000),1000);
});

test("missing donor engine evidence never earns complete bed authority",()=>{const missing=bank("B").map(s=>s.stemType==="bass"?{...s,engine:undefined}:s);assert.equal(completeBedRoles(missing),null);assert.equal(resolveCompleteBedAuthority("A",bank("A"),swaps("B",core,missing)).donorTrackId,null);});
