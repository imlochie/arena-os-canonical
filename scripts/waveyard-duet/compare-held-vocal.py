"""Measure a sustained vocal swap against a no-swap playback of the same passage."""
import argparse
import json
import numpy as np
from scipy import signal
import subprocess

RATE = 12000

def decode(path):
    return np.frombuffer(subprocess.check_output([
        'ffmpeg','-v','error','-i',path,'-map','0:a:0','-ac','1','-ar',str(RATE),
        '-f','f32le','-'
    ]),'<f4').astype(float)

def match(control, probe):
    n = len(probe)
    sums = np.r_[0, np.cumsum(control*control)]
    waves = signal.correlate(control, probe, 'valid', method='fft')
    score = waves / np.sqrt(np.maximum(1e-12, (sums[n:] - sums[:-n])*np.dot(probe,probe)))
    i = int(np.argmax(score))
    return i, float(score[i])

def inspect(control, changed, blocks, reference_second):
    rate = RATE
    at = round(reference_second*rate)
    off, corr = match(control, changed[at:at+rate])
    coarse = off-at
    margin = round(.030*rate)
    results = []
    for low, high in [(30, 140), (320, 1100), (1100, 3500)]:
        filter = signal.butter(4, (low, high), fs=rate, btype='bandpass', output='sos')
        a = signal.sosfiltfilt(filter, control)
        b = signal.sosfiltfilt(filter, changed)
        for tag, start, end in blocks:
            score, timing = [], []
            for second in range(start, end):
                i = second * rate
                p = i + coarse
                if p-margin < 0 or p+rate+margin > len(a) or i+rate > len(b):
                    continue
                k, r = match(a[p-margin:p+rate+margin], b[i:i+rate])
                score.append(r)
                timing.append(1000 * (k-margin) / rate)
            if score:
                results.append(dict(band_hz=[low, high], block=tag,
                                    median_correlation=round(float(np.median(score)), 4),
                                    min_correlation=round(float(np.min(score)), 4),
                                    max_abs_offset_change_ms=round(max(map(abs, timing)), 3),
                                    windows=len(score)))
    return dict(reference_offset_s=round(coarse/rate, 6), reference_correlation=round(corr,4), blocks=results)

if __name__ == '__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('control')
    p.add_argument('capture')
    p.add_argument('--reference-second', type=float, default=2)
    p.add_argument('--block', action='append', required=True, metavar='LABEL:START:END')
    a=p.parse_args()
    blocks=[(tag,int(lo),int(hi)) for tag,lo,hi in (x.split(':') for x in a.block)]
    print(json.dumps(inspect(decode(a.control),decode(a.capture),blocks,a.reference_second), indent=2))
