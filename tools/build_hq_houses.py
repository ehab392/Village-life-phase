import json,struct,io,numpy as np
from PIL import Image
rng=np.random.default_rng(7)
def tex(kind,base,N=256):
    y,x=np.mgrid[0:N,0:N]; a=np.ones((N,N,3))*base
    a*=1+rng.normal(0,.05,(N,N,1))
    if kind in('stone','tile','brick'):
        h,w={'stone':(42,64),'tile':(32,32),'brick':(21,51)}[kind]
        row=y//h; xx=x+(row%2)*(w//2); col=(xx//w)%(N//w if N%w==0 else 99)
        a*=rng.uniform(.82,1.15,(64,99))[row,col][...,None]
        a[(y%h<3)|(xx%w<2)]*=.65
    b=io.BytesIO(); Image.fromarray(a.clip(0,255).astype(np.uint8)).save(b,'JPEG',quality=82); return b.getvalue()
STYLE={'Small_House':((222,208,180),(165,72,48),(92,62,40)),'Medium_House':((232,222,200),(120,66,48),(62,84,62)),'Large_Villa':((238,232,218),(84,72,70),(52,66,92))}
class G:
    def __init__(s,p):
        b=open(p,'rb').read();n=struct.unpack('<I',b[12:16])[0]
        s.j=json.loads(b[20:20+n]);s.bin=bytearray(b[28+n:28+n+struct.unpack('<I',b[20+n:24+n])[0]])
    def view(s,d):
        while len(s.bin)%4:s.bin.append(0)
        s.j['bufferViews'].append({'buffer':0,'byteOffset':len(s.bin),'byteLength':len(d)});s.bin+=d;return len(s.j['bufferViews'])-1
    def acc(s,a,t,ct=5126):
        d={'bufferView':s.view(a.tobytes()),'componentType':ct,'count':len(a),'type':t}
        if t=='VEC3':d['min']=a.min(0).tolist();d['max']=a.max(0).tolist()
        s.j['accessors'].append(d);return len(s.j['accessors'])-1
    def read(s,i):
        a=s.j['accessors'][i];v=s.j['bufferViews'][a['bufferView']]
        t={5126:'<f4',5123:'<u2',5125:'<u4',5121:'u1'}[a['componentType']];k={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
        st=v.get('byteStride',0) or np.dtype(t).itemsize*k
        o=v.get('byteOffset',0)+a.get('byteOffset',0)
        return np.array([np.frombuffer(bytes(s.bin[o+i*st:o+i*st+np.dtype(t).itemsize*k]),t) for i in range(a['count'])]).reshape(a['count'],k)
    def mat(s,name,img=None,col=(1,1,1)):
        m={'name':name,'doubleSided':True,'pbrMetallicRoughness':{'baseColorFactor':[*col,1],'metallicFactor':0,'roughnessFactor':.85}}
        if img:
            for k in('images','textures'):s.j.setdefault(k,[])
            s.j['images'].append({'bufferView':s.view(img),'mimeType':'image/jpeg'});s.j['textures'].append({'source':len(s.j['images'])-1})
            m['pbrMetallicRoughness']['baseColorTexture']={'index':len(s.j['textures'])-1}
        s.j['materials'].append(m);return len(s.j['materials'])-1
    def prim(s,tris,m):
        T=np.array(tris,'f4');P=T.reshape(-1,3)
        n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]);n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
        N=np.repeat(n,3,0).astype('f4')
        return {'attributes':{'POSITION':s.acc(P,'VEC3'),'NORMAL':s.acc(N,'VEC3'),'TEXCOORD_0':s.acc(uv(P,N),'VEC2')},'material':m}
    def tris(s,p):
        P=s.read(p['attributes']['POSITION']);I=s.read(p['indices']).ravel() if 'indices'in p else np.arange(len(P));return P[I].reshape(-1,3,3)
    def node(s,name,prims):
        s.j['meshes'].append({'primitives':prims});s.j['nodes'].append({'name':name,'mesh':len(s.j['meshes'])-1})
        s.j['scenes'][0]['nodes'].append(len(s.j['nodes'])-1)
    def save(s,p):
        while len(s.bin)%4:s.bin.append(0)
        s.j['buffers']=[{'byteLength':len(s.bin)}];js=json.dumps(s.j,separators=(',',':')).encode();js+=b' '*(-len(js)%4)
        open(p,'wb').write(struct.pack('<4sII',b'glTF',2,28+len(js)+len(s.bin))+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(s.bin),b'BIN\0')+s.bin)
