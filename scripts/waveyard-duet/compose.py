"""Render two independent arrangements from scratch. One beat is 600 ms."""
from singers import *
chords={
    'a':(45,[57,60,64,67]), 'f':(41,[57,60,64,65]),
    'c':(36,[55,60,64,67]), 'g':(43,[55,59,62,67]),
    'd':(38,[53,57,60,62]), 'e':(40,[55,59,62,64]),
}
# One symbol per half-bar. Each arrangement has an introduction, verses, lift, refrain and coda.
changes={'A':'cc gg cg af fc ac gg fg af cg fc ce fg cc',
         'B':'fe aa dg ca cg fc ag dc af cg de fg af cg dg fc gf cc'}
def stereo(x,pan):
    return x[:,None]*np.sqrt([1-pan,1+pan])
def main(id):
    a=id=='A'
    rng=np.random.default_rng(241 if a else 187)
    part=score[id]
    path=base/id
    path.mkdir(exist_ok=True)
    voice=np.load(path/'voice.npy')
    N=len(voice)
    tracks={k:np.zeros((N,2)) for k in ['vocals','bass','drums','other']}
    tracks['vocals']=stereo(voice,0)
    def play(stem,b,x,pan=0):
        i=round(b*beat*sr)
        if i<N:tracks[stem][i:i+len(x)]+=stereo(x[:N-i],pan)
    def sec(d):return np.arange(round(sr*d))/sr
    def noise(t,hz):return signal.sosfilt(signal.butter(2,hz,'highpass',fs=sr,output='sos'),rng.normal(size=len(t)))
    def drum(b,kind,gain=1):
        if kind=='k':
            t=sec(.4);f=51 if a else 62
            y=np.sin(2*np.pi*(f*t+1.8*(1-np.exp(-t/.014))))*env(t,.001,.092 if a else .069,.025)
            y+=.094*noise(t,2700)*np.exp(-t/.004)
        elif kind=='s':
            t=sec(.32)
            y=(.28*noise(t,1250)+.38*np.sin(2*np.pi*(186 if a else 245)*t)*np.exp(-t/.047))*env(t,.001,.076 if a else .115,.03)
            if not a:y+=.095*noise(t,2900)*np.exp(-((t-.043)/.032)**2)
        else:
            t=sec(.22);y=.135*noise(t,6800 if a else 5200)*env(t,.001,.025 if kind=='h' else .075,.012)
        play('drums',b,y*gain,0 if kind=='k' else rng.uniform(-.27,.27))
    def bass(b,m,length,g):
        t=sec(length*beat)
        phi=2*np.pi*freq(m)*(t+.0009*(1-np.exp(-t/.019)))
        wave=np.sin(phi)+(.28 if a else .48)*np.sin(2*phi+.25)*np.exp(-t/.45)
        wave+=.13*np.sin(3*phi)*np.exp(-t/.14)
        play('bass',b,wave*env(t,.007,.59 if a else .86,.06)*g)
    def keys(b,m,length,g,pan,kind):
        t=sec(length*beat)
        phi=2*np.pi*freq(m)*t
        if kind=='felt':
            y=np.sin(phi+1.05*np.sin(2*phi)*np.exp(-t/.24))+.25*np.sin(2.003*phi)*np.exp(-t/.43)
            y*=env(t,.007,.73,.075)
        elif kind=='pluck':
            y=sum(np.sin(k*phi*(1+.00009*k*k)+.2*k)*np.exp(-k*t/1.2)/k for k in range(1,8))
            y*=env(t,.003,.83,.06)
        else:
            y=(np.sin(phi*.997)+np.sin(1.003*phi)+.28*np.sin(2*phi))*env(t,.18,3,.15)*.5
        play('other',b,g*y,pan)
    seq=''.join(changes[id].split())
    assert len(seq)==part['bars']*2
    for i,symbol in enumerate(seq):
        b=i*2
        root,notes=chords[symbol];bar=i//2
        down=i%2==0
        lift=bar in ([7,8,9] if a else [11,12,13])
        ending=bar==part['bars']-1
        # Pocket in A, brushed broken beat in B. Downbeats share a pulse, never audio.
        if a:
            drum(b,'k',1 if down else .86)
            if bar>=1 and not ending:
                drum(b+1,'s',.76)
                if i%4==1:drum(b+1.5,'k',.66)
                for j in range(4):drum(b+j*.5,'h' if j!=3 or down else 'o',.48 if j%2==0 else .81)
            bass(b,root,1.19,.95)
            if not ending:bass(b+1.48,root+(12 if down else 7),.43,.39)
            for k,n in enumerate(notes):
                keys(b+.005*k,n,1.6,.39 if n==notes[-1] else .49,(k-1.5)*.25,'felt')
                if not ending:keys(b+1.5,n,.38,.13,(1.5-k)*.24,'felt')
                if lift:keys(b,n+12,2.05,.095,(k-1.5)*.35,'pad')
        else:
            drum(b,'k',.97 if down else .83)
            if bar>0 and not ending:
                drum(b+1.01,'s',.65)
                if not down:drum(b+.75,'k',.36)
                for j in [0,.5,.75,1,1.5,1.75]:drum(b+j+.009,'h',.76 if j in [.5,1.5] else .37)
            bass(b,root,1.84,.86)
            for k,n in enumerate(notes):
                keys(b+.016*k,n,2.15,.33,(1.5-k)*.38,'pad')
            for k,j in enumerate([0,2,1,3] if down else [2,1,3,0]):
                keys(b+k*.5+.004,notes[j]+(12 if k==3 else 0),.86,.62 if not k else .4,(-1)**k*.4,'pluck')
        if (bar in ([3,7,11] if a else [3,7,11,15])) and not down:
            for k in range(3):drum(b+1.25+k*.25,'s',.18+.09*k)
    # Small stereo room, on the instruments only. Avoid obscuring the vocal rests.
    for channel in range(2):
        ir=rng.normal(size=round(sr*.46))*np.exp(-sec(.46)/.102)
        ir[:round(.018*sr)]=0
        ir*=.12/np.linalg.norm(ir)
        x=tracks['other'][:,channel]
        x+=signal.fftconvolve(x,ir)[:N]
    levels=dict(vocals=-18.5,bass=-22,drums=-23.5,other=-22)
    for name,x in tracks.items():
        level=rms(x[abs(x[:,0])>.0001]) if name=='vocals' else rms(x)
        x*=10**(levels[name]/20)/level
        x[-sr:]*=np.linspace(1,0,sr)[:,None]
    peak=np.max(abs(sum(tracks.values())))
    ints={name:np.rint(x*.88/peak*32767).astype(np.int32) for name,x in tracks.items()}
    for name,x in ints.items():wavfile.write(path/(name+'.wav'),sr,x.astype(np.int16))
    mix=sum(ints.values())
    wavfile.write(path/(part['title']+'.wav'),sr,mix.astype(np.int16))
    print(id,part['title'],len(mix)/sr,'seconds',20*np.log10(rms(mix/32768)),'dBFS')
for id in score:main(id)
