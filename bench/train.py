"""Fit pairwise logistic ranking on unrelated SQuAD articles, hold out 1/5 by article."""
import sys,numpy as np,json
from sklearn.linear_model import LogisticRegression
x=np.loadtxt(sys.argv[1],delimiter=',')
train=x[x[:,0]%5!=0,1:]
test=x[x[:,0]%5==0,1:]
model=LogisticRegression(C=.1,fit_intercept=False,max_iter=500)
model.fit(np.vstack([train,-train]),np.repeat([1,0],len(train)))
coef=model.coef_[0]
print('pairs',len(train),len(test),'accuracy',np.mean(test@coef>0),'dense',np.mean(test[:,0]>0),'overlap',np.mean(test[:,1]>0))
print(coef)
open('pairwise.mjs','w').write('// SQuAD v1.1 training articles. Regenerate with bench/train.py.\nexport default '+json.dumps(coef.tolist())+';\n')
