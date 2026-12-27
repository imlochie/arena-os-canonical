/**
 * Local pocket evidence for an audition at a measured vocal rest.
 * Each row represents the displacement of a native backing attack after
 * mapping its source clock onto the lead clock. A positive displacement means
 * the lead anchor arrives later. These are spectral events, not identified
 * notes, kick/snare labels, syllables, or a proof of good musical phrasing.
 */
export type PocketOffsetEvidence = {
  role: "drums" | "bass" | "other";
  sourceAnchorMs: number;
  targetAnchorMs: number;
  residualMs: number;
  confidence: number;
};
type Summary = { count:number; medianMs:number; madMs:number; agreement:number };
const median = (values:readonly number[])=>{
  const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);
  return a.length%2 ? a[i]! : (a[i-1]!+a[i]!)/2;
};
function summarise(rows:readonly PocketOffsetEvidence[],role:PocketOffsetEvidence["role"]):Summary|null {
  const distinct = new Map<string,PocketOffsetEvidence>();
  for(const row of rows){
    if(row.role!==role || ![row.sourceAnchorMs,row.targetAnchorMs,row.residualMs,row.confidence].every(Number.isFinite)
      || row.sourceAnchorMs<0 || row.targetAnchorMs<0 || row.confidence<.2 || row.confidence>1 || Math.abs(row.residualMs)>150)continue;
    const key=String(Math.round(row.sourceAnchorMs));
    const old=distinct.get(key);
    if(!old||old.confidence<row.confidence)distinct.set(key,row);
  }
  const values=[...distinct.values()].map(x=>x.residualMs);
  if(values.length<8)return null;
  const m=median(values),mad=median(values.map(v=>Math.abs(v-m)));
  return {count:values.length,medianMs:m,madMs:mad,agreement:values.filter(v=>Math.sign(v)===Math.sign(m)).length/values.length};
}
/** A coherent drum offset may justify a small reversible listening candidate.
 * Require distinct anchors, robust agreement and no coherent conflicting role.
 * Do not average contradictory bass/drum estimates or automatically apply an
 * offset across the entire arrangement. A caller still needs a verified quiet
 * gap and a source-bound edit; this result intentionally remains audition-only.
 */
export function proposePhrasePocketOffset(rows:readonly PocketOffsetEvidence[]) {
  const drums=summarise(rows,"drums"),bass=summarise(rows,"bass"),other=summarise(rows,"other");
  if(!drums||drums.agreement<.8||drums.madMs>20||Math.abs(drums.medianMs)<10||Math.abs(drums.medianMs)>80)return null;
  for(const r of [bass,other]){
    if(r&&r.agreement>=.75&&r.madMs<=25&&Math.abs(r.medianMs)>=15&&Math.sign(r.medianMs)!==Math.sign(drums.medianMs))return null;
  }
  return {kind:"audition-only" as const,offsetMs:Math.round(drums.medianMs),drums,bass,other};
}
