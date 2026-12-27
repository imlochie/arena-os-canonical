"""Generate and check a portable synthetic 11-lane Instruments Fit A/B.

Python standard library only. All annotations use lead/audio-clock seconds; WAV-like
raw float32 captures are generated in the output folder and are never committed.
"""
import argparse
import json
import math
import struct
from pathlib import Path

RATE = 8000
LANES = 11
DURATION = 12.0
ACTIVE = (2.0, 8.0)
SHARED_BREAK = (8.0, 10.0)


def _on(t, interval):
    return interval[0] <= t < interval[1]


def make_capture(path, take, defect=None, clock_origin=0.0):
    """Create PCM + metadata. `clock_origin` is the lead time of file sample zero."""
    count = round(RATE * (DURATION + clock_origin))
    out = bytearray()
    for i in range(count):
        t = i / RATE + clock_origin
        active = _on(t, ACTIVE)
        broken = _on(t, SHARED_BREAK)
        routed_instruments = take == "after" and active
        # Defect options make the negative controls reproducible.
        if defect == "break-fill" and take == "after" and broken:
            routed_instruments = True
        values = [0.0] * LANES
        values[0] = values[1] = 0.12 * math.sin(2 * math.pi * 220 * t) if active else 0.0
        values[2] = values[3] = 0.12 * math.sin(2 * math.pi * 90 * t) if active else 0.0
        values[4] = 0.08 * math.sin(2 * math.pi * 440 * t) if active else 0.0
        values[5] = 0.08 * math.sin(2 * math.pi * 130 * t) if active else 0.0
        bass = 0.09 * math.sin(2 * math.pi * 65 * t) if active else 0.0
        if defect == "other-layer-drop" and take == "after" and _on(t, (4.0, 6.0)):
            values[5] = 0.0
        values[6] = bass
        values[7] = values[4]
        values[8] = 0.0
        values[9] = values[3]
        values[10] = 0.1 * math.sin(2 * math.pi * 330 * t) if routed_instruments else 0.0
        out.extend(struct.pack("<11f", *values))
    path.write_bytes(out)
    bass_choice = "bass-source-constant"
    if defect == "bass-choice" and take == "after":
        bass_choice = "different-bass-source"
    bass_offset = 12000 + (500 if defect == "bass-offset" and take == "after" else 0)
    bass_pitch = -1 if defect == "bass-pitch" and take == "after" else -2
    capture = {
        "lanes": LANES, "start": 0.0, "restore": DURATION,
        "before": [
            {"stemType": "bass", "sourceId": bass_choice, "atSeconds": 0.0,
             "donorEntryOffsetMs": bass_offset, "pitchSemitones": bass_pitch},
            {"stemType": "instruments", "sourceId": "instrument-source", "atSeconds": 0.0,
             "donorEntryOffsetMs": 5000 if take == "after" else 9000, "passageShift": 0},
        ],
        "obs": {"rate": RATE, "began": 0.0, "frames": [512 + round(clock_origin * RATE), 1024 + round(clock_origin * RATE), 1536 + round(clock_origin * RATE)],
                "donors": [{"when": 0, "context": 0.0, "time": 0.0}],
                "traces": [[0, i, i >= 5] for i in range(LANES)]},
    }
    meta = path.with_suffix(".json")
    meta.write_text(json.dumps(capture, indent=2), encoding="utf-8")
    return meta


