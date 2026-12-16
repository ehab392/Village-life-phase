#!/usr/bin/env python3
"""يحوّل مصادر كتاب البناء إلى book_assets/ دون تغيير الهندسة (OBJ→GLB، ونسخ GLB كما هي) ويولّد geometry.json."""
import io,json,math,os,shutil,struct,sys,glob
from PIL import Image
SRC=sys.argv[1] if len(sys.argv)>1 else '..'
cfg=json.load(open('build_book_config.json'));OUT='book_assets';os.makedirs(OUT+'/thumbs',exist_ok=True)

def read_obj(path):
    V,T,N,mats,faces=[],[],[],{},[];obj='mesh';mat=None
    for line in open(path,encoding='utf-8',errors='ignore'):
        p=line.split()
        if not p: continue
        k=p[0]
        if k=='v':V.append(tuple(map(float,p[1:4])))
        elif k=='vt':T.append((float(p[1]),float(p[2])))
        elif k=='vn':N.append(tuple(map(float,p[1:4])))
        elif k in('o','g'):obj=p[1]
        elif k=='usemtl':mat=p[1]
        elif k=='mtllib':
            f=os.path.join(os.path.dirname(path),line.split(None,1)[1].strip())
            if os.path.exists(f):
                cur=None
                for l in open(f,errors='ignore'):
                    q=l.split()
                    if not q: continue
                    if q[0]=='newmtl':cur=mats.setdefault(q[1],{'kd':[.6,.6,.6],'a':1,'map':None,'dir':os.path.dirname(f)})
                    elif cur is None: continue
                    elif q[0]=='Kd':cur['kd']=list(map(float,q[1:4]))
                    elif q[0]=='d':cur['a']=float(q[1])
                    elif q[0]=='map_Kd':cur['map']=q[-1]
        elif k=='f':
            c=[]
            for s in p[1:]:
                a=(s.split('/')+['',''])[:3]
                idx=lambda s,L:None if not s else (int(s)-1 if int(s)>0 else len(L)+int(s))
                c.append((idx(a[0],V),idx(a[1],T),idx(a[2],N)))
            for i in range(1,len(c)-1):faces.append((obj,mat,(c[0],c[i],c[i+1])))
    return V,T,N,mats,faces

def components(V,faces,byIndex=False):
    par={}
    def f(a):
        while par.setdefault(a,a)!=a: par[a]=par[par[a]];a=par[a]
        return a
    key=(lambda i:i) if byIndex else (lambda i:tuple(round(x,3) for x in V[i]))
    for _,_,t in faces:
        for c in t[1:]: par[f(key(c[0]))]=f(key(t[0][0]))
    out={}
    for fc in faces: out.setdefault(f(key(fc[2][0][0])),[]).append(fc)
    return list(out.values())

