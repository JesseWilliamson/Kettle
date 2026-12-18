"""One fixed CPU reader. Never expose labels to inference."""
import collections, json, pathlib, re, string, sys, time
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
root=pathlib.Path(sys.argv[1])
mode=sys.argv[2]
opt=ort.SessionOptions()
opt.intra_op_num_threads=3
s=ort.InferenceSession(str(root/'model_quantized.onnx'),opt,providers=['CPUExecutionProvider'])
tok=Tokenizer.from_file(str(root/'tokenizer.json'))
tok.enable_truncation(max_length=256,strategy="only_second")
def answer(row):
    best=-float('inf')
    result="unknown"
    for passage in row['contexts']:
        enc=tok.encode(row['q'],passage)
        starts, ends=s.run(None,dict(input_ids=np.array([enc.ids],dtype=np.int64),attention_mask=np.array([enc.attention_mask],dtype=np.int64)))
        lo=enc.sequence_ids.index(1)
        for a in range(lo,len(enc.ids)-1):
            b=a+int(ends[0,a:min(len(enc.ids)-1,a+24)].argmax())
            score=starts[0,a]+ends[0,b]-starts[0,0]-ends[0,0]
            if score>best:
                best=score
                result=passage[enc.offsets[a][0]:enc.offsets[b][1]]
    return result
def norm(v):
    return re.sub(r'\b(a|an|the)\b',' ',str(v).lower().translate(str.maketrans('','',string.punctuation))).split()
def score(a,b):
    x,y=norm(a),norm(b)
    common=sum((collections.Counter(x)&collections.Counter(y)).values())
    return [int(x==y),2*common/max(1,len(x)+len(y))]
out=[]
start=time.time()
for i,line in enumerate((root/(mode+'.jsonl')).read_text().splitlines()):
    out.append(answer(json.loads(line)))
    if i%50==0:print(i,round(time.time()-start,2),flush=True)
(root/(mode+'-answers.json')).write_text(json.dumps(out))
keys=json.loads((root/'key.json').read_text())
rows=[dict(id=k['id'],kind=k['type'],scores=score(a,k['answer']) if k['type']!='abs' else [int(a=='unknown')]*2)for k,a in zip(keys,out,strict=True)]
assert len(rows)==500
for subset in [rows,[r for r in rows if r['kind']!='abs']]:
    print(len(subset),np.array([r['scores'] for r in subset]).mean(axis=0))
pathlib.Path('bench/'+mode+'-qa.json').write_text(json.dumps(rows))
