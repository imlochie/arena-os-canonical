"""Cross-validated, report-only residual attribution on the same existing banks.
No edits, audio output, stem reconstruction or default gain change.
Regression predicts original mix band-level consistency, not isolated-stem truth."""
import importlib.util, numpy as np, json, zipfile
from scipy.signal import sosfilt,butter
from scipy.optimize import lsq_linear
from pathlib import Path
p=Path(__file__).with_name('reconstruction.py')
spec=importlib.util.spec_from_file_location('recon',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
roles=m.roles
LO=10**(-3/20);HI=10**(3/20)
def stat(src,tracks,sr):
    N=len(src)//sr; G=np.empty((N,4,4));cross=np.empty((N,4));sy=np.empty(N)
    for t in range(N):
        y=src[t*sr:(t+1)*sr].reshape(-1).astype(np.float64)
        X=np.column_stack([a[t*sr:(t+1)*sr].reshape(-1) for a in tracks]).astype(np.float64)
        G[t]=X.T@X;cross[t]=X.T@y;sy[t]=y@y
    return G,cross,sy
def err(G,cross,sy,g):
    return np.maximum(sy-2*cross@g+np.einsum('i,tij,j->t',g,G,g),1e-12)
def fits(G,cross,sy,train):
    gram=G[train].sum(axis=0);c=cross[train].sum(axis=0)
    e=np.sqrt(np.maximum(np.diag(gram),1e-18));norm=gram/e[:,None]/e[None,:];cond=np.linalg.cond(norm)
    ones=np.ones(4);common=np.clip(np.sum(c)/max(1e-18,gram.sum()),LO,HI)
    bass=ones.copy();bass[2]=np.clip(1+(c[2]-gram[2].sum())/max(gram[2,2],1e-18),LO,HI)
    # matrix factorization of unregularized normal equations; no blind residual transfer.
    if cond<100:
        L=np.linalg.cholesky(gram);b=np.linalg.solve(L,c)
        full=lsq_linear(L.T,b,bounds=(LO,HI),method='bvls').x
    else:full=None
    return {'unity':ones,'common':ones*common,'bassOnly':bass,'allRoles':full},cond
def db(x):return 10*np.log10(max(1e-15,float(x)))
def eval_mode(g,G,c,sy,h):
    if g is None:return None
    pred=np.einsum('i,tij,j->t',g,G[h],g)
    err0=err(G[h],c[h],sy[h],np.ones(4));err1=err(G[h],c[h],sy[h],g)
    return {'gainsDb':{r:round(20*np.log10(float(k)),2) for r,k in zip(roles,g)},'residualImprovementDb':round(db(err0.sum()/err1.sum()),3),'holdoutEnergyDeltaDb':round(float(np.median(10*np.log10(np.maximum(pred,1e-15)/np.maximum(sy[h],1e-15)))),3),'worseWindowsFraction':round(float(np.mean(err1>err0*1.01)),3)}
