"""Read the sealed answer key only after browser playback. No matcher imports."""
import json, sys
from pathlib import Path
import numpy as np
from scipy import signal
from scipy.io import wavfile

def check(run):
    root = run.parent
    read = lambda p: json.loads(p.read_text(encoding='utf-8-sig'))
    key = read(root/'expected.json')
    report = read(run/'live.json')
    obs = report['obs']
    sr = obs['rate']
    samples = lambda s: round(s*sr)
    ms = lambda n: round(n*1000/sr, 3)
    mix = np.fromfile(run/'live.pcm', dtype='<f4').reshape(-1, 5).astype(float)
    master = mix[:,:2].mean(axis=1)
    donor, original, bed = mix[:,2:].T
    def ref(side, name):
        rate, wav = wavfile.read(root/side/(name+'.wav'))
        return signal.resample_poly(wav.mean(axis=1)/32768, sr, rate)
    backing = sum(ref('A', stem) for stem in ('drums','bass','other'))
    a = ref('A','vocals')
    b = ref('B','vocals')
    def locate(source, heard):
        c = signal.correlate(source, heard, mode='valid', method='fft')
        # Select by normalized correlation, not by peak power. A louder
        # neighboring kick must not win over a matching quiet beat.
        squares = np.concatenate(([0.],np.cumsum(source**2,dtype=np.float64)))
        power = np.maximum(0,squares[len(heard):]-squares[:-len(heard)])
        norm = np.sqrt(np.sum(heard**2)*power)
        similarity = np.divide(c,norm,out=np.zeros_like(c),where=norm>1e-9)
        i = int(np.argmax(similarity))
        return i, round(float(similarity[i]),5)
    start, bed_fit = locate(backing, bed)
    entry = samples(key['aEntrySeconds']) - start
    length = samples(key['swapBeats']*60/key['tempo'])
    end = entry + length
    voice_start, fit = locate(b, donor[entry:end])
    error = ms(samples(key['bEntrySeconds']) - voice_start)
    def phase(source, recorded, ref_start, lo, hi):
        # Search within +/- 100 ms, independently for each beat.
        i = ref_start + lo - samples(.1)
        t, match = locate(source[i:ref_start+hi+samples(.1)], recorded[lo:hi])
        return [ms(samples(.1)-t),match]
    beats = [phase(b,donor,samples(key['bEntrySeconds'])-entry,entry+i*length//key['swapBeats'],
                   entry+(i+1)*length//key['swapBeats']) for i in range(key['swapBeats'])]
    bed_beats = [phase(backing,bed,start,i,i+samples(60/key['tempo']))
                 for i in range(0,len(bed)-samples(60/key['tempo'])+1,samples(60/key['tempo']))]
    pre = phase(a,original,start,0,entry)
    post = phase(a,original,start,end,len(original))
    # The master limiter may add a fixed delay. Check all three regions at one latency.
    total = original + donor + bed
    pad = samples(.03)
    delay, summed = locate(master, total[pad:-pad])
    delay -= pad
    def cosine(left, right):
        return round(float(np.sum(left*right)/np.sqrt(np.sum(left**2)*np.sum(right**2))),5)
    regions = [(pad,entry),(entry,end),(end,len(total)-pad)]
    fits = [cosine(total[l:h],master[l+delay:h+delay]) for l,h in regions]
    samples_in = [s[1] for s in obs['samples'] if len(s[1])==5]
    idx = obs['ids'].index(next(s['id'] for s in report['stems'] if s['stemType']=='vocals'))
    live = [s[idx][1] for s in samples_in if key['aEntrySeconds']<=s[idx][0]<=key['aEntrySeconds']+length/sr]
    restored = [s[idx][1] for s in samples_in if s[idx][0]>report['cfg']['restore']+1]
    other_ok = all(not paused and (j==idx or gain==1) for row in samples_in for j,(_,gain,paused) in enumerate(row))
    events = [e for e in obs['events'] if e[0]!='playing' and e[1]>obs['began']+.1]
    gain_max = max(live,default=1)
    gain_after = min(restored,default=0)
    measures = dict(startSeconds=start/sr,expected=key,entryErrorMs=error,voiceCorrelation=fit,
                    donorBeatsMsCorrelation=beats,backingBeatsMsCorrelation=bed_beats,backingCorrelation=bed_fit,
                    originalPre=pre,originalPost=post,originalPeakDuring=float(abs(original[entry:end]).max()),
                    originalGainDuring=gain_max,originalGainAfter=gain_after,masterLatencyMs=ms(delay),
                    masterCorrelations=fits,masterPeak=float(abs(mix[:,:2]).max()),events=events,
                    choice=report.get('prediction'),timings=obs['timings'],operations=report['changes'])
    gates = dict(
        automatic=[(c['method'],c['status']) for c in report['changes']]==[('POST',201),('DELETE',200)]
            and report['remaining']==0 and len(obs['donors'])==1 and len(obs['timings'])==1
            and obs['timings'][0]['tempoStretchRatio']==key['tempoStretchRatio']
            and abs(obs['timings'][0]['beatOffsetSeconds']-key['offsetSeconds'])*1000<=key['maxEntryErrorMs'],
        phrase=abs(error)<=key['maxEntryErrorMs'] and fit>=key['minVoiceCorrelation']
            and all(abs(t)<=key['maxBeatDriftMs'] and c>=key['minVoiceCorrelation'] for t,c in beats),
        replaced=gain_max<=key['maxOriginalGain'] and measures['originalPeakDuring']==0,
        restored=gain_after>=key['minimumAfterRestore'] and min(pre[1],post[1])>=key['minVoiceCorrelation']
            and not donor[end+samples(.15):].any() and not donor[:entry-samples(.15)].any(),
        continuous=not events and other_ok and bed_fit>=.9 and len(obs['frames'])*8192==len(bed)
            and np.all(np.diff(obs['frames'])==8192)
            and all(abs(t)<=key['maxBeatDriftMs'] and c>=.9 for t,c in bed_beats)
            and np.all(np.diff([row[idx][0] for row in samples_in])>=0),
        master=min(fits)>.95 and measures['masterPeak']<1 and np.isfinite(mix).all())
    measures['passed']={k:bool(v) for k,v in gates.items()}
    (run/'result.json').write_text(json.dumps(measures,indent=2,allow_nan=False))
    wavfile.write(run/'full-mix.wav',sr,mix[:,:2].astype('float32'))
    print({k:v for k,v in measures.items() if k not in ('expected','operations','timings','choice','backingBeatsMsCorrelation')})
    if not all(gates.values()):
        raise SystemExit('Rejected. See result.json')
if __name__=='__main__':
    check(Path(sys.argv[1]).resolve())
