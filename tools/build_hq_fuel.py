import numpy as np
exec(open('tools/build_hq_houses.py').read().split('for name,(wall')[0])
g=G('fuel_assets/Gas_Station.glb');M=[m['name'] for m in g.j['materials']]
new={'M_Siding':g.mat('hq_brick',tex('brick',(172,104,76),512)),'M_Roof':g.mat('hq_roof',tex('tile',(62,68,76))),
     'M_Concrete':g.mat('hq_conc',tex('plaster',(166,164,158))),'M_Asphalt':g.mat('hq_asph',tex('plaster',(58,58,62),512))}
for mesh in g.j['meshes']:
    for p in mesh['primitives']:
        if M[p['material']] in new:
            q=g.prim(g.tris(p),new[M[p['material']]]);p.update(q);p.pop('indices',None)
C={k:g.mat('hq_'+k,col=v) for k,v in dict(dark=(.05,.05,.06),steel=(.55,.57,.6),lamp=(1,.97,.85),red=(.65,.06,.05),green=(.05,.45,.15),yellow=(.9,.65,.03),screen=(.1,.45,.6)).items()}
C['stone']=g.mat('hq_stone',tex('stone',(186,176,158)))
B={k:[] for k in C}
def b(k,x0,x1,y0,y1,z0,z1):box(B[k],[x0,y0,z0],[x1,y1,z1])
for x in(-6.5,0,6.5):
    for z in(4.5,7.5,10.5):b('dark',x-.55,x+.55,4.76,4.8,z-.4,z+.4);b('lamp',x-.45,x+.45,4.73,4.76,z-.3,z+.3)
for k,y0,y1 in(('red',4.86,5.0),('steel',5.0,5.06)):
    for z in(2,13):b(k,-10.03,10.03,y0,y1,z-.03,z+.03)
    for x in(-10,10):b(k,x-.03,x+.03,y0,y1,2,13)
for x,fuel in((-3.5,'green'),(0,'green'),(3.5,'yellow')):
    b(fuel,x-.54,x+.54,1.9,2.08,5+2.18,5+2.82);b('dark',x-.04,x+.04,1.88,1.92,7.46,7.54)
    for s in(-1,1):
        def f(k,dx0,dx1,y0,y1,d0,d1):z=sorted((7.5+s*d0,7.5+s*d1));b(k,x+dx0,x+dx1,y0,y1,*z)
        f('steel',-.36,.36,1.12,1.66,.3,.32);f('screen',-.3,.3,1.42,1.6,.32,.335);f('screen',-.3,.3,1.19,1.35,.32,.335)
        for i in range(4):f('dark',-.26+i*.14,-.17+i*.14,.98,1.07,.3,.345)
        f(fuel,-.5,.5,.45,.62,.3,.315)
for x in(-6.06,6.06):
    b('stone',x-.08,x+.08,.1,.75,-15,-8)
    for z in(-15,-8):bar(B['dark'],np.array([x,.1,z]),np.array([x,4.5,z]),.06)
b('stone',-6,6,.1,.75,-15.12,-14.96)
for x in(2,3.3,4.6,5.9):
    for s in(-1,1):b('dark',s*x-.035,s*x+.035,.3,2.8,-8.11,-8.04)
for s in(-1,1):
    b('dark',*sorted((s*1.0,s*5.9)),2.3,2.36,-8.11,-8.04);b('dark',s*1.35-.1,s*1.35+.1,2.3,2.62,-8.0,-7.84);b('lamp',s*1.35-.07,s*1.35+.07,2.34,2.56,-7.84,-7.81)
g.node('HQ_Details',[g.prim(t,C[k]) for k,t in B.items() if t])
g.save('fuel_assets/Gas_Station_HQ.glb');print('ok')
