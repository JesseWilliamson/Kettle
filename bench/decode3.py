exec(open('rescore.py').read())
grades=r('scores3')
assert len(grades)==len(allrows)
prevscores=[x['scores'][-1]for x in r('generative')+r('challenge')]
scores=dict(zip(ids,prevscores))
for i in prefs:scores[i]=None
out=[]
for i in scores:
 if i in changed+prefs:
  j=sorted(set(changed+prefs)).index(i)
  row=allrows[j]
  x=old.get(i,answers.get(('O',i),answers['F',i]))
  y=answers['F',i]
  left,right=[grades[j][row['answers'].index(z)] for z in [x,y]]
  if scores[i]!=None and scores[i]!=left:print('judge drift',i,scores[i],left)
 else:left=right=scores[i]
 out.append(dict(id=key[i]['id'],category=key[i]['type'],previous=left,current=right,extra=i in prefs,changed=i in changed or i in prefs and a[i]!=b[i]))
for label,subset in [('answerable',[r for r in out if not r['extra'] and r['category']!='abs']),('extra',[r for r in out if r['extra']])]+[(k,[r for r in out if r['category']==k])for k in sorted(set(r['category'] for r in out))]:
 print(label,len(subset),sum(x['previous'] for x in subset),sum(x['current'] for x in subset))
Path('scores-final.json').write_text(json.dumps(out))
