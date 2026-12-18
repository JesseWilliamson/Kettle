import json,sys,hashlib
from pathlib import Path
source=Path(sys.argv[1])
dest=Path(sys.argv[2])
seen={r['id'] for r in json.load(open('bench/scores-final.json'))}
data=json.load(open(source/'lme.json'))
eligible=[r for r in data if r['question_id'] not in seen and r['question_type'] in ['multi-session','temporal-reasoning','knowledge-update']]
eligible.sort(key=lambda q:hashlib.sha256(('kettle-loop-1/'+q['question_id']).encode()).hexdigest())
key=[]
for i,r in enumerate(eligible[:12]):
 vault={f'Session {j:04}.md':date+'\n'+'\n'.join(t['role']+': '+t['content'] for t in turns) for j,(date,turns) in enumerate(zip(r['haystack_dates'],r['haystack_sessions']))}
 key.append(dict(id=r['question_id'],question=r['question'],kind=r['question_type'],answer=r['answer']))
 (dest/f'case{i}.json').write_text(json.dumps(dict(date=r['question_date'][:10].replace('/','-'),vault=vault,q=r['question'])))
(dest/'key.json').write_text(json.dumps(key))