def uv(P,N):
    a=np.abs(N);u=np.where(a[:,0]>a[:,2],P[:,2],P[:,0]);v=np.where(a[:,1]>.5,np.where(a[:,0]>a[:,2],P[:,0],P[:,2]),-P[:,1])
    u=np.where((a[:,1]>.5)&(a[:,0]>a[:,2]),P[:,2],u);return np.stack([u,v],1).astype('f4')/1.6
def box(out,lo,hi):
    c=[np.array([(hi if i>>k&1 else lo)[k] for k in range(3)]) for i in range(8)]
    for a,b,d,e in((0,4,6,2),(1,3,7,5),(0,1,5,4),(2,6,7,3),(0,2,3,1),(4,5,7,6)):out+=[[c[a],c[b],c[d]],[c[a],c[d],c[e]]]
def bar(out,a,b,r):
    d=b-a;d/=np.linalg.norm(d)+1e-9;s=np.cross(d,[0,1,0] if abs(d[1])<.99 else [1,0,0]);s/=np.linalg.norm(s)+1e-9;t=np.cross(s,d)
    q=[s*r+t*r,-s*r+t*r,-s*r-t*r,s*r-t*r]
    for i in range(4):
        x,y=q[i],q[(i+1)%4];out+=[[a+x,b+x,b+y],[a+x,b+y,a+y]]
