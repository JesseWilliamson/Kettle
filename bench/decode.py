exec(open('blind.py').read())
scores=read('scores.json')
results=[{**read("key.json")[i],"scores":[scores[i][r["answers"].index(a[i])]for a in arms]} for i,r in enumerate(rows)]
for r in results:del r['answer']
from collections import Counter
print(Counter(r['type'] for r in results))
for key in ['all',*sorted({r['type'] for r in results})]:
 sub=[r for r in results if key=='all'or key==r['type']]
 print(key,len(sub),[sum(x) for x in zip(*(r['scores'] for r in sub))])
print(Counter((r['scores'][1],r['scores'][3])for r in results))
Path('generative.json').write_text(json.dumps(results))
