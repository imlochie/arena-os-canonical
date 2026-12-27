/** Report-only: compare the singer's own relationship to each source
 * backing role against the same performance prepared over another backing.
 * Being close to drums alone is not sufficient for musical fit. */
export type VocalPocketObservation={
 lo:number;hi:number;attacks:number;role:"drums"|"bass"|"other"|"source";band:"all"|"middle"|"upper";sub:number;
 origVoice:number;origRhythm:number;fittedVoice:number;newRhythm:number;
 naturalMs:number;fittedMs:number;changedPocketMs:number;
};
type Role="drums"|"bass"|"other";
const roles:Role[]=["drums","bass","other"];
const wrap=(x:number,p:number)=>(x+p/2)%p<0?(x+p/2)%p+p-p/2:(x+p/2)%p-p/2;
const result=(role:Role,rows:readonly VocalPocketObservation[],period:number)=>{
 // 'all' overlaps the fixed bands. Do not count broadband as an additional
 // independent vote; require at least one narrower-band corroboration.
 const eligible=rows.filter(r=>r.role===role&&r.sub===1&&r.attacks>=4&&["all","middle","upper"].includes(r.band)&&
  [r.origVoice,r.origRhythm,r.fittedVoice,r.newRhythm].every(v=>Number.isFinite(v)&&v>=.10&&v<=1)&&
  Number.isFinite(r.changedPocketMs)&&Math.abs(r.changedPocketMs)<=period/2+1e-6);
 const unique=[...new Map(eligible.map(r=>[r.band,r])).values()];
 if(unique.length<2)return {role,status:"unverified" as const,bands:unique.map(r=>r.band)};
 const preserved=unique.every(r=>Math.abs(r.changedPocketMs)<=50);
 if(preserved)return {role,status:"preserved" as const,bands:unique.map(r=>r.band),maxErrorMs:Math.max(...unique.map(r=>Math.abs(r.changedPocketMs)))};
 const changed=unique.filter(r=>Math.abs(r.changedPocketMs)>=90);
 const pair=changed.some((a,i)=>changed.slice(i+1).some(b=>Math.abs(wrap(a.changedPocketMs-b.changedPocketMs,period))<=Math.min(85,period/6)));
 if(pair&&!unique.some(r=>Math.abs(r.changedPocketMs)<=50))return {role,status:"changed" as const,bands:changed.map(r=>r.band),minErrorMs:Math.min(...changed.map(r=>Math.abs(r.changedPocketMs)))};
 return {role,status:"ambiguous" as const,bands:unique.map(r=>r.band)};
};
export function describeVocalPocketContrast(observations:readonly VocalPocketObservation[],leadBpm:number){
 if(!Number.isFinite(leadBpm)||leadBpm<40||leadBpm>240)return [];
 const period=60000/leadBpm,windows=new Map<string,VocalPocketObservation[]>();
 for(const r of observations){if(!Number.isFinite(r.lo)||!Number.isFinite(r.hi)||r.lo<0||r.hi<=r.lo||r.hi-r.lo<4000||r.sub!==1)continue;const key=r.lo+":"+r.hi;const q=windows.get(key)??[];q.push(r);windows.set(key,q);}
 return [...windows.values()].sort((a,b)=>a[0]!.lo-b[0]!.lo).map(w=>{
  const findings=roles.map(r=>result(r,w,period)),drums=findings[0]!;
  return {sourceStartMs:w[0]!.lo,sourceEndMs:w[0]!.hi,findings,
   status:drums.status==="preserved"&&findings.slice(1).some(r=>r.status==="changed")?"competing-backing-pocket" as const:
    findings.every(r=>r.status==="preserved")?"corroborated" as const:findings.every(r=>r.status==="unverified")?"unverified" as const:"incomplete" as const};
 });
}
