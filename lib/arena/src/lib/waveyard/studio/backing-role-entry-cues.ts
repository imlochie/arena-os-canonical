export type AlignedRoleEnergy={startMs:number;endMs:number;drumsDb:number;bassDb:number;otherDb:number};
export type BackingRoleEntryCue={atMs:number;bassRiseDb:number;otherRiseDb:number;drumsAlreadyActive:boolean;kind:"backing-expansion-candidate"};
const avgDb=(a:readonly number[])=>10*Math.log10(Math.max(1e-20,a.reduce((s,v)=>s+10**(v/10),0)/a.length));
/** Independent backing-layer activity cue. Require a persistent simultaneous
 * bass + melodic expansion across aligned measured windows. This identifies a
 * potential musical opening, never the correct lyric placement or a downbeat. */
export function findBackingRoleEntryCues(rows:readonly AlignedRoleEnergy[]):BackingRoleEntryCue[]{
 const result:BackingRoleEntryCue[]=[];
 for(let i=2;i+1<rows.length;i++){
  const l=rows.slice(i-2,i),r=rows.slice(i,i+2),all=[...l,...r];
  if(all.some((v,j)=>![v.startMs,v.endMs,v.drumsDb,v.bassDb,v.otherDb].every(Number.isFinite)||v.endMs-v.startMs<900||j>0&&Math.abs(v.startMs-all[j-1]!.endMs)>1))continue;
  const rise=(role:"bassDb"|"otherDb")=>{const before=l.map(x=>x[role]),after=r.map(x=>x[role]);return {delta:avgDb(after)-avgDb(before),persistent:Math.min(...after)-Math.max(...before),before:avgDb(before),after:avgDb(after)};};
  const b=rise("bassDb"),o=rise("otherDb");
  if(b.delta<10||o.delta<10||b.persistent<6||o.persistent<6||b.before> -38||o.before> -38||b.after< -35||o.after< -35)continue;
  result.push({atMs:r[0]!.startMs,bassRiseDb:b.delta,otherRiseDb:o.delta,drumsAlreadyActive:l.every(x=>x.drumsDb>=-35)&&r.every(x=>x.drumsDb>=-35),kind:"backing-expansion-candidate"});
 }
 return result;
}