for name,(wall,roof,wood) in STYLE.items():
    for lod in('','_LOD1','_LOD2'):
        g=G(f'houses/{name}{lod}.glb');names=[m.get('name','') for m in g.j['materials']]
        M={'plaster':g.mat('hq_plaster',tex('plaster',wall)),'stone':g.mat('hq_stone',tex('stone',(150,140,125))),
           'roof_metal':g.mat('hq_tile',tex('tile',roof)),'wood':g.mat('hq_wood',tex('plaster',wood)),'dark':g.mat('hq_metal',col=(.05,.05,.06))}
        swap={'plaster':'plaster','wood_siding':'plaster','stone':'stone','concrete':'stone','roof_metal':'roof_metal'}
        roofT=[];glass=[];walls=None;door=None
        for nd in list(g.j['nodes']):
            if 'mesh' not in nd:continue
            nm=nd.get('name','')
            if nm=='Door_01':door=nd.get('translation')
            for p in g.j['meshes'][nd['mesh']]['primitives']:
                mn=names[p['material']] if p['material']<len(names) else ''
                T=g.tris(p)+np.array(nd.get('translation',[0,0,0]))
                if nm.startswith('Roof') and mn=='roof_metal':roofT+=list(T)
                if 'glass'==mn:glass+=list(T)
                if nm.startswith('Walls_Ext'):
                    P=T.reshape(-1,3);walls=(P.min(0),P.max(0))
                if mn in swap and not nm.startswith(('Door','Walls_Int')):
                    q=g.prim(g.tris(p),M[swap[mn]]);p.update(q);p.pop('indices',None)
        stone=[];wd=[];tiles=[];metal=[]
        if glass and lod!='_LOD2':
            boxes=[]
            for t in glass:
                lo,hi=np.min(t,0),np.max(t,0)
                for b in boxes:
                    if np.all(lo<=b[1]+.12) and np.all(hi>=b[0]-.12):b[0]=np.minimum(b[0],lo);b[1]=np.maximum(b[1],hi);break
                else:boxes.append([lo,hi])
            for lo,hi in boxes:
                ax=0 if hi[0]-lo[0]<hi[2]-lo[2] else 2;al=2-ax
                if hi[al]-lo[al]>3 or not walls:continue
                side=1 if (lo[ax]+hi[ax])>(walls[0][ax]+walls[1][ax]) else -1
                f=(walls[1] if side>0 else walls[0])[ax]
                if abs((lo[ax]+hi[ax])/2-f)>.4:continue
                def b_(out,a0,a1,y0,y1,d0,d1):
                    l=[0,y0,0];h=[0,y1,0];l[al],h[al]=a0,a1;l[ax],h[ax]=sorted((f+side*d0,f+side*d1));box(out,l,h)
                a0,a1,y0,y1=lo[al],hi[al],lo[1],hi[1]
                b_(stone,a0-.18,a1+.18,y0-.16,y0-.06,0,.2);b_(stone,a0-.16,a1+.16,y1+.07,y1+.22,0,.14)
                if not lod:
                    c=(a0+a1)/2;b_(wd,c-.025,c+.025,y0,y1,.04,.11);b_(wd,a0,a1,(y0+y1)/2-.025,(y0+y1)/2+.025,.04,.11)
                    for s0 in(a0-.48,a1+.12):
                        b_(wd,s0,s0+.36,y0,y1,.02,.09)
                        for k in np.arange(y0+.1,y1-.05,.14):b_(wd,s0+.04,s0+.32,k,k+.05,.09,.115)
        if roofT and not lod:
            low=min(t[:,1].min() for t in roofT)
            for t in roofT:
                n=np.cross(t[1]-t[0],t[2]-t[0]);n/=np.linalg.norm(n)+1e-9
                if n[1]<0:n=-n
                if not .3<n[1]<.97:continue
                for h in np.arange(t[:,1].min()+.12,t[:,1].max(),.2):
                    cut=[a+(b-a)*(h-a[1])/(b[1]-a[1]) for a,b in((t[0],t[1]),(t[1],t[2]),(t[2],t[0])) if (a[1]-h)*(b[1]-h)<0]
                    if len(cut)==2:bar(tiles,cut[0]+n*.025,cut[1]+n*.025,.022)
                for a,b in((t[0],t[1]),(t[1],t[2]),(t[2],t[0])):
                    if abs(a[1]-low)<.12 and abs(b[1]-low)<.12:bar(metal,a-[0,.05,0],b-[0,.05,0],.07)
        if walls:
            lo,hi=walls
            for x in(lo[0],hi[0]):
                for z in(lo[2],hi[2]):
                    if lod!='_LOD2':
                        for i,y in enumerate(np.arange(lo[1],hi[1]-.3,.34)):
                            w,d=(.3,.18) if i%2 else (.18,.3);box(stone,[x-w,y,z-d],[x+w if x<0 else x+.05,y+.3,z+d]) if False else box(stone,[x-.05 if x>0 else x-.06,y,z-.05 if z>0 else z-.06],[x+.06 if x>0 else x+.05,y+.3,z+.06 if z>0 else z+.05])
                    if not lod:
                        zz=z+(.1 if z>0 else -.1);bar(metal,np.array([x,.1,zz]),np.array([x,hi[1],zz]),.05)
        if door and not lod:
            x,y,z=door
            for dx in(-.3,1.4):
                box(metal,[x+dx-.09,y+1.62,z+.1],[x+dx+.09,y+1.92,z+.26]);box(stone,[x+dx-.06,y+1.66,z+.12],[x+dx+.06,y+1.86,z+.28])
        pr=[g.prim(t,M[k]) for t,k in((stone,'stone'),(wd,'wood'),(tiles,'roof_metal'),(metal,'dark')) if t]
        if pr:g.node('HQ_Details',pr)
        g.save(f'houses/{name}_HQ{lod}.glb')
        print(name,lod or 'LOD0',sum(len(g.j['accessors'][p['attributes']['POSITION']]) if False else g.j['accessors'][p.get('indices',p['attributes']['POSITION'])]['count']//3 for m in g.j['meshes'] for p in m['primitives']))