def check(before_meta, before_pcm, after_meta, after_pcm):
    """Raise actionable per-layer/time diagnostics; return a compact pass report."""
    from importlib.util import module_from_spec, spec_from_file_location
    spec = spec_from_file_location("layered_capture", Path(__file__).with_name("verify-layered-capture.py"))
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    a, b = (json.loads(p.read_text(encoding="utf-8")) for p in (before_meta, after_meta))
    if abs(a["start"] - b["start"]) > .01:
        raise ValueError("lead cue mismatch: before 0.000-12.000 s, after 0.000-12.000 s")
    if a["obs"]["rate"] != b["obs"]["rate"]:
        raise ValueError("audio clock sample rate differs between takes")
    def by_role(c):
        return {row["stemType"]: row for row in c["before"]}
    ar, br = by_role(a), by_role(b)
    bass_fields = ("sourceId", "donorEntryOffsetMs", "atSeconds", "pitchSemitones")
    changed_bass = [field for field in bass_fields if ar.get("bass", {}).get(field) != br.get("bass", {}).get(field)]
    if changed_bass:
        raise ValueError(f"bass choice/placement changed ({', '.join(changed_bass)}) over lead 0.000-12.000 s")
    def lanes(meta, pcm):
        raw = pcm.read_bytes()
        if len(raw) % (4 * LANES):
            raise ValueError("invalid 11-lane PCM capture")
        values = struct.iter_unpack("<11f", raw)
        return list(values)
    aa, bb = lanes(a, before_pcm), lanes(b, after_pcm)
    a_origin, b_origin = module.audio_clock_origin(a), module.audio_clock_origin(b)
    def rms(samples, channel, start, end, origin):
        # PCM index is derived from worklet/audio-clock origin, never assumed to
        # be the file's sample zero or capture-start annotation.
        lo, hi = round((start - origin) * RATE), round((end - origin) * RATE)
        if lo < 0 or hi > len(samples):
            raise ValueError(f"audio clock capture misses lead {start:.1f}-{end:.1f} s")
        return math.sqrt(sum(row[channel] ** 2 for row in samples[lo:hi]) / max(1, hi - lo))
    errors = []
    # Change must be a real recovery in the annotated active window.
    old, new = rms(aa, 10, *ACTIVE, a_origin), rms(bb, 10, *ACTIVE, b_origin)
    if old > .003 or new < .03:
        errors.append(f"Instruments not recovered over lead {ACTIVE[0]:.1f}-{ACTIVE[1]:.1f} s (before RMS {old:.4f}, after {new:.4f})")
    fill = rms(bb, 10, *SHARED_BREAK, b_origin)
    if fill > .003:
        errors.append(f"Instruments fills intentional shared break over lead {SHARED_BREAK[0]:.1f}-{SHARED_BREAK[1]:.1f} s (RMS {fill:.4f})")
    # Every non-target routed lane stays present and materially unchanged in active subwindows.
    for role, channel in (("drums", 5), ("bass", 6), ("vocals", 7)):
        for start, end in ((2.0, 4.0), (4.0, 6.0), (6.0, 8.0)):
            x, y = rms(aa, channel, start, end, a_origin), rms(bb, channel, start, end, b_origin)
            if y < .02 or abs(x - y) > .002:
                errors.append(f"{role} layer changed/dropped over lead {start:.1f}-{end:.1f} s (before RMS {x:.4f}, after {y:.4f})")
    if errors:
        raise ValueError("; ".join(errors))
    return {"pass": True, "lead_cue_s": 0.0,
            "audio_clock_origins_s": [module.audio_clock_origin(a), module.audio_clock_origin(b)],
            "bass_choice": ar["bass"]["sourceId"], "instruments_before_rms": round(old, 6),
            "instruments_after_active_rms": round(new, 6), "instruments_shared_break_rms": round(fill, 6)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    gen = sub.add_parser("generate")
    gen.add_argument("output", type=Path)
    gen.add_argument("--defect", choices=("break-fill", "other-layer-drop", "bass-choice"))
    checkp = sub.add_parser("check")
    for arg in ("before_meta", "before_pcm", "after_meta", "after_pcm"):
        checkp.add_argument(arg, type=Path)
    args = p.parse_args()
    if args.command == "generate":
        args.output.mkdir(parents=True, exist_ok=True)
        defect = args.defect
        am = make_capture(args.output / "before.pcm", "before")
        bm = make_capture(args.output / "after.pcm", "after", defect)
        print(json.dumps({"before": str(am), "after": str(bm), "defect": defect}, indent=2))
    else:
        print(json.dumps(check(args.before_meta, args.before_pcm, args.after_meta, args.after_pcm), indent=2))


if __name__ == "__main__":
    main()
