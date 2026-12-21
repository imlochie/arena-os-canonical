"""Verify routing and continuity in a private, real-song browser capture.

This is an engineering gate, not a listening score. It reads the layered
runner's nine interleaved float32 tracks: stereo mix; original drums, bass,
voice; routed drums, bass, voice; and the other backing. Choose the phrase
and any expected rest/fill windows from source evidence, not the output.
Captures declaring 11 lanes append isolated original and routed Instruments;
a four-role result requires both, not just the aggregate backing channel.
"""
import argparse
from array import array
import json
import math
from pathlib import Path
import sys

LANES = 9
MAX_CAPTURE_BYTES = 160 * 1024 * 1024
ROLES = {"drums", "bass", "vocals"}
INSTRUMENT_LANES = 11
ROUTED_LANES = {"drums": 5, "bass": 6, "vocals": 7, "instruments": 10}


def capture_lane_count(capture):
    lanes = capture.get("lanes", LANES)
    if type(lanes) is not int or lanes not in (LANES, INSTRUMENT_LANES):
        raise ValueError("Capture must declare nine or eleven audio lanes")
    return lanes


def parse_interval(value):
    try:
        start, end = map(float, value.split(":"))
        if math.isfinite(start) and math.isfinite(end) and 0 <= start < end:
            return start, end
    except ValueError:
        pass
    raise argparse.ArgumentTypeError("Use increasing source times, in seconds: START:END")


def parse_level_window(value):
    try:
        role, start, end, low, high = value.split(":")
        if role not in ROUTED_LANES:
            raise ValueError(role)
        interval = parse_interval(f"{start}:{end}")
        low, high = float(low), float(high)
        if not -140 <= low <= high <= 0:
            raise ValueError("bounds")
        return role, interval, low, high
    except (ValueError, argparse.ArgumentTypeError):
        raise argparse.ArgumentTypeError(
            "Use ROLE:START:END:MIN_DBFS:MAX_DBFS, with bounds between -140 and 0."
        ) from None


def audio_clock_origin(capture):
    """Lead position of the first recorded sample, relative to a native start."""
    obs = capture["obs"]
    rate = obs["rate"]
    frames = obs["frames"][:3]
    if not isinstance(rate, int) or not 8000 <= rate <= 192000 or len(frames) < 3:
        raise ValueError("Missing frame stamps for clock comparison")
    if not all(isinstance(frame, int) and frame >= 0 for frame in frames):
        raise ValueError("Invalid capture frame stamps")
    stride = frames[1] - frames[0]
    if not 0 < stride <= rate or frames[2] - frames[1] != stride or frames[0] < stride:
        raise ValueError("The capture does not start with contiguous audio blocks")
    start = next((d for d in obs["donors"] if d["when"] == 0), None)
    if not start or not all(math.isfinite(start[k]) for k in ("context", "time")) or \
            abs(start["time"] - capture["start"]) > .25:
        raise ValueError("No immediate donor start at the declared lead cue")
    return (frames[0] - stride) / rate - start["context"] + start["time"]


def relative_capture_correction(capture, reference):
    """Map a second recorder origin to the reference annotations, not its waveform."""
    if not math.isfinite(capture["start"] - reference["start"]) or abs(capture["start"] - reference["start"]) > .01:
        raise ValueError("Clock comparison requires the same declared lead cue")
    correction = audio_clock_origin(capture) - audio_clock_origin(reference)
    if abs(correction) > 2:
        raise ValueError("Recorder-origin shift exceeds two seconds; repeat the capture")
    return correction


