import io,numpy as np
from PIL import Image,ImageDraw,ImageFont
exec(open('tools/build_hq_houses.py').read().split('for name,(wall')[0])
def sign():
    W,H=1024,268;im=Image.new('RGB',(W,H),(38,64,42));d=ImageDraw.Draw(im);c=(240,226,188)
    d.rectangle([8,8,W-9,H-9],outline=c,width=8)
    d.polygon([(45,120),(75,70),(130,45),(185,70),(215,120),(195,120),(195,215),(65,215),(65,120)],fill=(150,52,40),outline=c)
    d.rectangle([105,145,155,215],fill=c);d.line([105,145,155,215],fill=(150,52,40),width=6);d.line([155,145,105,215],fill=(150,52,40),width=6)
    for x in(930,975):
        d.line([x,230,x,60],fill=(222,180,70),width=6)
        for y in range(65,160,22):
            for s in(-1,1):d.ellipse([x+s*14-9,y-14,x+s*14+9,y+14],fill=(222,180,70))
    f=lambda n:ImageFont.truetype('DejaVuSerif-Bold.ttf',n)
    d.text((565,95),'FARM & ANIMAL',font=f(56),fill=c,anchor='mm');d.text((565,185),'SUPPLY',font=f(76),fill=c,anchor='mm')
    b=io.BytesIO();im.save(b,'JPEG',quality=90);return b.getvalue()
g=G('store_assets/GeneralStore_VillageLife_v3.glb');M=[m['name'] for m in g.j['materials']]
nd=[n for n in g.j['nodes'] if n.get('name')=='Building'][0]
new={'brick':g.mat('hq_brick',tex('brick',(158,82,60),512)),'roof':g.mat('hq_roof',tex('tile',(128,62,46),512)),
     'plaster':g.mat('hq_plaster',tex('plaster',(226,216,194))),'concrete':g.mat('hq_conc',tex('stone',(148,142,132)))}
stone=g.mat('hq_stone',tex('stone',(196,186,166)));wood=g.mat('hq_wood',tex('plaster',(92,62,40)));dark=g.mat('hq_dark',col=(.05,.05,.06));lamp=g.mat('hq_lamp',col=(1,.82,.45))
roofT=[];glass=[]
for p in g.j['meshes'][nd['mesh']]['primitives']:
    n=M[p['material']];T=g.tris(p)
    if n=='roof':roofT=list(T)
    if n=='glass':glass=list(T)
    if n=='sign_general':
        ti=g.j['materials'][p['material']]['pbrMetallicRoughness']['baseColorTexture']['index']
        im=g.j['images'][g.j['textures'][ti]['source']];im['bufferView']=g.view(sign());im['mimeType']='image/jpeg'
    if n in new:
        q=g.prim(T,new[n]);p.update(q);p.pop('indices',None)
S=[];W=[];Ti=[];D=[];Lm=[];low=min(t[:,1].min() for t in roofT)
for t in roofT:
    n=np.cross(t[1]-t[0],t[2]-t[0]);n/=np.linalg.norm(n)+1e-9
    if n[1]<0:n=-n
    if not .3<n[1]<.97:continue
    for h in np.arange(t[:,1].min()+.15,t[:,1].max(),.26):
        cut=[a+(b-a)*(h-a[1])/(b[1]-a[1]) for a,b in((t[0],t[1]),(t[1],t[2]),(t[2],t[0])) if (a[1]-h)*(b[1]-h)<0]
        if len(cut)==2:bar(Ti,cut[0]+n*.03,cut[1]+n*.03,.028)
    for a,b in((t[0],t[1]),(t[1],t[2]),(t[2],t[0])):
        if abs(a[1]-low)<.15 and abs(b[1]-low)<.15:bar(D,a-[0,.07,0],b-[0,.07,0],.09)
for x in(-7.12,7.12):
    for z in(-4.56,4.56):
        bar(D,np.array([x,.1,z]),np.array([x,3.4,z]),.06)
        for y in np.arange(0,3.2,.36):box(S,[x-.14,y,z-.14],[x+.14,y+.32,z+.14])
    box(S,[x-.1,0,-4.5],[x+.1,.55,4.3])
box(S,[-7.05,0,-4.62],[7.05,.55,-4.48])
for x in(-6.55,6.55):
    box(D,[x-.14,2.45,4.5],[x+.14,2.85,4.75]);box(Lm,[x-.09,2.5,4.75],[x+.09,2.8,4.79])
for x in(-1.7,0,1.7):
    bar(D,np.array([x,4.62,7.12]),np.array([x,4.55,7.45]),.03);box(Lm,[x-.14,4.45,7.38],[x+.14,4.55,7.52])
g.node('HQ_Details',[g.prim(t,m) for t,m in((S,stone),(Ti,new['roof']),(D,dark),(Lm,lamp))])
g.j['nodes'][-1]['translation']=nd.get('translation',[0,0,0])
exec(open('tools/hq_store_yard.py').read())
g.save('store_assets/GeneralStore_VillageLife_HQ.glb');print('ok',len(Ti))
