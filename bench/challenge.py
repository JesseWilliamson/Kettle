import json,random
key=json.load(open('key.json'))
ids=[i for i,k in enumerate(key) if k['type']=='abs']+[i for i,k in enumerate(key) if i>=40 and k['type']!='abs'][:30]
random.Random(502).shuffle(ids)
for mode in ['before','focused']:
 data=list(map(json.loads,open(mode+'.jsonl')))
 with open(mode+'-extra.jsonl','w') as f:
  for j,i in enumerate(ids):
   print(json.dumps(dict(data[i],i=j)),file=f)
json.dump(ids,open('ids.json','w'))
