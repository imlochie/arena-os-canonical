import unittest,importlib.util
from pathlib import Path
import numpy as np
p=Path(__file__).with_name("residual-attribution.py")
s=importlib.util.spec_from_file_location('attr',p);a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
class Controls(unittest.TestCase):
 def fixtures(self,gains,seed=31):
  rng=np.random.default_rng(seed);X=rng.normal(0,.1,(12,800,4))
  G=np.einsum('tni,tnj->tij',X,X);y=np.einsum('tni,ti->tn',X,gains)
  c=np.einsum('tni,tn->ti',X,y);sy=np.einsum('tn,tn->t',y,y);train=np.arange(12)%2==0
  return G,c,sy,train
 def test_bass_deficit(self):
  gains=np.ones((12,4));gains[:,2]=1.27;G,c,s,t=self.fixtures(gains)
  f,k=a.fits(G,c,s,t);self.assertLess(k,3)
  self.assertAlmostEqual(f['bassOnly'][2],1.27,places=6)
  np.testing.assert_allclose(f['allRoles'],gains[0],atol=1e-6)
  self.assertGreater(a.eval_mode(f['bassOnly'],G,c,s,~t)['residualImprovementDb'],50)
 def test_not_bass_deficit(self):
  gains=np.ones((12,4));gains[:,1]=1.25;gains[:,3]=1.3
  G,c,s,t=self.fixtures(gains)
  f,k=a.fits(G,c,s,t);self.assertLess(k,3)
  self.assertGreater(a.eval_mode(f['allRoles'],G,c,s,~t)['residualImprovementDb'],50)
  self.assertLess(a.eval_mode(f['bassOnly'],G,c,s,~t)['residualImprovementDb'],.1)
 def test_collinear_abstain(self):
  rng=np.random.default_rng(99);x=rng.normal(0,.1,(12,800,3));X=np.concatenate([x,x[:,:,1:2]],axis=2)
  G=np.einsum('tni,tnj->tij',X,X);y=X.sum(axis=2);c=np.einsum('tni,tn->ti',X,y);sy=np.einsum('tn,tn->t',y,y)
  f,k=a.fits(G,c,sy,np.ones(12,dtype=bool));self.assertGreater(k,100);self.assertIsNone(f['allRoles'])
 def test_heldout_regression_is_visible(self):
  gains=np.ones((12,4));gains[::2,2]=1.3;gains[1::2,2]=.9
  G,c,sy,t=self.fixtures(gains);f,k=a.fits(G,c,sy,t)
  v=a.eval_mode(f['bassOnly'],G,c,sy,~t)
  self.assertLess(v['residualImprovementDb'],0);self.assertEqual(v['worseWindowsFraction'],1)
if __name__=='__main__':unittest.main()
