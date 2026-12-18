import json,random
from pathlib import Path
def read(s):return json.loads(Path(s).read_text())
questions=[json.loads(s)['q'] for s in Path('closed.jsonl').read_text().splitlines()]
arms=[read('reader'+x+'.json')for x in 'ABCD']
assert all(len(a)==40 for a in arms)
rand=random.Random(218)
rows=[]
for i,k in enumerate(read('key.json')[:40]):
 choices=list(dict.fromkeys(a[i] for a in arms))
 rand.shuffle(choices)
 rows.append(dict(i=i,question=questions[i],reference=k['answer'] if k['type']!='abs' else 'unknown',kind=k['type'],answers=choices))
Path('blind.jsonl').write_text('\n'.join(map(json.dumps,rows)))
