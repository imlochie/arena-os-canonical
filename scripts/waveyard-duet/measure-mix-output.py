"""Read-only loudness/true-peak measurements of already authorized captures."""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess

def capture_metrics(path):
    result = subprocess.run([
        'ffmpeg', '-hide_banner', '-nostdin', '-nostats', '-i', str(path),
        '-map', '0:a:0', '-vn', '-af',
        'asetpts=N/SR/TB,loudnorm=I=-16:TP=-1:LRA=11:print_format=json',
        '-f', 'null', '-'
    ], capture_output=True, text=True, check=True)
    block = re.search(r'\{\s*"input_i".*?\}', result.stderr, re.S)
    if not block:
        raise RuntimeError(f'No audio measurement for {path.name}')
    measured = json.loads(block[0])
    def number(name):
        x = float(measured[name])
        return x if math.isfinite(x) else None
    return {
        'file': path.name,
        'integrated_lufs': number('input_i'),
        'true_peak_dbtp': number('input_tp'),
        'loudness_range_lu': number('input_lra'),
    }

if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('files', nargs='+', type=Path)
    files = ap.parse_args().files
    print(json.dumps([capture_metrics(p) for p in files], indent=2))
