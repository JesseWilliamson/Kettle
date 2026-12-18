import json,random
from pathlib import Path
def read(s):return json.loads(Path(s).read_text())
keys=read('key.json')
ids=read('ids.json')
questions=[json.loads(s)['q'] for s in Path('before-extra.jsonl').read_text().splitlines()]
arms=[read('extra'+x+'.json')for x in 'BD']
assert all(len(a)==60 for a in arms)
rand=random.Random(218)
rows=[]
for i,j in enumerate(ids):
 k=keys[j]
 choices=list(dict.fromkeys(a[i] for a in arms))
 rand.shuffle(choices)
 rows.append(dict(i=i,question=questions[i],reference=k['answer'] if k['type']!='abs' else 'unknown',kind=k['type'],answers=choices))
Path('blind2.jsonl').write_text('\n'.join(map(json.dumps,rows)))
