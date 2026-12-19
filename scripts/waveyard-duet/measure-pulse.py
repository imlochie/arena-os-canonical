import subprocess
import sys
import numpy as np
from scipy import ndimage, signal

for path in sys.argv[1:]:
    raw = subprocess.check_output([
        'ffmpeg', '-v', 'error', '-i', path, '-t', '75',
        '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'
    ])
    samples = np.frombuffer(raw, dtype='<f4')
    freq, _, spectrum = signal.stft(samples, 16000, nperseg=768, noverlap=608)
    print(path, f'{len(samples) / 16000:.2f} s')
    for name, low, high in [('kick', 35, 190), ('wide', 35, 7000)]:
        mag = np.log1p(600 * np.abs(spectrum[(freq >= low) & (freq <= high)]))
        env = ndimage.gaussian_filter1d(np.maximum(np.diff(mag, axis=1), 0).mean(0), 1)
        env -= ndimage.gaussian_filter1d(env, 30)
        corr = signal.correlate(env, env)[len(env) - 1:]
        corr /= max(corr[0], 1e-9)
        peaks = signal.find_peaks(corr[:260])[0]
        candidates = sorted((i for i in peaks if i >= 27), key=lambda i: corr[i], reverse=True)[:6]
        print(name, [(int(i) * 10, round(6000 / i, 1), round(float(corr[i]), 2)) for i in candidates])
