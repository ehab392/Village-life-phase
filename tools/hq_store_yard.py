# ساحة المتجر (إحداثيات محلية للمتجر): زينة بلا تصادم، خارج منطقة البيع وداخل الحظيرة أعمدة على الأطراف فقط
Y={}
def b(m,x0,x1,y0,y1,z0,z1):box(Y.setdefault(m,[]),[x0,y0,z0],[x1,y1,z1])
sack=g.mat('hq_sack',tex('plaster',(196,166,112)));barrel=g.mat('hq_barrel',col=(.1,.25,.45));green=g.mat('hq_green',col=(.12,.35,.1))
for x in(7.35,13.85):
    for z in(-8.6,-4.0):b(wood,x-.08,x+.08,0,3.0,z-.08,z+.08)
b(new['roof'],7.1,14.1,3.0,3.14,-8.9,-3.7)
for x0 in(-9.4,-7.4,-5.4):
    b(wood,x0,x0+1.4,0,.15,-6.6,-5.4)
    for r in range(3):
        for i in range(2):b(sack,x0+.05+i*.68+r*.05,x0+.68+i*.68-r*.05,.15+r*.26,.39+r*.26,-6.5+r*.08,-5.5-r*.08)
for x in(-2.8,-1.9,-1.0):b(barrel,x,x+.65,0,.95,-6.3,-5.65);b(dark,x-.02,x+.67,.3,.36,-6.32,-5.63);b(dark,x-.02,x+.67,.65,.71,-6.32,-5.63)
for x in(-11.4,4.8):
    b(stone,x,x+1.0,0,.45,6.0,7.0);b(green,x+.12,x+.88,.45,.85,6.12,6.88)
for x,z in((-27.7,20.5),(13.6,20.5),(-11.0,11.0)):
    bar(Y.setdefault(dark,[]),np.array([x,0,z]),np.array([x,4.2,z]),.07);b(lamp,x-.22,x+.22,4.2,4.42,z-.22,z+.22)
P=[g.prim(t,m) for m,t in Y.items()]
def board(text,x,y,z,w=3.0):
    im=Image.new('RGB',(768,192),(38,64,42));d=ImageDraw.Draw(im);d.rectangle([6,6,761,185],outline=(240,226,188),width=6)
    d.text((384,96),text,font=ImageFont.truetype('DejaVuSerif-Bold.ttf',58),fill=(240,226,188),anchor='mm')
    f=io.BytesIO();im.save(f,'JPEG',quality=88);m=g.mat('hq_board',f.getvalue())
    V=[(x-w/2,y,z),(x+w/2,y,z),(x+w/2,y+w/4,z),(x-w/2,y+w/4,z)]
    q=g.prim([[V[0],V[1],V[2]],[V[0],V[2],V[3]]],m)
    q['attributes']['TEXCOORD_0']=g.acc(np.array([(0,1),(1,1),(1,0),(0,1),(1,0),(0,0)],'f4'),'VEC2');P.append(q)
board('ANIMAL PICKUP',10.6,3.15,-3.68)
board('FEED STORAGE',-7.0,2.2,-4.66)
g.node('HQ_Yard',P)
