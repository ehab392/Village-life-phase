import json,struct,io,numpy as np
from PIL import Image,ImageDraw,ImageFont
exec(open('tools/build_hq_houses.py').read().split('for name,(wall')[0])
g=G.__new__(G);g.bin=bytearray()
g.j={'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],'materials':[],'accessors':[],'bufferViews':[]}
C={k:g.mat('hq_'+k,col=v) for k,v in dict(dark=(.06,.065,.075),steel=(.6,.63,.66),lamp=(1,.97,.85),red=(.6,.05,.04)).items()}
C['stone']=g.mat('hq_stone',tex('stone',(150,142,132),512))
B={k:[] for k in C}
def b(k,x0,x1,y0,y1,z0,z1):box(B[k],[x0,y0,z0],[x1,y1,z1])
b('dark',-12.2,12.2,7.45,8.05,9.03,9.2);b('red',-12.2,12.2,7.38,7.45,9.03,9.22)
for s in(-1,1):
    b('dark',*sorted((s*12.05,s*12.2)),7.45,8.05,-9.1,9.2)
    for z in np.arange(-8.9,9,2.98):b('dark',*sorted((s*11.98,s*12.09)),0,7.45,z,z+.14)
    b('stone',*sorted((s*12.0,s*12.06)),0,.9,-9,9)
    for z in np.arange(-20.8,-9.2,.6):b('steel',*sorted((s*12.1,s*12.16)),.1,5.7,z,z+.12)
    bar(B['steel'],np.array([s*12.18,.1,-8.95]),np.array([s*12.18,7.5,-8.95]),.08)
for x in(-11.9,-9.5,-7.1,-4.7,2.8,5.2,7.6,10,11.8):
    b('dark',x,x+.1,.4,7.4,9.0,9.1);b('lamp',x-.04,x+.14,7.22,7.32,9.1,9.24)
for x in(-3.6,-1,1.6):b('lamp',x-.25,x+.25,3.84,3.9,10.0,10.5)
b('dark',-5.2,3.2,7.95,9.55,8.95,9.12)
W,H=1024,192;im=Image.new('RGB',(W,H),(16,18,24));d=ImageDraw.Draw(im);d.rectangle([0,H-18,W,H],fill=(190,30,25))
d.text((W/2,86),'CAR DEALERSHIP',font=ImageFont.truetype('DejaVuSans-Bold.ttf',92),fill=(245,245,245),anchor='mm')
io_=io.BytesIO();im.save(io_,'JPEG',quality=90);sm=g.mat('hq_sign',io_.getvalue())
p=[g.prim(t,C[k]) for k,t in B.items() if t]
V=[(-5.1,8.0,9.13),(3.1,8.0,9.13),(3.1,9.5,9.13),(-5.1,9.5,9.13)]
q=g.prim([[V[0],V[1],V[2]],[V[0],V[2],V[3]]],sm)
q['attributes']['TEXCOORD_0']=g.acc(np.array([(0,1),(1,1),(1,0),(0,1),(1,0),(0,0)],'f4'),'VEC2');p.append(q)
g.node('HQ_Overlay',p);g.save('dealership_assets/Dealership_HQ_Overlay.glb');print('ok')
