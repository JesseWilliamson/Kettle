import json,random
from pathlib import Path
r=lambda s:json.load(open(s+'.json'))
key=r('key')
ids=list(range(40))+r('ids')
a,b=[list(map(json.loads,open(m+'.jsonl'))) for m in ['focused','final']]
changed=[i for i in ids if a[i]!=b[i]]
prefs=[i for i,k in enumerate(key) if k['type']=='single-session-preference' and i not in ids]
print(len(changed),len(prefs))
pairs=[('F',i)for i in changed+prefs]+[('O',i)for i in prefs if a[i]!=b[i]]
random.Random(32).shuffle(pairs)
Path('pairmap.json').write_text(json.dumps(pairs))
with open('compare.jsonl','w')as f:
 for j,(m,i) in enumerate(pairs):print(json.dumps(dict((b if m=='F'else a)[i],i=j)),file=f)
print(len(pairs))
