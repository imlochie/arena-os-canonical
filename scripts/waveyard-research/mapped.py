"""Report-only source-mapped spectral comparison. Analytical non-music controls and
authorized existing bank material. Never writes or exposes audio. Not a fitter."""
import numpy as np
from scipy.signal import find_peaks, resample_poly
from scipy.ndimage import maximum_filter1d
from pathlib import Path
import io,zipfile,json,hashlib
HYP=[0,.5,-.5,1,-1,2,-2,12,-12,24,-24]
WIN=.3; LAGS=[-.015,-.005,0,.005,.015]; LOW=65; HIGH=6500
# Declared initial parameters prior to running dev controls. No tuning on these
# datasets is represented as independent validation.
TONE_MIN=.32; MIN_PEAKS=4; MIN_MATCH=3; COVERAGE_MIN=.55; ABS_MIN=.60; MARGIN=.06
def spectrum(x,sr):
    n=len(x)
    if n<sr*.075 or n>sr*1.8 or not np.all(np.isfinite(x)):return None
    if np.sqrt(np.mean(x*x))<1e-5:return None
    fftn=max(65536,2**int(np.ceil(np.log2(n*2))))
    sp=np.abs(np.fft.rfft(np.asarray(x,dtype=np.float64)*np.hanning(n),fftn))**2
    hz=np.fft.rfftfreq(fftn,1/sr);band=(hz>=LOW)&(hz<=min(HIGH,sr*.43))
    binhz=sr/fftn
    inds,_=find_peaks(10*np.log10(np.maximum(sp,1e-14)),prominence=8,distance=max(1,round(5/binhz)))
    inds=inds[band[inds]]
    if len(inds)<MIN_PEAKS:return None
    inds=inds[sp[inds]>=sp[inds].max()*1e-4]
    if len(inds)<MIN_PEAKS:return None
    # Only coherent sparse spectral lines; avoids tonal claims on identical noise.
    top=inds[np.argsort(sp[inds])[-8:]];span=max(2,int(np.ceil(1.75*sr/n/binhz)))
    used=np.zeros(len(sp),dtype=bool)
    for k in top:used[max(0,k-span):min(len(sp),k+span+1)]=1
    concentration=sp[used&band].sum()/max(1e-18,sp[band].sum())
    if concentration<TONE_MIN:return None
    # integrate line energy in its local main lobe, to compare different lengths
    # without preferring a short-window peak.
    energy=np.array([sp[max(0,k-span):min(len(sp),k+span+1)].sum() for k in inds])
    return hz[inds],np.sqrt(energy),float(concentration)
def score(src,out,st):
    f,a,_=src;g,b,_=out;scale=2**(st/12)
    pred=f*scale
    si=(pred>=LOW)&(pred<=HIGH);oi=(g/scale>=LOW)&(g/scale<=HIGH)
    # Reject hypotheses that survive only by throwing most source or output lines away.
    if a[si].sum()/a.sum()<COVERAGE_MIN or b[oi].sum()/b.sum()<COVERAGE_MIN:return None
    p=pred[si];q=g[oi];a=a[si];b=b[oi]
    if min(len(p),len(q))<MIN_PEAKS:return None
    dist=np.abs(1200*np.log2(p[:,None]/q[None,:]))
    ij=dist.argmin(axis=1);ji=dist.argmin(axis=0)
    hits=[(i,j) for i,j in enumerate(ij) if ji[j]==i and (dist[i,j]<=27 or abs(p[i]-q[j])<=1.8)]
    if len(hits)<MIN_MATCH:return None
    # Sum matched weighted source and output line mass; both sides matter.
    aa=a/a.sum();bb=b/b.sum()
    ma=sum(aa[i] for i,j in hits);mb=sum(bb[j] for i,j in hits)
    return (2*ma*mb/(ma+mb)) if ma+mb else 0
def window(src,out,sr,outputStart,slope,declared):
    oa=round(outputStart*sr);ob=round((outputStart+WIN)*sr)
    o=spectrum(out[oa:ob],sr)
    if o is None:return None,'non-tonal-output'
    vals={s:[] for s in HYP}
    for lag in LAGS:
        sa=round((outputStart*slope+lag)*sr);sb=round(((outputStart+WIN)*slope+lag)*sr)
        if sa<0 or sb>len(src):continue
        # This is the precise mapped source span, not a fixed 0.3 s window.
        sp=spectrum(src[sa:sb],sr)
        if sp is None:continue
        for off in HYP:
            v=score(sp,o,declared+off)
            if v is not None:vals[off].append(v)
    ranks=sorted([(max(v),k) for k,v in vals.items() if v],reverse=True)
    if not ranks:return None,'no-tonal-source-or-match'
    # an unsupported rival does not get a free win; explicit absolute support and
    # evidence against all other tested hypotheses (zero support) required.
    top,shift=ranks[0];runner=ranks[1][0] if len(ranks)>1 else 0
    if top<ABS_MIN:return None,'insufficient-support'
    if top-runner<MARGIN:return None,'ambiguous'
    return shift,'ok'
def plateau(src,out,sr,slope,declared):
    w=[window(src,out,sr,.2+k*WIN,slope,declared) for k in range(3)]
    accepted=[v for v,r in w if r=='ok']
    return {'s':accepted[0] if len(accepted)>=2 and len(set(accepted))==1 else None,'windows':w}
def harmonic(sr,f,hs=(1,2,3,4,5,6,7,8)):
    t=np.arange(round(sr*2.8))/sr
    return np.sum([.2/h*np.sin(2*np.pi*f*h*t) for h in hs if f*h<sr/2],axis=0).astype('float32')
def controls():
    sr=44100;x=harmonic(sr,161)
    for label,src,out,slope,decl in [
        ('identity',x,x,1,0),('real-up-unexpected',x,resample_poly(x,1,2),2,0),('real-up-declared',x,resample_poly(x,1,2),2,12),
        ('real-down-unexpected',x,resample_poly(x,2,1),.5,0),('real-down-declared',x,resample_poly(x,2,1),.5,-12),
        ('unrelated-tones',x,sum(.05*np.sin(2*np.pi*f*np.arange(len(x))/sr) for f in [183,307,593,1031,1867,2573]),1,0),
        ('unrelated-noise',x,np.random.default_rng(654).normal(0,.1,len(x)),1,0),
        ('noise-identity',np.random.default_rng(654).normal(0,.1,len(x)),np.random.default_rng(654).normal(0,.1,len(x)),1,0),
        ('pure-tone',harmonic(sr,161,(1,)),harmonic(sr,322,(1,)),1,0)]:
        print(json.dumps({'control':label,'result':plateau(src,out,sr,slope,decl)}),flush=True)

if __name__=="__main__":controls()
