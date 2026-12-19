"""Two local, original arrangements. No matcher or expected data is used."""
import sys,json
from pathlib import Path
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base/'packages'))
import numpy as np
import pyworld as pw
from scipy.io import wavfile
from scipy import signal

score=json.loads((base/'score.json').read_text(encoding='utf-8-sig'))
sr=44100
beat=.6
def freq(m): return 440*2**((m-69)/12)
def rms(x):return np.mean(x*x)**.5
def env(t,a,d,r):
    return (1-np.exp(-t/a))*np.exp(-t/d)*np.clip((t[-1]-t)/r,0,1)
def word(id,name,pitch,duration,previous,final):
    rate,raw=wavfile.read(base/'words'/id/(name.lower()+'.wav'))
    x=raw.astype(float)/32768
    use=np.flatnonzero(abs(x)>.009*max(abs(x)))
    x=x[max(0,use[0]-350):use[-1]+400]
    f,t=pw.dio(x,rate,f0_floor=70,f0_ceil=550,frame_period=5.)
    f=pw.stonemask(x,f,t,rate)
    sp=pw.cheaptrick(x,f,t,rate)
    ap=pw.d4c(x,f,t,rate)
    voiced=np.flatnonzero(f>0)
    if len(voiced)<3:raise ValueError(name)
    # Retain consonant transients. Stretch the voiced nucleus into the sung note.
    a,b=voiced[[0,-1]]
    n=round(duration/.005)
    l,r=min(a,int(.22*n)),min(len(t)-1-b,int(.18*n))
    pos=np.interp(np.arange(n),[0,l,n-1-r,n-1],[0,a,b,len(t)-1])
    k=pos.astype(int); j=np.minimum(k+1,len(t)-1); u=pos[:,None]-k[:,None]
    def warp(m):return np.ascontiguousarray(m[k]*(1-u)+m[j]*u)
    sec=np.arange(n)*.005
    vibrato=.15*np.sin(2*np.pi*5.3*sec)*np.clip((sec-.13)/.14,0,1)
    scoop=(-.48 if previous==None else np.clip(previous-pitch,-1.6,1.6))*np.exp(-sec/.033)
    tail=-.22*np.clip((sec-duration+.085)/.085,0,1)
    notes=freq(pitch+scoop+vibrato+tail+.023*np.sin(sec*15))
    notes[(pos<a)|(pos>b)]=0
    noise=warp(ap)
    noise[l:n-r,:int(noise.shape[1]*.28)]=np.minimum(noise[l:n-r,:int(noise.shape[1]*.28)],.18)
    y=pw.synthesize(notes,warp(sp),noise,rate)
    y=signal.resample_poly(y,sr,rate)
    y=signal.sosfilt(signal.butter(2,78,'highpass',fs=sr,output='sos'),y)
    y=np.tanh(y/(rms(y)*3.1))
    y*=env(np.arange(len(y))/sr,.007,5,.075 if final else .021)
    return y/rms(y)
def sing(id,part,N):
    y=np.zeros(N)
    for start,phrase,melody,durations in part['lines']:
        prev=None
        assert len(phrase.split())==len(melody)==len(durations)
        for i,(w,n,d) in enumerate(zip(phrase.split(),melody,durations)):
            last=i==len(melody)-1
            sound=word(id,w,n,d*beat+(-.045 if last else .026),prev,last)
            off=round(start*sr*beat)
            y[off:off+len(sound)]+=sound*(.85 if d<=.5 else 1.)
            prev=n
            start+=d
    return y
if __name__=="__main__":
    for id,part in score.items():
        out=base/id
        out.mkdir(exist_ok=True)
        voice=sing(id,part,round(sr*beat*4*part['bars']))
        np.save(out/'voice.npy',voice)
        print(id,len(voice)/sr,rms(voice),np.max(abs(voice)))
