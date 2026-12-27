import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("audit_reference", Path(__file__).with_name("audit-reference.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def rows(offsets, times=range(5, 114, 12), corr=.8):
    return [{"sourceTime":t,"matches":[{"offsetSamples":o+(j%2),"correlation":corr}for o in offsets]} for j,t in enumerate(times)]


class OffsetTest(unittest.TestCase):
    def test_distinct_passes_and_negative_partial_offset(self):
        found=mod.infer_offsets(rows([-30000,200000]),120,11025)
        self.assertEqual(len(found),2)
        self.assertTrue(all(c["verified"] for c in found))
        self.assertLess(found[0]["offsetSamples"],0)

    def test_first_half_fit_without_held_out_is_not_verified(self):
        found=mod.infer_offsets(rows([11000],range(5,56,12)),120,11025)
        self.assertEqual(len(found),1)
        self.assertFalse(found[0]["verified"])

    def test_disconnected_short_hooks_are_not_a_native_clock(self):
        found=mod.infer_offsets(rows([11000],[5,8,12,63,66,70]),120,11025)
        self.assertEqual(found,[])

    def test_weak_matches_never_create_clock(self):
        self.assertEqual(mod.infer_offsets(rows([1],corr=.38),120,11025),[])

if __name__ == "__main__":
    unittest.main()
