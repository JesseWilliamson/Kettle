import json,random,re,sys
from pathlib import Path
d=Path(sys.argv[1])
def read(s):return json.loads((d/(s+'.json')).read_text())
rng=random.Random(791)
blind=[]
mapping=[]
for i,key in enumerate(read('key')):
 done=read('done'+str(i))
 choices=[read('control')[i],done['answer']]
 choices=[re.sub(r'\s*\[\d+\]', '',a) for a in choices]
 order=[0,1]
 rng.shuffle(order)
 blind.append(dict(question=key['question'],reference=key['answer'],answers=[choices[j] for j in order]))
 mapping.append(dict(id=key['id'],type=key['kind'],requests=done['calls'],quotes=len(done['citations']),order=order))
(d/'judge.jsonl').write_text('\n'.join(map(json.dumps,blind)))
if (d/'grade.json').exists():
 for row,grades in zip(mapping,read('grade'),strict=True):
  row['control'],row['checked']=[grades[i] for i in row.pop('order')]
 print({k:sum(r[k] for r in mapping) for k in ['control','checked','requests','quotes']})
 Path('bench/loop-results.json').write_text(json.dumps(mapping,indent=2))
