import json,collections,pathlib,math
base=pathlib.Path(__file__).parent
def get(p):
 return json.loads((base/(p+'.json')).read_text())
def summarize(rows):
 a,b=map(sum,zip(*rows))
 wins=sum(y>x for x,y in rows)
 losses=sum(y<x for x,y in rows)
 print('n',len(rows),'before',a,'after',b,'gains',wins,'losses',losses)
first=[(r['scores'][1],r['scores'][3]) for r in get('generative')]
extra=get('challenge')
pos=[r['scores'] for r in extra if r['type']!='abs']
neg=[r['scores'] for r in extra if r['type']=='abs']
for rows in (first,pos,first+pos,neg,first+pos+neg):
 summarize(rows)
for key,a in get('before-both').items():
 b=get('after-both')[key]
 assert [r['id'] for r in a]==[r['id'] for r in b]
 print(key)
 for k in [5,10]:
  def ok(r):return int(all(0<x<=k for x in r['ranks']))
  summarize([(ok(r),ok(t))for r,t in zip(a,b)])
for m in ['before','after','focused']:
 d=get(m+'-qa')
 print(m, [sum(x)/len(d) for x in zip(*(r['scores'] for r in d))])
