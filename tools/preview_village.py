import json, math, numpy as np
from PIL import Image, ImageDraw
from worldlib import *
V=json.load(open('../out_v2/village_v2.json')); R=json.load(open('../out_v2/world_roads_v2.json'))['roads']
M=json.load(open('../houses/house_models.json'))['models']
cx,cz=VILLAGE; ext=380; S=1400; sc=S/(2*ext)
f=lambda x,z:((x-cx+ext)*sc,(z-cz+ext)*sc)
im=Image.new('RGB',(S,S),(112,150,80)); d=ImageDraw.Draw(im)
col={'main':(120,120,120),'village':(90,90,90),'walk':(210,210,200),'path':(190,170,120),'parking':(70,70,75),'stripe':(255,255,255),'dirt':(150,120,80),'dirt2':(150,120,80),'lane':(160,130,90)}
for k in ['dirt','dirt2','lane','main','village','parking','walk','path','stripe']:
    for r in R:
        if r['k']!=k: continue
        p=r['p']; d.line([f(p[i],p[i+1]) for i in range(0,len(p),2)],fill=col[k],width=max(1,int(r['w']*sc)))
for q in V['plazas']:
    x,y=f(q['x'],q['z']); rr=q['r']*sc; d.ellipse([x-rr,y-rr,x+rr,y+rr],fill=(200,190,160))
pal=[(220,90,70),(70,120,220),(240,200,60)]
for h in V['houses']:
    fp=M[h['t']]['fp']; c,s=math.cos(h['ang']),math.sin(h['ang'])
    pts=[f(h['ox']+lx*c+lz*s,h['oz']-lx*s+lz*c) for lx,lz in [(fp[0],fp[2]),(fp[1],fp[2]),(fp[1],fp[3]),(fp[0],fp[3])]]
    d.polygon(pts,fill=pal[h['t']],outline=(0,0,0)); d.line([pts[3],pts[2]],fill=(255,255,255),width=3)
for x,z in V['lamps']: a,b=f(x,z); d.ellipse([a-2,b-2,a+2,b+2],fill=(255,255,120))
for x,z,t,s2 in V['trees']: a,b=f(x,z); d.ellipse([a-3,b-3,a+3,b+3],fill=(30,90,35))
for x0,x1,z0,z1 in [(62,92,-130,-88),(54,90,-38,12),(87.5,94.5,-106.5,-97.5)]: d.rectangle([f(x0,z0),f(x1,z1)],outline=(255,0,255),width=3)
a,b=f(118,-75); d.ellipse([a-4,b-4,a+4,b+4],fill=(0,200,255))
rr=332*sc; a,b=f(cx,cz); d.ellipse([a-rr,b-rr,a+rr,b+rr],outline=(255,0,0),width=2)
im.save('../out_v2/preview_village.png')
