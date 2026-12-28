import unittest,numpy as np
from scipy.signal import resample_poly
import mapped as m,real_input as r
class Checks(unittest.TestCase):
 def test_linear_unchanged(self):
  for sr in (44100,48000):
   x=m.harmonic(sr,161);out=resample_poly(x,1,2)
   p=r.validate_map([[0,0],[len(out)/sr,len(x)/sr]],len(x)/sr,len(out)/sr)
   self.assertEqual(r.eval_channel(x,out,sr,p,.2,0),m.plateau(x,out,sr,2,0))
   self.assertEqual(r.eval_channel(x,out,sr,p,.2,12)['s'],0)
 def test_map_coverage_and_knot(self):
  x=m.harmonic(44100,161);p=r.validate_map([[0,0],[.4,.4],[1,1.2]],2.8,2.8)
  a=r.eval_channel(x,x,44100,p,.2,0)
  self.assertIsNone(a['s']);self.assertIn('map_knot_inside_window',[v[1] for v in a['windows']]);self.assertIn('map_uncovered',[v[1] for v in a['windows']])
 def test_flat_invalid(self):
  with self.assertRaises(ValueError):r.validate_map([[0,.8],[2,.8]],2.8,2.8)
 def test_outside_invalid(self):
  with self.assertRaises(ValueError):r.validate_map([[0,0],[3,3]],2.8,2.8)
 def test_relative_shift(self):
  sr=48000;x=m.harmonic(sr,161);p=r.validate_map([[0,0],[2.8,2.8]],2.8,2.8)
  self.assertEqual(r.eval_channel(x,x,sr,p,.2,0)['s'],0)
  y=np.random.default_rng(111).normal(0,.1,len(x))
  self.assertIsNone(r.eval_channel(x,y,sr,p,.2,0)['s'])
if __name__=='__main__':unittest.main()