def write_glb(dst,sources,item):
    g={'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],'materials':[],'accessors':[],'bufferViews':[],'textures':[],'images':[]}
    blob=bytearray();mi={};pts=[]
    def view(b):
        while len(blob)%4: blob.append(0)
        g['bufferViews'].append({'buffer':0,'byteOffset':len(blob),'byteLength':len(b)});blob.extend(b);return len(g['bufferViews'])-1
    def acc(rows,typ):
        flat=[x for r in rows for x in r]
        a={'bufferView':view(struct.pack('<%df'%len(flat),*flat)),'componentType':5126,'count':len(rows),'type':typ}
        if typ=='VEC3':a['min']=[min(c) for c in zip(*rows)];a['max']=[max(c) for c in zip(*rows)]
        g['accessors'].append(a);return len(g['accessors'])-1
    def material(name,m):
        k=(name,m['dir'] if m else '')
        if k in mi: return mi[k]
        m=m or {'kd':[.6,.6,.6],'a':1,'map':None,'dir':''}
        out={'name':name or 'default','doubleSided':True,'pbrMetallicRoughness':{'baseColorFactor':m['kd']+[m['a']]}}
        tex=os.path.join(m['dir'],m['map']) if m['map'] else None
        if name and 'wire' in name.lower():
            alt=glob.glob(os.path.join(SRC,'ConstructionBook/Materials/Textures',item['id']+'_Wire*Alpha.png'))
            if alt:tex=alt[0];out['alphaMode']='MASK';out['alphaCutoff']=.5;out['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,1]
        if tex and os.path.exists(tex):
            im=Image.open(tex);im.thumbnail((512,512));bio=io.BytesIO();alpha=out.get('alphaMode')=='MASK'
            im.convert('RGBA' if alpha else 'RGB').save(bio,'PNG' if alpha else 'JPEG')
            g['images'].append({'bufferView':view(bio.getvalue()),'mimeType':'image/png' if alpha else 'image/jpeg'})
            g['textures'].append({'source':len(g['images'])-1});out['pbrMetallicRoughness']['baseColorTexture']={'index':len(g['textures'])-1}
            out['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,1]
        g['materials'].append(out);mi[k]=len(g['materials'])-1;return mi[k]
    for path,off in sources:
        V,T,N,mats,faces=read_obj(path);objs={}
        for f in faces:
            if not f[0].startswith('UCX'): objs.setdefault(f[0],[]).append(f)
        split=len(objs)<=2 and not item.get('doors') and not item.get('spin')
        for name,fs in objs.items():
            for n,part in enumerate(components(V,fs) if split else [fs]):
                prims=[];bym={}
                for f in part: bym.setdefault(f[1],[]).append(f[2])
                for m,tris in bym.items():
                    pos,nor,uv=[],[],[]
                    for t in tris:
                        p=[tuple(V[c[0]][i]+off[i] for i in range(3)) for c in t];pos+=p
                        u=[p[1][i]-p[0][i] for i in range(3)];v=[p[2][i]-p[0][i] for i in range(3)]
                        fn=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];l=math.hypot(*fn) or 1;fn=tuple(x/l for x in fn)
                        for c in t:
                            nor.append(N[c[2]] if c[2] is not None else fn);uv.append((T[c[1]][0],1-T[c[1]][1]) if c[1] is not None else (0,0))
                    pts.extend(pos)
                    prims.append({'attributes':{'POSITION':acc(pos,'VEC3'),'NORMAL':acc(nor,'VEC3'),'TEXCOORD_0':acc(uv,'VEC2')},'material':material(m,mats.get(m))})
                nm=name if not split else '%s_%03d'%(name,n)
                g['meshes'].append({'name':nm,'primitives':prims});g['nodes'].append({'name':nm,'mesh':len(g['meshes'])-1});g['scenes'][0]['nodes'].append(len(g['nodes'])-1)
    for k in('textures','images'):
        if not g[k]: del g[k]
    g['buffers']=[{'byteLength':len(blob)}]
    j=json.dumps(g).encode();j+=b' '*(-len(j)%4);blob+=b'\0'*(-len(blob)%4)
    open(dst,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(blob))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(blob),0x004E4942)+bytes(blob))
    return pts

