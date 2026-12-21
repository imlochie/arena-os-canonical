"""Profile an authorized local stereo render without changing or uploading it."""
import argparse
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from scipy import signal

RATE = 22050
FLOOR = 1e-12


def power_db(power):
    return round(10 * math.log10(max(FLOOR, float(power))), 2)


def levels(stereo):
    power = np.mean(stereo ** 2, dtype=np.float64)
    mid_power = np.mean(((stereo[:, 0] + stereo[:, 1]) * 0.5) ** 2, dtype=np.float64)
    return dict(rms_dbfs=power_db(power),
                mono_delta_db=None if power < 1e-8 else power_db(mid_power / power))


def profile(stereo, window_seconds):
    bass = signal.sosfilt(signal.butter(4, [45, 140], fs=RATE, btype="bandpass",
                                         output="sos"), stereo, axis=0)
    step = round(window_seconds * RATE)
    windows = []
    for i in range(0, len(stereo), step):
        end = min(i + step, len(stereo))
        windows.append(dict(start_seconds=round(i / RATE, 3),
                            end_seconds=round(end / RATE, 3),
                            full=levels(stereo[i:end]), bass_45_140_hz=levels(bass[i:end])))
    return windows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("media", type=Path)
    parser.add_argument("--window", type=float, default=15, help="Window length in seconds")
    args = parser.parse_args()
    if not math.isfinite(args.window) or not 0.25 <= args.window <= 60:
        parser.error("--window must be between 0.25 and 60 seconds")
    if not args.media.is_file():
        parser.error("provide an existing local file")
    source = str(args.media.resolve())
    channels = subprocess.check_output(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
         "stream=channels", "-of", "csv=p=0", source], text=True).strip()
    if channels != "2":
        parser.error("the first audio stream must have exactly two channels")
    data = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", source, "-map", "0:a:0",
         "-ar", str(RATE), "-f", "f32le", "-"])
    stereo = np.frombuffer(data, dtype="<f4").reshape(-1, 2)
    if not len(stereo) or not np.isfinite(stereo).all():
        parser.error("decoded audio is empty or invalid")
    print(json.dumps(dict(window_seconds=args.window, windows=profile(stereo, args.window)),
                     indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
