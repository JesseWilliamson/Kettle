exec(open('blind2.py').read())
scores=read('scores2.json')
results=[dict(id=keys[ids[i]]['id'],type=r['kind'],scores=[scores[i][r['answers'].index(a[i])] for a in arms]) for i,r in enumerate(rows)]
Path('challenge.json').write_text(json.dumps(results))
