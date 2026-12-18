exec(open('packets.py').read())
answers=dict(zip(map(tuple,pairs),r('newanswers'),strict=True))
prev=r('readerD')+r('extraD')
old=dict(zip(ids,prev))
allrows=[]
random.seed(52)
for i in sorted(set(changed+prefs)):
 x=old.get(i,answers.get(('O',i),answers['F',i]))
 y=answers['F',i]
 choices=list(dict.fromkeys([x,y]))
 random.shuffle(choices)
 allrows.append(dict(question=a[i]['q'],reference=key[i]['answer'] if key[i]['type']!='abs' else 'unknown',answers=choices,kind=key[i]['type']))
Path('judge3.jsonl').write_text('\n'.join(map(json.dumps,allrows)))
