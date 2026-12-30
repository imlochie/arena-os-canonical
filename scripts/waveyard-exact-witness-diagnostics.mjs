// Failure diagnostics only; deliberately not an acceptance predicate.
const LIMIT=2048;
const expected=(markerSample,frame,role)=>{const q=markerSample(frame,role);return q<0?q/32768:q/32767;};

export function describeExactWitnessMismatch(pcm,frame,markerSample,commonOffset,blocks=[]){
  const reference=commonOffset??0,roles=pcm.map((plane,role)=>{
    const indices=[0,16,128,256,512,768,1024,1536,2047].filter(i=>i<plane.length);
    let rms=0,zeros=0,peakError=0;
    for(let i=0;i<plane.length;i++){const v=plane[i];rms+=v*v;if(Math.abs(v)<1e-6)zeros++;peakError=Math.max(peakError,Math.abs(v-expected(markerSample,frame+reference+i,role)));}
    // A wider search is diagnostic ONLY. The main witness still demands its
    // existing single common offset -1/0/+1 and exact full-frame tolerance.
    let bestOffset=null,sparseError=Infinity;
    for(let offset=-LIMIT;offset<=LIMIT;offset++){
      if(frame+offset<0)continue;
      let sum=0;
      for(const i of indices){const d=plane[i]-expected(markerSample,frame+offset+i,role);sum+=d*d;}
      if(sum<sparseError||sum===sparseError&&Math.abs(offset-reference)<Math.abs((bestOffset??Infinity)-reference)){bestOffset=offset;sparseError=sum;}
    }
    let bestPeakError=null;
    if(bestOffset!==null){bestPeakError=0;for(let i=0;i<plane.length;i++)bestPeakError=Math.max(bestPeakError,Math.abs(plane[i]-expected(markerSample,frame+bestOffset+i,role)));}
    return {role,frames:plane.length,rms:Math.sqrt(rms/plane.length),zeros,reference,peakError,
      diagnosticBestOffset:bestOffset,diagnosticBestSparseRms:Math.sqrt(sparseError/indices.length),diagnosticBestPeakError:bestPeakError};
  });
  const blockGaps=[];
  for(let i=1;i<blocks.length;i++){
    const expectedFrame=blocks[i-1].first+blocks[i-1].frames,gap=blocks[i].first-expectedFrame;
    if(gap!==0)blockGaps.push({block:i,expectedFrame,actualFrame:blocks[i].first,gap});
  }
  return {roles,blocks,blockGaps};
}
