import numpy as np
from scipy import signal,ndimage
import subprocess, sys
rate=11025
def load(path,d=75):
 return np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',path,'-t',str(d),'-ar',str(rate),'-ac','1','-f','f32le','-']),'<f4')
def feat(path):
 a=load(path)
 f,t,s=signal.stft(a,rate,nperseg=3072,noverlap=2852,nfft=8192)
 m=abs(s)
 hz=55*2**(np.arange(200)/48)
 lo=np.clip(np.searchsorted(f,hz)-1,0,len(f)-2)
 w=((hz-f[lo])/(f[lo+1]-f[lo]))[:,None]
 db=20*np.log10(np.maximum(1e-5,m[lo]*(1-w)+m[lo+1]*w))
 # remove broadband envelope without removing narrow-band partials
 h=np.maximum(0,db-ndimage.gaussian_filter1d(db,4,axis=0))
 return h.T
if len(sys.argv) != 3:
    raise SystemExit('Usage: measure-anchor-pitch.py TAME_CLOCK RADIOHEAD_CLOCK')
a0, b0 = sys.argv[1:]
a=feat(a0); b=feat(b0)
print('clip lengths',len(load(a0))/rate,len(load(b0))/rate,flush=True)
dt=220/rate
def score(a,b,ratio,win,lo,hi):
 start,end=[int(z/dt) for z in win]
 if end>len(b):return []
 q=b[start:end]
 tq=np.arange(0,ratio*(len(q)-2))/ratio
 qi=tq.astype(int); w=(tq-qi)[:,None]
 q=q[qi]*(1-w)+q[qi+1]*w; q=q[:,lo:hi]
 if len(q)>=len(a):return []
 N=len(q); res=[]
 for sh in range(-24,25):
  z=a[:,lo-sh:hi-sh]
  sq=np.r_[0,np.cumsum((z*z).sum(1))]
  num=signal.fftconvolve(z,q[::-1],mode='valid',axes=0).sum(1)
  nrm=num/np.sqrt((sq[N:]-sq[:-N])*(q*q).sum()+1e-10)
  ix=nrm.argmax()
  res.append((float(nrm[ix]),sh/4,ix*dt))
 return sorted(res,reverse=True)
for r in [1.,154/125,125/154]:
 for w in [(1,5),(5,9),(9,13),(13,17),(17,21),(2,12)]:
  for band in [(25,110),(60,171)]:
   s=score(a,b,r,w,*band)
   if s:
    att=[next((x[0] for x in s if x[1]==j),None) for j in (0,3.5,3.75,-3.5,-3.75)]
    print(r,w,band,'best',[(round(x,4),y,round(z,3)) for x,y,z in s[:3]],'at0,+3.5,+3.75,-3.5,-3.75',np.round(att,4),flush=True)
