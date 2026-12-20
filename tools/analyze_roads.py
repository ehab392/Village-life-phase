"""تحليل شبكة الطرق: تداخلات متوازية، أطراف مقطوعة، فجوات، ووصول المنشآت. يطبع تقريراً (لا يعدّل شيئاً)."""
import json, math, sys, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def load(fn='world_roads_v2.json'): return json.load(open(os.path.join(ROOT,fn)))
def pts(r): p=r['p']; return [(p[i],p[i+1]) for i in range(0,len(p),2)]
def seg_dist(px,pz,ax,az,bx,bz):
    dx,dz=bx-ax,bz-az;L=dx*dx+dz*dz
    t=0 if L==0 else max(0,min(1,((px-ax)*dx+(pz-az)*dz)/L))
    return math.hypot(px-(ax+dx*t),pz-(az+dz*t)),t
class Idx:
    def __init__(s,roads,skip=('stripe',),cell=32):
        s.cell=cell;s.g={};s.roads=roads
        for ri,r in enumerate(roads):
            if r['k'] in skip: continue
            P=pts(r)
            for i in range(len(P)-1):
                (ax,az),(bx,bz)=P[i],P[i+1]
                for cx in range(int(min(ax,bx)//cell)-1,int(max(ax,bx)//cell)+2):
                    for cz in range(int(min(az,bz)//cell)-1,int(max(az,bz)//cell)+2):
                        s.g.setdefault((cx,cz),[]).append((ri,i,ax,az,bx,bz))
    def nearest(s,x,z,excl=None,maxd=60):
        best=(1e9,None,None)
        c=s.cell;r=int(maxd//c)+1;cx,cz=int(x//c),int(z//c)
        seen=set()
        for a in range(cx-r,cx+r+1):
            for b in range(cz-r,cz+r+1):
                for it in s.g.get((a,b),()):
                    if it[0]==excl or (it[0],it[1]) in seen: continue
                    seen.add((it[0],it[1]))
                    d,t=seg_dist(x,z,*it[2:])
                    if d<best[0]: best=(d,it[0],(it[1],t))
        return best
def analyze(data,verbose=True):
    roads=data['roads'];idx=Idx(roads);rep={'overlaps':[],'dead':[],'gaps':[],'short':[]}
    for ri,r in enumerate(roads):
        if r['k']=='stripe': continue
        P=pts(r)
        # تداخل متوازٍ: نقاط على الطريق قريبة جداً من طريق آخر (ليس عند التقاطع)
        run=0;worst=1e9;first=None;tot=0
        L=0
        for i in range(len(P)-1):
            ax,az=P[i];bx,bz=P[i+1];sl=math.hypot(bx-ax,bz-az);m=max(1,int(sl//2))
            for j in range(m):
                t=(j+.5)/m;x=ax+(bx-ax)*t;z=az+(bz-az)*t
                d,o,_=idx.nearest(x,z,excl=ri,maxd=12)
                if o is not None and d<0.45*(r['w']+roads[o]['w'])/2:
                    run+=sl/m;worst=min(worst,d)
                    if first is None: first=(round(x),round(z),o)
                else:
                    if run>14: rep['overlaps'].append((ri,r['k'],roads[first[2]]['k'],first[0],first[1],round(run),round(worst,1)))
                    run=0;worst=1e9;first=None
        if run>14: rep['overlaps'].append((ri,r['k'],roads[first[2]]['k'],first[0],first[1],round(run),round(worst,1)))
        # أطراف
        if not r.get('closed'):
            for end,(x,z) in (('a',P[0]),('b',P[-1])):
                d,o,_=idx.nearest(x,z,excl=ri,maxd=40)
                if d>6 and r['k'] not in ('walk','path') : (rep['gaps'] if d<=40 else rep['dead']).append((ri,r['k'],end,round(x),round(z),round(d,1) if o is not None else None,roads[o]['k'] if o is not None else None))
    return rep
if __name__=='__main__':
    d=load(sys.argv[1] if len(sys.argv)>1 else 'world_roads_v2.json');rep=analyze(d)
    for k,v in rep.items(): print(k,len(v)); [print('  ',x) for x in v[:25]]
