"""Compress minishlab/potion-base-8M. Pass the directory with model.safetensors and tokenizer.json."""
from pathlib import Path
import hashlib,numpy as np,json,sys,base64
def load(name,digest):
 b=(Path(sys.argv[1])/name).read_bytes()
 assert hashlib.sha256(b).hexdigest()==digest
 return b
raw=load("model.safetensors","f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2")
vocab=json.loads(load("tokenizer.json","e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50"))['model']['vocab']
x=np.frombuffer(raw,dtype='<f4',offset=8+int.from_bytes(raw[:8],'little')).reshape(len(vocab),256)[:,:96]
# Nearly symmetric 3-bit quantization with per-token scale, eight coordinates per 24 bits.
scale=np.maximum(np.std(x,axis=1,keepdims=True)*.7,1e-8)
q=np.clip(np.rint(x/scale),-3,3).astype(np.int32)+3
packed=(q.reshape(-1,8) << (np.arange(8)*3)).sum(1).astype('<u4').view('u1').reshape(-1,4)[:,:3].reshape(len(x),36)
size=np.round(255*scale/scale.max()).astype('u1')
data=base64.b64encode(np.hstack([size,packed]).tobytes()).decode()
words=' '.join(sorted(vocab,key=vocab.get))
assert len(words.split(' '))==len(vocab)
Path('potion.mjs').write_text('// Derived from minishlab/potion-base-8M, MIT. See THIRD-PARTY.txt.\nexport const vocabulary='+json.dumps(words).replace('<',r'\u003c')+';\nexport const packed="'+data+'";\n')
