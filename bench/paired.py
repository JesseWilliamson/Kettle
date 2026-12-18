"""Run in the benchmark data directory after reader.mjs final and release."""
from pathlib import Path
import random,json,sys
def get(file):return json.loads(Path(file+'.json').read_text())
key=get('key')
ids=list(range(40))+get('ids')
extra=[i for i,k in enumerate(key) if k['type']=='single-session-preference' and i not in ids]
a,b=[list(map(json.loads,open(f+'.jsonl'))) for f in ['final','release']]
changed=[i for i in ids+extra if a[i]!=b[i]]
print('changed',len(changed))
for m,source in enumerate([a,b]):
 order=changed.copy()
 random.Random(980+m).shuffle(order)
 with open(f'packet{m}.jsonl','w') as f:
  for j,i in enumerate(order):print(json.dumps(dict(source[i],i=j)),file=f)
 if len(sys.argv)>1:
  replies=dict(zip(order,get('answers'+str(m)),strict=True))
  if m==0:old=replies
  else:new=replies
if len(sys.argv)==1:quit()
rng=random.Random(842)
items=[]
for i in changed:
 options=list(dict.fromkeys([old[i],new[i]]))
 rng.shuffle(options)
 k=key[i]
 items.append(dict(question=a[i]['q'],reference=k['answer'] if k['type']!='abs' else 'unknown',kind=k['type'],answers=options))
Path('grade.jsonl').write_text('\n'.join(map(json.dumps,items)))
if len(sys.argv)==2:quit()
grades=get('grades')
assert len(grades)==len(items)
prev={r['id']:r['current'] for r in get('scores-final')}
results=[]
for i in ids+extra:
 k=key[i]
 if i in changed:
  j=changed.index(i)
  left,right=[grades[j][items[j]['answers'].index(t)] for t in (old[i],new[i])]
 else:left=right=prev[k['id']]
 results.append(dict(id=k['id'],category=k['type'],changed=i in changed,extra=i in extra,old=left,new=right))
Path('paired-results.json').write_text(json.dumps(results))
for label,subset in [('answerable',[r for r in results if not r['extra'] and r['category']!='abs']),('all answerable',[r for r in results if r['category']!='abs'])]+[(k,[r for r in results if r['category']==k])for k in sorted(set(r['category'] for r in results))]:
 print(label,len(subset),sum(x['old'] for x in subset),sum(x['new'] for x in subset))
