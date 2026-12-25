"""Build a static cosine neighbourhood from Stanford GloVe 6B 50d (PDDL).
Download glove-wiki-gigaword-50.gz via gensim-data. Run from the Fillament root.
"""
import gzip,re,sys,numpy as np,hashlib,json
assert hashlib.md5(open(sys.argv[1],'rb').read()).hexdigest()=='c289bc5d7f2f02c6dc9f2f9b67641813'
words=[];vectors=[]
with gzip.open(sys.argv[1],'rt') as f:
 next(f)
 for line in f:
  w,v=line.split(' ',1)
  if not re.fullmatch('[a-z]{3,}',w):continue
  words.append(w);vectors.append(np.fromstring(v,sep=' ',dtype='float32'))
  if len(words)==32000:break
X=np.stack(vectors)
X-=X.mean(axis=0)
X/=np.linalg.norm(X,axis=1,keepdims=True)
rows=[]
for i in range(0,len(X),256):
 sims=X[i:i+256]@X.T
 for j,idx in enumerate(np.argpartition(-sims,7,axis=1)[:,:7]):
  entries=[words[k] for k in sorted(idx,key=lambda k:-sims[j,k]) if k!=i+j and sims[j,k]>=.705]
  if entries:rows.append(' '.join([words[i+j]]+entries[:5]))
open('neighbours.mjs','w').write('// Stanford GloVe 6B, PDDL. Derived by bench/neighbours.py.\nexport default '+json.dumps('\n'.join(rows))+';\n')
print(len(rows))
