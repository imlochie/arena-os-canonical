"""Regression tests for the layered browser capture gate (stdlib only)."""
from array import array
import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location(
    "verify_layered_capture", Path(__file__).with_name("verify-layered-capture.py")
)
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


class CaptureChecks(unittest.TestCase):
    def fixture(self, *, empty_fill=False, second_voice=False, restored=True, clipped=False, brief_voice=False):
        rate = 8000
        capture = {
            "start": 0,
            "obs": {
                "rate": rate, "began": 0,
                "traces": [["d", 0, True], ["b", 1, True], ["v", 2, True]],
                "donors": [{"time": .2, "when": 3.8, "context": 3}],
            },
            "before": [
                {"stemType": "drums", "id": "d"},
                {"stemType": "bass", "id": "b"},
                {"stemType": "vocals", "atSeconds": 1, "id": "v"},
            ],
            "after": [{"stemType": "drums", "id": "d"}, {"stemType": "vocals", "id": "v"}],
            "changes": [{"method": "DELETE", "status": 200 if restored else 500}],
        }
        data = array("f")
        for i in range(6 * rate):
            sound = .07 if i % 24 < 12 else -.07
            drums = sound if 1.25 <= i / rate < 1.5 and not empty_fill else 0
            mix = 1 if clipped and 1.25 <= i / rate < 2.5 else sound
            voice = sound if not brief_voice or 1.25 <= i / rate < 1.45 else 0
            data.extend([mix, mix, 0, 0, sound if second_voice else 0, drums, sound, voice, sound])
        return checker.verify(capture, data, (1.25, 5.75), [(1.25, 1.5)], [(1.5, 2.25)], True)

    def test_reference_clock_uses_frame_stamps_and_the_immediate_donor_not_the_vocal(self):
        def make(context):
            return {"start": 58.5, "obs": {"rate": 8000, "frames": [4000, 4800, 5600], "donors": [
                {"time": 58.51, "when": 0, "context": context},
                {"time": 67.9, "when": 9, "context": 8},
            ]}}
        reference = make(.5)
        candidate = make(.85)
        self.assertAlmostEqual(checker.relative_capture_correction(candidate, reference), -.35)
        candidate["obs"]["frames"][2] += 1
        with self.assertRaises(ValueError):
            checker.relative_capture_correction(candidate, reference)

    def test_expected_fill_rest_and_restore_are_observed(self):
        result = self.fixture()
        self.assertTrue(result["technical_pass"], result["errors"])
        self.assertEqual(result["listening_verdict"], "not measured")

    def test_a_brief_vocal_tick_is_not_a_sustained_phrase(self):
        result = self.fixture(brief_voice=True)
        self.assertFalse(result["technical_pass"])
        self.assertIn("Routed vocal was not sustained through the chosen phrase", result["errors"])

    def test_checked_failures_cannot_be_hidden_by_a_correct_handoff(self):
        result = self.fixture(empty_fill=True, second_voice=True, restored=False, clipped=True)
        self.assertEqual(result["handoff_error_ms"], 0)
        self.assertFalse(result["technical_pass"])
        self.assertEqual(len(result["errors"]), 5)
        self.assertIn("Routed drums were missing over a phrase not annotated as a drum rest", result["errors"])


if __name__ == "__main__":
    unittest.main()
