"""Private same-source comparison. Inputs must be authorized local audio."""
import argparse
import subprocess
import numpy as np
from scipy import signal

RATE = 8000


def read(path):
    return np.frombuffer(subprocess.check_output([
        "ffmpeg", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-",
    ]), dtype="<f4").astype(np.float64)


def band(x, lo, hi):
    return signal.sosfiltfilt(signal.butter(3, [lo, hi], "bandpass", fs=RATE, output="sos"), x)


def align(source, take, start_guess, band_hz, tolerance):
    """Each window estimates its own offset in a narrowly declared cue range."""
    source, take = band(source, *band_hz), band(take, *band_hz)
    offsets, correlations = [], []
    for sec in np.linspace(1, len(take) / RATE - 3, 5):
        start = round(sec * RATE)
        clip = take[start:start+2*RATE]
        lo = round((start_guess + sec - tolerance) * RATE)
        hi = round((start_guess + sec + tolerance + 2) * RATE)
        if lo < 0 or hi > len(source):
            raise ValueError("The declared search window is outside the source")
        hay = source[lo:hi]
        scores = signal.correlate(hay, clip, mode="valid", method="fft")
        sq = np.cumsum(np.r_[0, hay*hay])
        energy = sq[len(clip):] - sq[:-len(clip)]
        norm = np.sqrt(np.maximum(1e-20, energy * np.dot(clip, clip)))
        similarity = scores / norm
        i = int(np.argmax(similarity))
        offsets.append((lo+i-start)/RATE)
        correlations.append(float(similarity[i]))
    return offsets, correlations


def rms(x):
    return round(20 * np.log10(max(np.sqrt(np.mean(x*x)), 1e-10)), 2)


def bands(x):
    return dict(full=rms(x), sub=rms(band(x, 30, 105)), middle=rms(band(x, 105, 1000)),
                upper_mid=rms(band(x, 200, 2000)))


def exact_window(x, start, duration):
    lo = round(start * RATE)
    hi = lo + round(duration * RATE)
    if lo < 0 or hi > len(x):
        raise ValueError("The requested comparison is outside one recording")
    return x[lo:hi]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source")
    ap.add_argument("stem_fm_solo")
    ap.add_argument("waveyard_bass")
    ap.add_argument("--solo-cue", type=float, required=True, help="Approximate recording start in source seconds")
    ap.add_argument("--solo-band", type=float, nargs=2, default=(35, 90))
    ap.add_argument("--window-start", type=float, required=True)
    ap.add_argument("--duration", type=float, default=12)
    ap.add_argument("--waveyard-cue", type=float, required=True)
    ap.add_argument("--full-control")
    ap.add_argument("--full-cue", type=float)
    args = ap.parse_args()
    if args.duration <= 0 or (args.full_control and args.full_cue is None):
        ap.error("A positive duration and a cue for any supplied full control are required.")
    src, solo, waveyard = map(read, (args.source, args.stem_fm_solo, args.waveyard_bass))
    where, score = align(src, solo, args.solo_cue, args.solo_band, 0.9)
    cue = float(np.median(where))
    if np.median(score) < .3 or sum(abs(x-cue) < .02 for x in where) < 3:
        raise ValueError("The solo recording did not align consistently; do not compare its levels.")
    gain = 1
    if args.full_control:
        full = read(args.full_control)
        where_full, score_full = align(src, full, args.full_cue, (180, 900), 1.5)
        full_cue = float(np.median(where_full))
        if np.median(score_full) < .85 or sum(abs(x-full_cue) < .02 for x in where_full) < 4:
            raise ValueError("The full control did not corroborate this source.")
        a = band(exact_window(src, args.window_start, args.duration), 180, 900)
        b = band(exact_window(full, args.window_start-full_cue, args.duration), 180, 900)
        gain = np.dot(a,b)/np.dot(a,a)
        if gain <= 0:
            raise ValueError("Invalid playback gain")
        print("full control", round(full_cue, 4), "median correlation", round(float(np.median(score_full)), 3),
              "capture gain dB", round(20*np.log10(gain), 2))
    print("solo", round(cue, 4), "median correlation", round(float(np.median(score)), 3))
    print("bands dBFS; Stem.fm gain corrected only when a matching full control is provided")
    print("source", bands(exact_window(src, args.window_start, args.duration)))
    print("Stem.fm solo", bands(exact_window(solo, args.window_start-cue, args.duration)/gain))
    print("Waveyard bass", bands(exact_window(waveyard, args.window_start-args.waveyard_cue, args.duration)))


if __name__ == "__main__":
    main()
