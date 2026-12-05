"""Regenerates world_plots.json (big irregular plots) and re-cuts the tree bins.
Keeps plot ids / prices / tiers so ownership data in the DB stays valid."""
import numpy as np, json, math, random, sys, shutil, os
SRC=os.environ.get('SRC','.'); OUT=os.environ.get('OUT','./out')
os.makedirs(OUT,exist_ok=True)
N=1025
H=(np.fromfile(f'{SRC}/world_height_1025.r16',dtype='<u2').astype(np.float64)/65535*640).reshape(N,N)
Z=np.fromfile(f'{SRC}/world_zones_512.bin',dtype=np.uint8).reshape(512,512)
old=json.load(open(f'{SRC}/world_plots.json'))
VILLAGE=(118.0,-66.0)
PAD=14.0; GATE_W=8.0; SEA=28.0
# ---- target area per tier (m^2). Tune here to make plots bigger/smaller. ----
AREA={'small':6200,'medium':10000,'large':15500,'xl':24000}

def base(x,z):
    x=np.asarray(x,float); z=np.asarray(z,float)
    cu=np.clip((x+2048)/4,0,N-1.0001); cv=np.clip((z+2048)/4,0,N-1.0001)
    j=np.floor(cu).astype(int); i=np.floor(cv).astype(int); u=cu-j; v=cv-i
    ha=H[i,j]; hb=H[i,j+1]; hc=H[i+1,j]; hd=H[i+1,j+1]
    return np.where(u+v<=1, ha+u*(hb-ha)+v*(hc-ha), hd+(1-u)*(hc-hd)+(1-v)*(hb-hd))
