"""Report-only real WAV source-map adapter using frozen mapped.py scoring.
No audio outputs, no network. Evaluate two separately analyzed channels and
abstain if either unverified. Explicit outS/srcS map in seconds required."""
import argparse,json,hashlib
import numpy as np
from scipy.io.wavfile import read
from pathlib import Path
import mapped as m
def validate_map(points,source_duration,output_duration):
    a=np.asarray(points,dtype=float)
    if a.ndim!=2 or a.shape[1]!=2 or len(a)<2 or not np.all(np.isfinite(a)):raise ValueError('finite [outS,srcS] map with two or more points required')
    if np.any(np.diff(a[:,0])<=0) or np.any(np.diff(a[:,1])<=0):raise ValueError('strictly increasing source and output map required; holds/loops require separate contiguous segment')
    if a[0,0]<0 or a[0,1]<0 or a[-1,0]>output_duration+1e-8 or a[-1,1]>source_duration+1e-8:raise ValueError('map exceeds source/output geometry')
    return a
def mapped_span(points,start,end):
    if start<points[0,0] or end>points[-1,0]:return None,'map_uncovered'
    interior=np.flatnonzero((points[:,0]>start+1e-9)&(points[:,0]<end-1e-9))
    if len(interior):
        slopes=np.diff(points[:,1])/np.diff(points[:,0])
        if any(abs(slopes[k]-slopes[k-1])>1e-6 for k in interior if 0<k<len(points)-1):return None,'map_knot_inside_window'
    return (float(np.interp(start,points[:,0],points[:,1])),float(np.interp(end,points[:,0],points[:,1]))),'ok'
def exact_window(src,out,sr,start,span,declared):
    oa=round(start*sr);ob=round((start+m.WIN)*sr)
    if oa<0 or ob>len(out):return None,'output_uncovered'
    o=m.spectrum(out[oa:ob],sr)
    if o is None:return None,'non-tonal-output'
    vals={s:[] for s in m.HYP}
    for lag in m.LAGS:
        sa=round((span[0]+lag)*sr);sb=round((span[1]+lag)*sr)
        if sa<0 or sb>len(src):continue
        sp=m.spectrum(src[sa:sb],sr)
        if sp is None:continue
        for off in m.HYP:
            v=m.score(sp,o,declared+off)
            if v is not None:vals[off].append(v)
    ranks=sorted([(max(v),k) for k,v in vals.items() if v],reverse=True)
    if not ranks:return None,'no-tonal-source-or-match'
    top,shift=ranks[0];runner=ranks[1][0] if len(ranks)>1 else 0
    if top<m.ABS_MIN:return None,'insufficient-support'
    if top-runner<m.MARGIN:return None,'ambiguous'
    return shift,'ok'
def eval_channel(src,out,sr,points,start,declared):
    if not np.isfinite(start):return {'s':None,'windows':[[None,'invalid_plateau_start']]}
    w=[]
    for i in range(3):
        st=start+i*m.WIN
        span,reason=mapped_span(points,st,st+m.WIN)
        if span is None:w.append((None,reason));continue
        if span[0]<0 or span[1]>len(src)/sr:w.append((None,'source_uncovered'));continue
        w.append(exact_window(src,out,sr,st,span,declared))
    # A missing map is not a diagnostic abstention to be outvoted. A genuine
    # tonal abstention may be outvoted by two independently agreeing windows.
    if any(r in ('map_uncovered','map_knot_inside_window','source_uncovered','output_uncovered') for _,r in w):
        return {'s':None,'windows':w}
    vs=[s for s,r in w if r=='ok']
    return {'s':vs[0] if len(vs)>=2 and len(set(vs))==1 else None,'windows':w}
def read_pcm(path):
    raw=Path(path).read_bytes();sr,x=read(path);d=x.dtype;v=x.astype(np.float32)
    if np.issubdtype(d,np.integer):v/=float(np.iinfo(d).max+1)
    if v.ndim==1:v=v[:,None]
    if v.ndim!=2 or v.shape[1] not in (1,2):raise ValueError('mono or stereo WAV only')
    return sr,v,hashlib.sha256(raw).hexdigest()
def main():
    a=argparse.ArgumentParser();a.add_argument('--source',required=True);a.add_argument('--rendered',required=True)
    a.add_argument('--map-json',required=True,help='JSON array of [outS,srcS] or {outS,srcS} points for one contiguous pass')
    a.add_argument('--declared-shift',type=float,required=True);a.add_argument('--plateaus-json',required=True,help='JSON array of output starts in seconds')
    a.add_argument('--report',required=True);args=a.parse_args()
    sr,src,h1=read_pcm(args.source);rs,out,h2=read_pcm(args.rendered)
    if sr!=rs or sr<16000 or sr>96000:raise ValueError('equal explicit sample rates 16–96kHz required; use verified common decode rate')
    if src.shape[1]!=out.shape[1]:raise ValueError('source and rendered channels must agree')
    if not np.isfinite(args.declared_shift):raise ValueError('declared semitones must be finite')
    points=json.loads(Path(args.map_json).read_text());points=[[p['outS'],p['srcS']] if isinstance(p,dict) else p for p in points]
    points=validate_map(points,len(src)/sr,len(out)/sr)
    starts=json.loads(Path(args.plateaus_json).read_text())
    if not isinstance(starts,list) or not starts:raise ValueError('explicit nonempty plateau-start list required')
    rows=[]
    for st in starts:
        channels=[eval_channel(src[:,i],out[:,i],sr,points,float(st),args.declared_shift) for i in range(src.shape[1])]
        decisions=[c['s'] for c in channels]
        judged=decisions[0] if None not in decisions and len(set(decisions))==1 else None
        rows.append({'outStartS':st,'relativeShiftSt':judged,'channels':channels,'verdict':'abstain' if judged is None else 'expected' if judged==0 else 'octave' if abs(judged) in (12,24) else 'other'})
    report={'sourceSha256':h1,'renderedSha256':h2,'sampleRate':sr,'sourceFrames':len(src),'outputFrames':len(out),'declaredSt':args.declared_shift,
       'counts':{key:sum(r['verdict']==key for r in rows) for key in ['abstain','expected','octave','other']},'rows':rows}
    Path(args.report).write_text(json.dumps(report,indent=2))
    print(json.dumps(report['counts']))
if __name__=='__main__':main()
