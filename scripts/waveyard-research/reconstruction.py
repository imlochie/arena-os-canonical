"""Report-only reconstruction accounting on authorized existing banks.
All signal math in memory. No audio files written or shared. Role fidelity and
listening quality are not implied by mixture consistency."""
import io,zipfile,json,hashlib
from pathlib import Path
import numpy as np
from scipy.io.wavfile import read
from scipy.signal import sosfilt,butter
bands={'sub-bass':(25,60),'bass':(60,180),'low-mid':(180,500),'mid':(500,2000),'presence':(2000,6000),'air':(6000,16000)}
roles=['vocals','drums','bass','other']
def get(z,stem,name):
 raw=z.read(f'{stem}/{name}.wav');sr,x=read(io.BytesIO(raw));y=x.astype(np.float32)
 if np.issubdtype(x.dtype,np.integer):y/=float(np.iinfo(x.dtype).max+1)
 if y.ndim!=2 or y.shape[1]!=2:raise ValueError('expected stereo')
 return sr,y,hashlib.sha256(raw).hexdigest()
def level_windows(x,sr):
 n=(len(x)//sr)*sr
 return np.mean(x[:n].reshape(-1,sr,2)**2,axis=(1,2),dtype=np.float64)
def pcts(x):return [round(float(v),3) for v in np.percentile(x,[10,50,90])] if len(x) else []
def db(x):return 10*np.log10(np.maximum(x,1e-16))