def glb_boxes(path):
    """صندوق (min,max,name) لكل عقدة ذات شبكة، بالإحداثيات العالمية للملف."""
    b=open(path,'rb').read();n=struct.unpack('<I',b[12:16])[0];g=json.loads(b[20:20+n]);bin_=b[28+n:]
    def mat(nd):
        if 'matrix' in nd:return [[nd['matrix'][c*4+r] for c in range(4)] for r in range(4)]
        t=nd.get('translation',[0,0,0]);x,y,z,w=nd.get('rotation',[0,0,0,1]);s=nd.get('scale',[1,1,1])
        R=[[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]
        return [[R[r][c]*s[c] for c in range(3)]+[t[r]] for r in range(3)]+[[0,0,0,1]]
    mul=lambda A,B:[[sum(A[r][k]*B[k][c] for k in range(4)) for c in range(4)] for r in range(4)]
    out=[]
    def walk(i,P):
        nd=g['nodes'][i];M=mul(P,mat(nd))
        if 'mesh' in nd:
            pts=[]
            for pr in g['meshes'][nd['mesh']]['primitives']:
                a=g['accessors'][pr['attributes']['POSITION']]
                for cx in(a['min'][0],a['max'][0]):
                    for cy in(a['min'][1],a['max'][1]):
                        for cz in(a['min'][2],a['max'][2]):pts.append([M[r][0]*cx+M[r][1]*cy+M[r][2]*cz+M[r][3] for r in range(3)])
            out.append(([min(c) for c in zip(*pts)],[max(c) for c in zip(*pts)],nd.get('name','')))
        for c in nd.get('children',[]):walk(c,M)
    for i in g['scenes'][g.get('scene',0)]['nodes']:walk(i,[[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]])
    return out

geo={}
P=lambda p:os.path.join(SRC,p)
for it in cfg['items']:
    if not it.get('src'): continue
    i=it['id'];dst=OUT+'/'+i+'.glb'
    if it['src'].endswith('.glb'):
        shutil.copyfile(P(it['src']),dst);bx=glb_boxes(dst);mn=[min(b[0][k] for b in bx) for k in range(3)];mx=[max(b[1][k] for b in bx) for k in range(3)]
    else:
        pts=write_glb(dst,[(P(it['src']),[0,0,0])]+[(P(e['src']),e['offset']) for e in it.get('extra',[])],it)
        mn=[min(c) for c in zip(*pts)];mx=[max(c) for c in zip(*pts)]
    if it.get('blueprint'):shutil.copyfile(P(it['blueprint']),OUT+'/'+i+'_Blueprint.glb')
    if it.get('endPost'):write_glb(OUT+'/'+i+'_EndPost.glb',[(P(it['endPost']),[0,0,0])],{'id':i,'doors':1})
    col=[]
    c=it.get('collider') or it['src']
    if c.endswith('.glb'): col=[(a,b,n) for a,b,n in glb_boxes(P(c))]
    else:
        V,_,_,_,faces=read_obj(P(c))
        if not it.get('collider') and any(f[0].startswith('UCX') for f in faces): faces=[f for f in faces if f[0].startswith('UCX')]
        for part in components(V,faces,True):
            q=[V[c[0]] for f in part for c in f[2]];col.append(([min(a) for a in zip(*q)],[max(a) for a in zip(*q)],part[0][0]))
    doors=it.get('doors',[])
    if it.get('pivots'):
        doors=[{'node':m['object'],'pivot':m['pivot_world'],'axis':'x' if abs(m['axis'][0])>.5 else 'y' if abs(m['axis'][1])>.5 else 'z','deg':m['open_angle_deg']*(1 if sum(m['axis'])>0 else -1)} for m in json.load(open(P(it['pivots'])))['movable_parts'] if m.get('type')=='hinge']
    if it['category']=='houses':
        b=open(dst,'rb').read();n=struct.unpack('<I',b[12:16])[0]
        for nd in json.loads(b[20:20+n])['nodes']:
            nm=nd.get('name','')
            # الباب يُحرَّك فقط إن كان له مفصل فعلي (أصل العقدة غير صفري)
            if nm.startswith('Door') and nm!='Doors' and any(nd.get('translation',[0,0,0])) and 'Frame' not in nm: doors.append({'node':nm,'axis':'y','deg':90})
    # ما يعيق جسم اللاعب فقط: أعلى من 0.55م ويبدأ تحت 1.7م
    boxes=[]
    for a,b,n in col:
        if b[1]<0.55 or a[1]>1.7: continue
        door=next((d['node'] for d in doors if d['node'].lower() in n.lower()),None)
        if not door and len(doors) and i in('Barn_Main_Door','Barn_Side_Door'): door=doors[-1 if len(doors)>1 and a[0]+b[0]>0 else 0]['node']
        boxes.append([round((a[0]+b[0])/2,3),round((a[2]+b[2])/2,3),round((b[0]-a[0])/2,3),round((b[2]-a[2])/2,3)]+([door] if door else []))
    geo[i]={'min':[round(x,3) for x in mn],'max':[round(x,3) for x in mx],'boxes':boxes,'doors':doors}
    t=it.get('thumbSrc') or 'ConstructionBook/UI/Thumbnails/Resources/CB_Thumbs/%s.png'%it.get('thumbId')
    if os.path.exists(P(t)):
        im=Image.open(P(t));im.thumbnail((320,240));im.save(OUT+'/thumbs/'+i+'.webp')
json.dump(geo,open(OUT+'/geometry.json','w'))
for k,v in geo.items():print(k,[round(v['max'][j]-v['min'][j],2) for j in range(3)],'boxes',len(v['boxes']),'doors',[d['node'] for d in v['doors']])