def zone_at(x,z):
    return Z[np.clip(((np.asarray(z)+2048)//8).astype(int),0,511), np.clip(((np.asarray(x)+2048)//8).astype(int),0,511)]

def area(P):
    P=np.asarray(P); x,z=P[:,0],P[:,1]
    return 0.5*np.sum(x*np.roll(z,-1)-np.roll(x,-1)*z)
def ensure_ccw(P):
    return P if area(P)>0 else P[::-1].copy()
def seg_dist(P,pts):
    """min distance from pts (M,2) to polygon boundary"""
    P=np.asarray(P); Q=np.roll(P,-1,axis=0); d2=np.full(len(pts),1e18)
    for a,b in zip(P,Q):
        ab=b-a; l2=ab@ab
        t=np.clip(((pts-a)@ab)/l2,0,1) if l2>0 else np.zeros(len(pts))
        c=a+t[:,None]*ab; d2=np.minimum(d2,((pts-c)**2).sum(1))
    return np.sqrt(d2)
def inside(P,pts):
    P=np.asarray(P); x=pts[:,0]; z=pts[:,1]; res=np.zeros(len(pts),bool)
    n=len(P); j=n-1
    for i in range(n):
        xi,zi=P[i]; xj,zj=P[j]
        cond=((zi>z)!=(zj>z)) & (x<(xj-xi)*(z-zi)/(zj-zi+1e-12)+xi)
        res^=cond; j=i
    return res
def pdist(P,pts):
    d=seg_dist(P,pts); d[inside(P,pts)]=0; return d
def simple(P):
    n=len(P)
    def ccw(a,b,c): return (c[1]-a[1])*(b[0]-a[0])-(b[1]-a[1])*(c[0]-a[0])
    for i in range(n):
        a,b=P[i],P[(i+1)%n]
        for j in range(i+1,n):
            if abs(i-j)<=1 or (i==0 and j==n-1): continue
            c,d=P[j],P[(j+1)%n]
            if ccw(a,b,c)*ccw(a,b,d)<0 and ccw(c,d,a)*ccw(c,d,b)<0: return False
    return True
def angles_ok(P,lo=62,hi=205,allow_reflex=False):
    n=len(P)
    for i in range(n):
        a,b,c=P[i-1],P[i],P[(i+1)%n]
        v1=a-b; v2=c-b
        ang=math.degrees(math.atan2(v1[0]*v2[1]-v1[1]*v2[0], v1@v2))%360
        # interior angle for ccw polygon (x right, z down in game space) : use both orientations safely
        ang=min(ang,360-ang) if not allow_reflex else ang
        if ang<lo: return False
    return True
def edges_ok(P,minlen=11):
    Q=np.roll(P,-1,axis=0); return (np.hypot(*(Q-P).T)>=minlen).all()

def make_shape(fam,rng,target):
    """returns CCW polygon centred on origin with area == target"""
    asp=rng.uniform(0.72,1.38)
    a,b=math.sqrt(target*asp),math.sqrt(target/asp)   # width, depth
    if fam=='quad':
        P=np.array([[-a/2,-b/2],[a/2,-b/2],[a/2,b/2],[-a/2,b/2]],float)
        P+=np.array([[rng.uniform(-.16,.16)*a,rng.uniform(-.16,.16)*b] for _ in range(4)])
    elif fam=='trap':
        k=rng.uniform(.68,.85)
        P=np.array([[-a/2,-b/2],[a/2,-b/2],[a/2*k,b/2],[-a/2*k,b/2]],float)
        P[:,0]+=rng.uniform(-.12,.12)*a*np.array([0,0,1,1])
    elif fam in('penta','hexa','hepta'):
        n={'penta':5,'hexa':6,'hepta':7}[fam]
        angs=np.sort(np.linspace(0,2*math.pi,n,endpoint=False)+rng.uniform(0,2*math.pi/n)+np.array([rng.uniform(-.17,.17) for _ in range(n)]))
        r=np.array([rng.uniform(.84,1.0) for _ in range(n)])
        P=np.c_[np.cos(angs)*r*a*0.62, np.sin(angs)*r*b*0.62]
    elif fam=='L':
        nw,nd=rng.uniform(.3,.46)*a,rng.uniform(.3,.46)*b
        P=np.array([[-a/2,-b/2],[a/2,-b/2],[a/2,b/2-nd],[a/2-nw,b/2-nd],[a/2-nw,b/2],[-a/2,b/2]],float)
        P+=np.array([[rng.uniform(-.05,.05)*a,rng.uniform(-.05,.05)*b] for _ in range(len(P))])
        # random corner for the notch
        k=rng.randint(0,3)
        for _ in range(k): P=np.c_[-P[:,1],P[:,0]]
    P=ensure_ccw(P)
    P=P*math.sqrt(target/abs(area(P)))
    c=P.mean(axis=0); P=P-c
    th=math.radians(rng.uniform(-38,38))+ (math.pi/2*rng.randint(0,3))
    R=np.array([[math.cos(th),-math.sin(th)],[math.sin(th),math.cos(th)]])
    return P@R.T
def shape_ok(P,fam):
    P=np.asarray(P); A=abs(area(P)); per=np.hypot(*(np.roll(P,-1,axis=0)-P).T).sum()
    if 4*math.pi*A/per**2<0.56: return False
    if not simple(P) or not edges_ok(P,12): return False
    if fam!='L' and not angles_ok(P,60,200): return False
    if fam=='L' and not angles_ok(P,60,300,True): return False
    # inradius check
    gx,gz=np.meshgrid(np.linspace(P[:,0].min(),P[:,0].max(),30),np.linspace(P[:,1].min(),P[:,1].max(),30))
    pts=np.c_[gx.ravel(),gz.ravel()]; ins=inside(P,pts)
    if ins.sum()==0: return False
    if seg_dist(P,pts[ins]).max()<0.30*math.sqrt(A): return False
    return True

DIRS={'N':(0,-1),'S':(0,1),'W':(-1,0),'E':(1,0)}
def pick_gate(P,gate_letter):
    want=np.array(DIRS[gate_letter],float); best=None
    n=len(P)
    for i in range(n):
        a,b=P[i],P[(i+1)%n]; e=b-a; l=math.hypot(*e)
        if l<18: continue
        t=e/l; nrm=np.array([t[1],-t[0]])      # outward normal for ccw (x,z) polygon
        score=nrm@want+0.002*l
        if best is None or score>best[0]: best=(score,i,nrm)
    return best

def grid_pts(P,step=5.0):
    gx,gz=np.meshgrid(np.arange(P[:,0].min(),P[:,0].max()+step,step),np.arange(P[:,1].min(),P[:,1].max()+step,step))
    pts=np.c_[gx.ravel(),gz.ravel()]; return pts[inside(P,pts)]
def boundary_pts(P,step=4.0):
    out=[]; n=len(P)
    for i in range(n):
        a,b=P[i],P[(i+1)%n]; m=max(1,int(np.hypot(*(b-a))/step))
        for k in range(m): out.append(a+(b-a)*k/m)
    return np.array(out)

def terrain_check(P,relief_max,rms_max):
    ins=grid_pts(P,5.0)
    if len(ins)<30: return None
    h=base(ins[:,0],ins[:,1]); pad=float(np.mean(h))
    if h.min()<SEA+3: return None
    if (zone_at(ins[:,0],ins[:,1])>=5).any(): return None     # lake / river
    dev=np.abs(h-pad)
    if dev.max()>relief_max or math.sqrt(np.mean(dev**2))>rms_max: return None
    # margin ring (pad blend zone) must stay dry and off lakes
    bp=boundary_pts(P,6.0); ring=[]
    for off in (4,9,14):
        # crude outward offsets using centroid direction
        c=P.mean(axis=0); d=bp-c; d/= (np.hypot(d[:,0],d[:,1])[:,None]+1e-9); ring.append(bp+d*off)
    ring=np.vstack(ring)
    if np.abs(ring).max()>2020: return None
    hr=base(ring[:,0],ring[:,1])
    if hr.min()<SEA+1.0 or (zone_at(ring[:,0],ring[:,1])>=5).any(): return None
    return round(pad,1), math.sqrt(np.mean(dev**2)), dev.max()

def sep(PA,PB):
    ba=boundary_pts(PA,4.0); bb=boundary_pts(PB,4.0)
    return min(pdist(PB,ba).min(), pdist(PA,bb).min())

def generate(seed=7):
    rng=random.Random(seed)
    fams=['quad','penta','L','hexa','trap','hepta']
    order=sorted(range(len(old)),key=lambda i:-AREA[old[i]['tier']])
    placed={}; report=[]
    for rank,i in enumerate(order):
        op=old[i]; tgt=AREA[op['tier']]; fam=fams[(i*5+3)%len(fams)]
        done=None
        for scale in (1.0,.92,.85,.78,.72):
            best=None
            for att in range(900):
                R=0 if att<30 else min(170, 12+att*0.45)
                ang=rng.uniform(0,2*math.pi); rr=R*math.sqrt(rng.random())
                cx=op['cx']+rr*math.cos(ang); cz=op['cz']+rr*math.sin(ang)
                P=make_shape(fam,rng,tgt*scale)+np.array([cx,cz])
                if np.abs(P).max()>1990 or not shape_ok(P,fam): continue
                relax=(att>500 or scale<0.8)
                t=terrain_check(P,6.5 if relax else 4.5,3.0 if relax else 2.0)
                if t is None: continue
                if np.min(pdist(P,np.array([VILLAGE])))<150: continue
                if any(sep(P,Q)<34 for Q in placed.values()): continue
                g=pick_gate(P,op['gate'])
                if g is None: continue
                cost=t[1]+0.012*math.hypot(cx-op['cx'],cz-op['cz'])+(1-g[0])*0.8
                if best is None or cost<best[0]: best=(cost,P,t,g,fam,scale,math.hypot(cx-op['cx'],cz-op['cz']))
                if att>=60 and best is not None and att%40==0: break
            if best: done=best; break
        if not done: print('FAILED',op['id']); sys.exit(1)
        cost,P,t,g,fam_,scale,shift=done
        placed[op['id']]=P
        report.append((op['id'],op['tier'],fam_,scale,round(shift),round(abs(area(P))),t[0],round(t[1],2),round(t[2],1)))
    return placed,report

def build_json(placed):
    out=[]
    for op in old:
        P=placed[op['id']]; P=ensure_ccw(P)
        g=pick_gate(P,op['gate']); gi=g[1]; nrm=g[2]
        letter=max(DIRS,key=lambda k:nrm@np.array(DIRS[k],float))
        mnx,mxx=P[:,0].min(),P[:,0].max(); mnz,mxz=P[:,1].min(),P[:,1].max()
        ins=grid_pts(P,5.0); pad=round(float(np.mean(base(ins[:,0],ins[:,1]))),1)
        p=dict(id=op['id'],cx=round((mnx+mxx)/2,1),cz=round((mnz+mxz)/2,1),w=int(math.ceil(mxx-mnx)),d=int(math.ceil(mxz-mnz)),
               tier=op['tier'],zone=op['zone'],price=op['price'],gate=letter,padH=pad,
               area=int(round(abs(area(P)))),gi=int(gi),poly=[[round(float(x),1),round(float(z),1)] for x,z in P])
        out.append(p)
    return out

def height_new(plots,x,z):
    x=np.asarray(x,float); z=np.asarray(z,float); h=base(x,z); out=h.copy(); done=np.zeros(h.shape,bool)
    for p in plots:
        P=np.array(p['poly'])
        m0=(x>P[:,0].min()-PAD)&(x<P[:,0].max()+PAD)&(z>P[:,1].min()-PAD)&(z<P[:,1].max()+PAD)&~done
        if not m0.any(): continue
        idx=np.where(m0)[0]; pts=np.c_[x[idx],z[idx]]; d=pdist(P,pts)
        sel=d<PAD
        t=np.clip(d[sel]/PAD,0,1); w=1-(t*t*(3-2*t))
        ii=idx[sel]; out[ii]=h[ii]+(p['padH']-h[ii])*w; done[ii]=True
    return out

if __name__=='__main__':
    placed,rep=generate()
    for r in rep: print(r)
    plots=build_json(placed)
    json.dump(plots,open(f'{OUT}/world_plots.json','w'),ensure_ascii=False,separators=(',',':'))
    # ---- trees: drop trees inside/near plots, re-seat the rest on the new terrain ----
    removed=0; kept=0
    for k in range(1,6):
        a=np.fromfile(f'{SRC}/trees_Tree_0{k}.bin',dtype='<f4').reshape(-1,6).copy()
        keep=np.ones(len(a),bool)
        for p in plots:
            P=np.array(p['poly'])
            m=(a[:,0]>P[:,0].min()-4)&(a[:,0]<P[:,0].max()+4)&(a[:,2]>P[:,1].min()-4)&(a[:,2]<P[:,1].max()+4)&keep
            idx=np.where(m)[0]
            if len(idx): 
                d=pdist(P,np.c_[a[idx,0],a[idx,2]]); keep[idx[d<=3.0]]=False
        a=a[keep]; removed+=int((~keep).sum()); kept+=len(a)
        a[:,1]=height_new(plots,a[:,0],a[:,2]).astype('<f4')
        a.astype('<f4').tofile(f'{OUT}/trees_Tree_0{k}.bin')
    print('trees removed',removed,'kept',kept)
    print('total plot area',sum(p['area'] for p in plots))
