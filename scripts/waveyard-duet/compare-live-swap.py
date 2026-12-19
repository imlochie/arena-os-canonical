"""Align a stem-swap capture with a longer no-swap control and measure output."""
import argparse
import json
import subprocess
import numpy as np
from scipy.signal import correlate

RATE = 12000

def decode(path):
    command = ['ffmpeg', '-v', 'error', '-i', path, '-map', '0:a:0',
               '-ar', str(RATE), '-ac', '1', '-f', 'f32le', '-']
    return np.frombuffer(subprocess.check_output(command), '<f4').astype(float)

def match(control, q):
    n = len(q)
    if not n or n > len(control):
        raise ValueError('Probe must fit inside the reference')
    sums = np.r_[0, np.cumsum(control * control)]
    numerator = correlate(control, q, 'valid', method='fft')
    scores = numerator / np.sqrt(np.maximum(1e-12, (sums[n:] - sums[:-n]) * np.dot(q, q)))
    i = int(np.argmax(scores))
    return i, float(scores[i])

def examine(control, take, windows):
    shift, score = match(control, take[:2*RATE])
    hop = RATE // 10
    n = min(len(control) - shift, len(take)) // hop
    a = control[shift:shift+n*hop].reshape(n, hop)
    b = take[:n*hop].reshape(n, hop)
    pa = np.maximum(1e-12, np.sum(a*a, axis=1))
    pb = np.maximum(1e-12, np.sum(b*b, axis=1))
    diff = 10*np.log10(np.maximum(1e-12, np.sum((a-b)**2, axis=1)/pa))
    level = 10*np.log10(pb/pa)
    probes = []
    for sec in range(0, n//10, 2):
        i = sec*RATE
        j, c = match(control, take[i:i+RATE//2])
        probes.append({'capture_s':sec, 'reference_offset_s':round((j-i)/RATE,5),
                       'waveform_correlation':round(c,4)})
    regions = []
    for value in windows:
        start,end = map(float, value.split(':'))
        z = (np.arange(n)/10 >= start) & (np.arange(n)/10 < end)
        if np.any(z):
            regions.append({'start_s':start,'end_s':end,
                            'relative_diff_db':round(float(np.median(diff[z])),1),
                            'level_delta_db':round(float(np.median(level[z])),1)})
    return {'offset_s':round(shift/RATE,5),'initial_match':round(score,4),
            'probes':probes,'windows':regions}

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('control')
    p.add_argument('capture')
    p.add_argument('--window', action='append', default=[], metavar='START:END')
    args = p.parse_args()
    print(json.dumps(examine(decode(args.control),decode(args.capture),args.window), indent=2))
