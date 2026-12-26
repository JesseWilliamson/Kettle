# Writes lib/maths/hand.ts from the Excalifont files the site serves:
#   pip install fonttools brotli; python make-hand.py <repository> <repository>/lib/maths/hand.ts
import glob, re, sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
root=sys.argv[1]
want=[c for c in range(0x21,0x7f)]+[0xa1,0xa3,0xb0,0xb1,0xb7,0xbf,0xd7,0xf7,0x131,0x237,0x20ac,0x2026,0x2113,0x2212,0x2211]+[0xc6,0xd8,0xdf,0xe6,0xf8,0x127,0x142,0x391,0x392,0x393]+list(range(0x395,0x3a2))+list(range(0x3a3,0x3a9))+list(range(0x3b1,0x3ca))
want=[c for c in want if c not in (0x5e,0x60,0x22,0x27)]
out={}
for f in sorted(glob.glob(root+'/public/excalidraw/fonts/Excalifont/*.woff2')):
    t=TTFont(f); gs=t.getGlyphSet(); cm=t.getBestCmap()
    for c in want:
        if c not in cm or c in out: continue
        rec=DecomposingRecordingPen(gs); gs[cm[c]].draw(rec); b=BoundsPen(gs); gs[cm[c]].draw(b)
        if not b.bounds: continue
        d='';last='';px=py=0
        def put(op,pts):
            global px,py,d,last
            s=''
            for i,(x,y) in enumerate(pts):
                x,y=round(x),round(-y)
                for v in(x-px,y-py): s+=(str(v) if v<0 else ' '+str(v))
                if op!='q' or i%2: px,py=x,y
            if op!=last: s=op+s.lstrip()
            d+=s; last=op
        for op,a in rec.value:
            if op=='moveTo': last=''; put('m',a); sx,sy=px,py
            elif op=='lineTo': put('l',a)
            elif op=='qCurveTo':
                pts=list(a)
                if pts[-1] is None:
                    pts=pts[:-1]; m=((pts[0][0]+pts[-1][0])/2,(pts[0][1]+pts[-1][1])/2)
                    last=''; put('m',[m]); sx,sy=px,py; pts=pts+[m]
                for i in range(len(pts)-1):
                    c0=pts[i]; e=pts[i+1] if i==len(pts)-2 else ((pts[i][0]+pts[i+1][0])/2,(pts[i][1]+pts[i+1][1])/2)
                    put('q',[c0,e])
            elif op=='closePath': d+='z'; last=''; px,py=sx,sy
            else: raise Exception(op)
        out[c]=(gs[cm[c]].width,[round(v) for v in b.bounds],d)
print('missing',[hex(c) for c in want if c not in out],file=sys.stderr)
with open(sys.argv[2],'w') as o:
    o.write('''// The letters of Excalifont as outlines, for maths in the hand (cloud/SKETCHES.md).
// Made from the files in public/excalidraw/fonts by lib/maths/make-hand.py. Copyright 2024
// Excalidraw, SIL Open Font License 1.1; see vendor/excalidraw/excalidraw/fonts/Excalifont.
// Each letter: how wide it is, its left, bottom, right and top, and its path, in
// thousandths of its size, from the foot of the line, y downwards in the path.
export const HAND: Record<number, readonly [width: number, box: readonly [number, number, number, number], path: string]> = {
''')
    for c in sorted(out): o.write('  %d: [%d, %s, "%s"],\n'%(c,out[c][0],str(out[c][1]).replace(' ',''),out[c][2]))
    o.write('};\n')