def verify(capture, samples, phrase, fills, rests, restore_required, reference=None, expected_levels=()):
    obs = capture["obs"]
    rate, began = obs["rate"], obs["began"]
    correction = relative_capture_correction(capture, reference) if reference is not None else 0
    lanes = capture_lane_count(capture)
    instruments = lanes == INSTRUMENT_LANES
    roles = ROLES | {"other"} if instruments else ROLES
    if instruments:
        if reference is not None:
            raise ValueError("Eleven-lane captures use their own native clock; omit --clock-reference")
        correction = audio_clock_origin(capture) - began
    began += correction
    if not isinstance(rate, int) or not 8000 <= rate <= 192000 or not math.isfinite(began):
        raise ValueError("Missing or invalid capture clock")
    if not samples or len(samples) % lanes:
        raise ValueError("Capture does not contain its declared number of complete audio lanes")

    def bounds(interval):
        left, right = (round((value - began) * rate) for value in interval)
        if not 0 <= left < right <= len(samples) // lanes:
            raise ValueError(f"Capture is missing the full interval {interval}")
        return left * lanes, right * lanes

    def lane(interval, channel):
        left, right = bounds(interval)
        return samples[left + channel:right:lanes]

    def dbfs(interval, channel):
        values = lane(interval, channel)
        return round(10 * math.log10(max(1e-14, math.fsum(x * x for x in values) / len(values))), 2)

    def active_fraction(interval, channel):
        values = lane(interval, channel)
        hop = round(rate / 10)
        count = len(values) // hop
        if count == 0:
            return 0.0
        return round(sum(
            math.fsum(x * x for x in values[i * hop:(i + 1) * hop]) / hop > 10 ** (-45 / 10)
            for i in range(count)
        ) / count, 3)

    def peak(interval):
        return max(max(map(abs, lane(interval, c))) for c in (0, 1))

    errors = []
    if phrase[1] - phrase[0] < 4:
        errors.append("Choose at least four seconds of a sustained musical phrase")
    before = {row["stemType"]: row for row in capture["before"]}
    if before.keys() != roles or len(capture["before"]) != len(roles):
        errors.append("Expected exactly one saved choice for each measured role")
    if {index for _, index, routed in obs["traces"] if routed and index >= 0} != set(range(len(roles))):
        errors.append("Audio recorder is missing an original or routed lane")
    voice = before.get("vocals")
    handoff_error_ms = None
    if voice:
        anchor = voice["atSeconds"]
        if phrase[0] < anchor + .1:
            errors.append("Choose the sustained phrase after the saved vocal handoff")
        scheduled = [
            (d["time"] + d["when"] - d["context"] - anchor) * 1000
            for d in obs["donors"] if d["when"] > 0
        ]
        if scheduled:
            handoff_error_ms = round(min(scheduled, key=abs), 2)
        if handoff_error_ms is None or abs(handoff_error_ms) > 140:
            errors.append("No scheduled vocal replacement near the saved handoff")
    if not all(math.isfinite(x) for x in samples):
        raise ValueError("Nonfinite audio sample in capture")
    measured = {
        "interval": phrase,
        "sample_peak": round(peak(phrase), 6),
        "original_vocal_dbfs": dbfs(phrase, 4),
        "routed_vocal_dbfs": dbfs(phrase, 7),
        "routed_bass_dbfs": dbfs(phrase, 6),
        "routed_drums_dbfs": dbfs(phrase, 5),
        "routed_vocal_active_fraction": active_fraction(phrase, 7),
        "routed_bass_active_fraction": active_fraction(phrase, 6),
    }
    if measured["sample_peak"] >= .999:
        errors.append("Stereo output touched full scale during the chosen phrase")
    if measured["routed_vocal_dbfs"] < -45 or measured["routed_vocal_active_fraction"] < .25:
        errors.append("Routed vocal was not sustained through the chosen phrase")
    if measured["original_vocal_dbfs"] > measured["routed_vocal_dbfs"] - 20:
        errors.append("Original vocal was not at least 20 dB below the routed vocal")
    if measured["routed_bass_dbfs"] < -45 or measured["routed_bass_active_fraction"] < .20:
        errors.append("Routed bass was not sustained through the chosen phrase")
    if measured["routed_drums_dbfs"] < -45 and not any(
        start <= phrase[0] and end >= phrase[1] for start, end in rests
    ):
        errors.append("Routed drums were missing over a phrase not annotated as a drum rest")
    if instruments:
        measured["original_instruments_dbfs"] = dbfs(phrase, 9)
        measured["routed_instruments_dbfs"] = dbfs(phrase, 10)
        measured["routed_instruments_active_fraction"] = active_fraction(phrase, 10)
        if measured["routed_instruments_dbfs"] < -45 or measured["routed_instruments_active_fraction"] < .25:
            errors.append("Routed Instruments were not sustained through the chosen phrase")
        if measured["original_instruments_dbfs"] > measured["routed_instruments_dbfs"] - 20:
            errors.append("Original Instruments were not at least 20 dB below the routed Instruments")
    filled = [{"interval": w, "dbfs": dbfs(w, 5)} for w in fills]
    quiet = [{"interval": w, "dbfs": dbfs(w, 5)} for w in rests]
    if any(w["dbfs"] < -40 for w in filled):
        errors.append("An expected active drum window was effectively missing")
    if any(w["dbfs"] > -52 for w in quiet):
        errors.append("The donor filled an expected drum rest")
    level_windows = []
    for role, interval, low, high in expected_levels:
        channel = ROUTED_LANES[role]
        route = before.get("other" if role == "instruments" else role)
        if channel >= lanes or route is None:
            raise ValueError(f"Expected level window needs an isolated routed {role} lane")
        anchor = route.get("atSeconds", capture["start"])
        if interval[0] < anchor or interval[1] > capture.get("restore", math.inf):
            raise ValueError(f"Expected {role} window must be after its saved cue and before Restore")
        measured_db = dbfs(interval, channel)
        ok = low <= measured_db <= high
        if not ok:
            errors.append(f"Expected {role} at {interval[0]:g}-{interval[1]:g} s: "
                          f"{measured_db:g} dBFS outside {low:g} to {high:g} dBFS")
        level_windows.append({"role": role, "interval": interval, "min_dbfs": low,
                              "max_dbfs": high, "dbfs": measured_db, "pass": ok})
    after = {row["stemType"]: row for row in capture["after"]}
    keep = roles - {"bass"}
    saved_fields = ("id", "toTrackId", "toStemAssetId", "atSeconds", "donorEntryOffsetMs", "passageShift")
    preserved = len(capture["after"]) == len(keep) and after.keys() == keep and all(
        before.get(role, {}).get("id") and
        all(before[role].get(field) == row.get(field) for field in saved_fields)
        for role, row in after.items()
    )
    confirmed = any(step["method"] == "DELETE" and step["status"] == 200 for step in capture["changes"])
    if restore_required and not (confirmed and preserved):
        errors.append("Bass Restore did not persist without changing the other stem choices")
    return {
        "technical_pass": not errors,
        "listening_verdict": "not measured",
        "capture_base_commit": capture.get("build", {}).get("head"),
        "start_seconds": capture["start"],
        "handoff_error_ms": handoff_error_ms,
        "recorder_origin_correction_ms": round(correction * 1000, 3),
        "phrase": measured,
        "drum_fills": filled,
        "drum_rests": quiet,
        "expected_role_windows": level_windows,
        "restore_preserved_other_choices": confirmed and preserved,
        "errors": errors,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture_json", type=Path)
    parser.add_argument("pcm", type=Path)
    parser.add_argument("--phrase", required=True, type=parse_interval)
    parser.add_argument("--drum-fill", action="append", default=[], type=parse_interval)
    parser.add_argument("--drum-rest", action="append", default=[], type=parse_interval)
    parser.add_argument("--require-restore", action="store_true")
    parser.add_argument("--expect-level", action="append", default=[], type=parse_level_window,
                        help="Check one source-annotated routed lane: ROLE:START:END:MIN_DBFS:MAX_DBFS")
    parser.add_argument("--clock-reference", type=Path,
                        help="Capture JSON for the same lead cue used to annotate these windows")
    args = parser.parse_args()
    try:
        capture = json.loads(args.capture_json.read_text(encoding="utf-8"))
        lanes = capture_lane_count(capture)
    except (ValueError, TypeError, AttributeError) as error:
        parser.error(str(error))
    size = args.pcm.stat().st_size
    if size == 0 or size % (4 * lanes) or size > MAX_CAPTURE_BYTES:
        parser.error(f"Expected at most 160 MiB of interleaved little-endian float32 PCM across {lanes} lanes")
    samples = array("f")
    with args.pcm.open("rb") as stream:
        samples.fromfile(stream, size // 4)
    if sys.byteorder != "little":
        samples.byteswap()
    try:
        reference = json.loads(args.clock_reference.read_text(encoding="utf-8")) if args.clock_reference else None
        result = verify(capture, samples, args.phrase,
                        args.drum_fill, args.drum_rest, args.require_restore, reference, args.expect_level)
    except (ValueError, TypeError, KeyError, IndexError) as error:
        parser.error(str(error))
    print(json.dumps(result, indent=2))
    return 0 if result["technical_pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
