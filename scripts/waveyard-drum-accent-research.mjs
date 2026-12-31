// Research-only: no production import, ranking or acceptance decision.
const SR=44100, NEAR=3087, BAND=["low","low-mid","mid","high"], ROLES=["bass","other"];
const SHA=/^[a-f0-9]{64}$/, hash=x=>typeof x==="string"&&SHA.test(x), id=x=>typeof x==="string"&&x.length>0&&x.length<=128;
const frame=x=>Number.isSafeInteger(x)&&x>=0, obj=x=>!!x&&typeof x==="object"&&!Array.isArray(x), uniq=a=>new Set(a).size===a.length;
const unavailable=reason=>({status:"unavailable",reason,advisoryOnly:true});
const known=x=>BAND.includes(x), cat=x=>known(x)||x==="ambiguous";
const compare=(a,b)=>a.frame-b.frame||a.id.localeCompare(b.id);
function bind(x){
 if(!obj(x)||x.version!=="drum-accent-research-v1"||!["ABAA","ABBA-other-only"].includes(x.roleScope)||
 !["archived-fixed-research","corroborated-straight"].includes(x.clockBasis)||!Number.isFinite(x.bpm)||x.bpm<40||x.bpm>240||
 !["planSha","bankSha","clockSha","nativeLockSha","transferSha","preparedSha","observationSha"].every(k=>hash(x[k]))||!(x.quietSha===null||hash(x.quietSha)))return null;
 const roleScope=x.roleScope, nativeRoles=["vocals","drums","bass","other"], donorRoles=roleScope==="ABAA"?["drums"]:["drums","bass"];
 const bank=(b,roles)=>{
  if(!obj(b)||!id(b.sourceId)||!hash(b.sourceSha)||!frame(b.frames)||b.frames<SR*45||b.frames>SR*360||b.sampleRate!==SR||b.channels!==2||!Array.isArray(b.stems)||b.stems.length!==roles.length)return null;
  const stems=b.stems.map(s=>obj(s)&&roles.includes(s.role)&&id(s.assetId)&&hash(s.sha)&&s.sha!==b.sourceSha&&id(s.jobId)&&id(s.model)&&id(s.version)&&s.frames===b.frames?{role:s.role,assetId:s.assetId,sha:s.sha,jobId:s.jobId,model:s.model,version:s.version,frames:s.frames}:null);
  if(stems.some(s=>!s)||!uniq(stems.map(s=>s.role))||!uniq(stems.map(s=>s.assetId))||!uniq(stems.map(s=>s.sha))||new Set(stems.map(s=>s.jobId)).size!==1)return null;
  return {sourceId:b.sourceId,sourceSha:b.sourceSha,frames:b.frames,sampleRate:SR,channels:2,stems:stems.sort((a,b)=>a.role.localeCompare(b.role))};
 };
 const n=bank(x.native,nativeRoles),d=bank(x.donor,donorRoles),p=x.firstPass,w=x.scope,o=x.donorObservation;
 if(!n||!d||n.sourceSha===d.sourceSha||n.sourceId===d.sourceId||n.stems.some(s=>d.stems.some(t=>s.assetId===t.assetId||s.sha===t.sha))||
 x.geometry!=="uniform-complete-first-pass"||!frame(x.planFrames)||x.planFrames>SR*720||!obj(p)||!frame(p.start)||!frame(p.frames)||
 p.sourceOffset!==0||p.sourceFrames!==d.frames||!Number.isFinite(p.ratio)||p.ratio<.75||p.ratio>1.33||p.pitch!==0||p.frames!==Math.round(d.frames*p.ratio)||p.start+p.frames>x.planFrames||
 !obj(w)||!frame(w.start)||!frame(w.end)||w.start>=w.end||w.start<p.start||w.end>Math.min(n.frames,x.planFrames,p.start+p.frames)||!obj(o)||!frame(o.start)||!frame(o.end)||o.start<p.start||o.end>p.start+p.frames||o.start>=o.end)return null;
 return {version:x.version,roleScope,clockBasis:x.clockBasis,bpm:x.bpm,planSha:x.planSha,bankSha:x.bankSha,clockSha:x.clockSha,nativeLockSha:x.nativeLockSha,transferSha:x.transferSha,preparedSha:x.preparedSha,observationSha:x.observationSha,quietSha:x.quietSha,native:n,donor:d,geometry:x.geometry,planFrames:x.planFrames,firstPass:{start:p.start,frames:p.frames,sourceOffset:0,sourceFrames:p.sourceFrames,ratio:p.ratio,pitch:0},scope:{start:w.start,end:w.end},donorObservation:{start:o.start,end:o.end}};
}
const witness=(ok,x)=>typeof ok==="boolean"&&(ok?id(x):x===null||id(x));
function validate(b,r){
 if(!obj(r)||typeof r.complete!=="boolean"||!Array.isArray(r.windows)||!Array.isArray(r.anchors)||!Array.isArray(r.donors)||!Array.isArray(r.quietSlots)||!r.windows.length||!r.anchors.length||r.windows.length>1024||r.anchors.length>4096||r.donors.length>20000||r.quietSlots.length>4096)return null;
 const w=r.windows,p=b.firstPass,s=b.scope,o=b.donorObservation,roles=b.roleScope==="ABAA"?ROLES:["other"];
 if(w.some(x=>!obj(x)||!id(x.id)||!frame(x.start)||!frame(x.end)||x.start<s.start||x.end>s.end||x.start>=x.end||x.heldOut!==true)||!uniq(w.map(x=>x.id)))return null;
 const ws=[...w].sort((a,b)=>a.start-b.start);if(ws.some((x,i)=>i>0&&x.start<ws[i-1].end))return null;
 const wm=new Map(w.map(x=>[x.id,x]));
 const a=r.anchors,d=r.donors,q=r.quietSlots;
 if(a.some(g=>!obj(g)||!id(g.id)||!id(g.nativeDrumEventId)||!witness(g.rawSupported,g.rawId)||!frame(g.frame)||!wm.has(g.windowId)||g.frame<wm.get(g.windowId).start||g.frame>=wm.get(g.windowId).end||!Array.isArray(g.roles)||!g.roles.length||g.roles.length>8||
 g.roles.some(x=>!obj(x)||!roles.includes(x.role)||!id(x.eventId)||!witness(x.rawSupported,x.rawId)||!known(x.band)||!cat(x.category)||!frame(x.frame)||Math.abs(x.frame-g.frame)>1323||!frame(x.roleFrame)||Math.abs(x.roleFrame-x.frame)>NEAR||x.frame<s.start||x.frame>=s.end||x.roleFrame<s.start||x.roleFrame>=s.end)||!uniq(g.roles.map(x=>x.role+"|"+x.band)))||!uniq(a.map(g=>g.id))||!uniq(a.map(g=>g.nativeDrumEventId))||!uniq(a.map(g=>g.frame))||!uniq(a.flatMap(g=>g.roles.map(x=>x.role+"|"+x.eventId)))||!uniq(a.flatMap(g=>g.roles.map(x=>x.role+"|"+x.band+"|"+x.roleFrame))))return null;
 if(d.some(g=>!obj(g)||!id(g.id)||!witness(g.rawSupported,g.rawId)||typeof g.transferVerified!=="boolean"||
 (g.transferVerified?(!id(g.sourceEventId)||!frame(g.sourceFrame)||g.sourceFrame>=b.donor.frames||Math.abs(g.frame-p.start-Math.round(g.sourceFrame*p.ratio))>NEAR):(g.sourceEventId!==null&&!id(g.sourceEventId)))||
 !frame(g.frame)||g.frame<o.start||g.frame>=o.end||!cat(g.category)||!Array.isArray(g.attacks)||!g.attacks.length||g.attacks.length>4||g.attacks.some(x=>!obj(x)||!known(x.band)||!frame(x.frame)||x.frame<o.start||x.frame>=o.end||Math.abs(x.frame-g.frame)>1323)||!uniq(g.attacks.map(x=>x.band)))||!uniq(d.map(g=>g.id))||!uniq(d.filter(g=>g.sourceEventId!==null).map(g=>g.sourceEventId))||!uniq(d.map(g=>g.frame))||!uniq(d.filter(g=>g.transferVerified).map(g=>g.sourceFrame))||!uniq(d.flatMap(g=>g.attacks.map(a=>a.band+"|"+a.frame))))return null;
 if((q.length&&b.quietSha===null)||q.some(x=>!obj(x)||!id(x.id)||!frame(x.start)||!frame(x.end)||x.start<s.start||x.end>s.end||x.start>=x.end||!frame(x.frame)||x.frame<x.start||x.frame>=x.end||typeof x.verified!=="boolean"||typeof x.bassQuiet!=="boolean"||typeof x.otherQuiet!=="boolean"||x.kind!=="alternate-subdivision")||!uniq(q.map(x=>x.id)))return null;
 return {windows:ws,anchors:[...a].sort(compare),donors:[...d].sort(compare),quiet:[...q].sort(compare)};
}
const temporal=d=>d.rawSupported&&d.transferVerified;
const near=(x,y,t)=>Math.abs(x-y)<=t;
function lower(a,t,read){let lo=0,hi=a.length;while(lo<hi){const m=(lo+hi)>>>1;if(read(a[m])<t)lo=m+1;else hi=m;}return lo;}
function range(a,lo,hi,read){const out=[];for(let i=lower(a,lo,read);i<a.length&&read(a[i])<=hi;i++)out.push(a[i]);return out;}
const sortNear=(a,t)=>[...a].sort((x,y)=>Math.abs(x.frame-t)-Math.abs(y.frame-t)||x.band.localeCompare(y.band));
const counts=()=>({within70:0,withinHalf:0,absent:0,ambiguous:0,unknown:0});
export function measureDrumAccentResearch(expected,receipt){
 const b=bind(expected),actual=bind(receipt?.binding);
 if(!b||!actual||JSON.stringify(b)!==JSON.stringify(actual))return unavailable("source, role, plan, clock or geometry binding invalid/stale");
 const v=validate(b,receipt);if(!v)return unavailable("incomplete, duplicate, or invalid event receipt");
 const half=Math.round(SR*30/b.bpm),end=Math.min(b.native.frames,b.firstPass.start+b.firstPass.frames);
 const allTimes=v.donors.filter(temporal).flatMap(d=>d.attacks.map(a=>a.frame)).sort((a,b)=>a-b);
 const nearest=t=>{const i=lower(allTimes,t,x=>x);return allTimes.length?Math.min(Math.abs(t-(allTimes[i]??Infinity)),Math.abs(t-(allTimes[i-1]??-Infinity))):null;};
 const choices=[],claims=new Map();
 for(const g of v.anchors){
  const a=g.roles.filter(x=>g.rawSupported&&x.rawSupported&&x.frame-half>=b.firstPass.start&&x.frame+half<end&&x.frame-half>=b.donorObservation.start&&x.frame+half<b.donorObservation.end);
  const nearby=a.length?range(v.donors,Math.min(...a.map(x=>x.frame))-half-1323,Math.max(...a.map(x=>x.frame))+half+1323,d=>d.frame):[];
  const edges=nearby.filter(temporal).flatMap(d=>{const hits=a.map(x=>sortNear(d.attacks.filter(y=>near(y.frame,x.frame,half)),x.frame)[0]??null);
   const dist=hits.flatMap((h,i)=>h?[Math.abs(h.frame-a[i].frame)]:[]);if(!dist.length)return [];
   return [{d,hits,key:[-dist.filter(t=>t<=NEAR).length,-dist.length,Math.min(...dist),dist.reduce((x,y)=>x+y,0)]}];});
  const cmp=(x,y)=>{for(let i=0;i<x.key.length;i++)if(x.key[i]!==y.key[i])return x.key[i]-y.key[i];return 0;};
  edges.sort((x,y)=>cmp(x,y)||x.d.id.localeCompare(y.d.id));
  const best=edges[0]??null,tie=!!best&&edges.length>1&&cmp(best,edges[1])===0;
  choices.push({g,a,nearby,edges,best,tie,cmp});if(best&&!tie){const l=claims.get(best.d.id)??[];l.push(g.id);claims.set(best.d.id,l);}
 }
 const rows=[],used=new Set(),disputed=new Set();
 for(const c of choices){
  const {g,a,nearby,edges,best,tie,cmp}=c,collision=best&&(claims.get(best.d.id)?.length??0)>1;
  if(tie)for(const e of edges.filter(e=>cmp(best,e)===0))disputed.add(e.d.id);
  if(collision)disputed.add(best.d.id);if(best&&!tie&&!collision)used.add(best.d.id);
  for(const x of g.roles){
   const i=a.indexOf(x),base={groupId:g.id,windowId:g.windowId,role:x.role,eventId:x.eventId,frame:x.frame};
   let timing="unknown",category="unknown",lagFrames=null,donorGroupId=null;
   if(i>=0){
    const uncertain=nearby.some(d=>!temporal(d)&&d.attacks.some(h=>near(h.frame,x.frame,half)));
    const hit=best?.hits[i]??null;
    if(tie||collision){timing="ambiguous";category="ambiguous";}
    else if(hit){
     lagFrames=hit.frame-x.frame;donorGroupId=best.d.id;timing=Math.abs(lagFrames)<=NEAR?"within70":"withinHalf";
     // Category is descriptive, never used in temporal assignment.
     if(known(x.category)&&known(best.d.category)){
      const sameBand=best.d.category===x.category?sortNear(best.d.attacks.filter(y=>y.band===x.band&&near(y.frame,x.frame,half)),x.frame)[0]:null;
      category=sameBand?(near(sameBand.frame,x.frame,NEAR)?"aligned":"displaced"):"contrasting";
     }
    }else if(edges.some(e=>e.hits[i])){timing="ambiguous";category="ambiguous";}
    else if(receipt.complete&&!uncertain&&x.frame-half>=b.donorObservation.start&&x.frame+half<b.donorObservation.end){timing="absent";category=known(x.category)?"absent":"unknown";}
   }
   // Independently report same-category displacement candidates, without
   // assigning or double-counting them as actual temporal matches.
   const same=known(x.category)&&i>=0?nearby.filter(d=>temporal(d)&&d.category===x.category).flatMap(d=>d.attacks.filter(y=>y.band===x.band&&near(y.frame,x.frame,half)).map(y=>({group:d.id,lag:y.frame-x.frame}))).sort((a,b)=>Math.abs(a.lag)-Math.abs(b.lag)||a.group.localeCompare(b.group)):[];
   rows.push({...base,timing,category,lagFrames,donorGroupId,nearestObservedLagFrames:i>=0?nearest(x.frame):null,
    sameCategoryCandidateLagFrames:same[0]?.lag??null});
  }
 }
 const byRole={},windows=v.windows.map(w=>({id:w.id,start:w.start,end:w.end,roles:{}})),wm=new Map(windows.map(w=>[w.id,w]));
 for(const role of b.roleScope==="ABAA"?ROLES:["other"]){
  const rr=rows.filter(x=>x.role===role),timing=counts(),category={aligned:0,displaced:0,contrasting:0,absent:0,ambiguous:0,unknown:0};
  for(const w of windows)w.roles[role]=counts();
  for(const x of rr){timing[x.timing]++;category[x.category]++;wm.get(x.windowId).roles[role][x.timing]++;}
  const observed=rr.flatMap(x=>x.nearestObservedLagFrames===null?[]:[x.nearestObservedLagFrames]).sort((a,b)=>a-b),q=p=>observed.length?observed[Math.floor((observed.length-1)*p)]:null;
  let run=0,runStart=null,lastWindow=null,maxRun=0,maxSpan=0;
  for(const x of rr.sort((a,b)=>a.frame-b.frame)){if(x.timing!=="absent"||x.windowId!==lastWindow){run=0;runStart=null;}lastWindow=x.windowId;if(x.timing==="absent"){if(runStart===null)runStart=x.frame;run++;maxRun=Math.max(maxRun,run);maxSpan=Math.max(maxSpan,x.frame-runStart);}}
  let hole=0,holeCount=0,maxHole=0,maxHoleCount=0,prior=null;
  for(const w of windows){const t=w.roles[role],unsupported=t.absent>0&&t.within70+t.withinHalf+t.unknown+t.ambiguous===0;if(!unsupported||prior!==w.start){hole=0;holeCount=0;}if(unsupported){hole+=w.end-w.start;holeCount++;maxHole=Math.max(hole,maxHole);maxHoleCount=Math.max(maxHoleCount,holeCount);}prior=w.end;}
  byRole[role]={timing,category,total:rr.length,nearestP50Frames:q(.5),nearestP90Frames:q(.9),nearestCount:observed.length,maxAbsentAnchorsWithinWindow:maxRun,maxObservedAbsentSpanFrames:maxSpan,maxContiguousUnsupportedWindowFrames:maxHole,maxContiguousUnsupportedWindows:maxHoleCount};
 }
 const complementary={status:"unverified",potential:[]};
 // ABBA retains only Other; cannot infer Bass quiet or full context.
 if(b.roleScope==="ABAA"&&b.clockBasis==="corroborated-straight"&&b.quietSha&&receipt.complete&&choices.some(c=>c.a.length)&&v.quiet.some(q=>q.verified&&q.bassQuiet&&q.otherQuiet)){
  complementary.status="upstream-receipt-bound-potential-only";const slots=new Map(),anchorFrames=rows.map(x=>x.frame).sort((a,b)=>a-b);
  for(const d of v.donors.filter(x=>temporal(x)&&!used.has(x.id)&&!disputed.has(x.id))){
   if(d.frame-half<b.donorObservation.start||d.frame+half>=b.donorObservation.end||range(anchorFrames,d.frame-NEAR,d.frame+NEAR,x=>x).length)continue;
   const q=range(v.quiet,d.frame-NEAR,d.frame+NEAR,x=>x.frame).filter(x=>x.verified&&x.bassQuiet&&x.otherQuiet&&d.frame>=x.start&&d.frame<x.end);
   if(q.length===1){const list=slots.get(q[0].id)??[];list.push(d.id);slots.set(q[0].id,list);}
  }for(const [slot,ds] of slots)if(ds.length===1)complementary.potential.push({slot,donorGroupId:ds[0]});
 }
 return {status:"research-only",advisoryOnly:true,roleScope:b.roleScope,clockBasis:b.clockBasis,toleranceFrames:NEAR,halfBeatFrames:half,uniqueAssignedDonorGroups:used.size,eligibleDonorGroups:v.donors.filter(temporal).length,byRole,windows,rows,complementary,
 limitations:["Category is acoustic, not instrument identity or quality.","Dense donors increase chance proximity; no score or acceptance inference.","Nearest distances are unassigned observations; gaps reflect only prelocked held-out coverage.","Complementary potential and observation completeness are upstream assertions, not recomputed waveform provenance.","Unique IDs and frame identities are conservative; physical grouping still requires the trusted receipt generator."]};
}
