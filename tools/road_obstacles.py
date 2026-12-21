"""فحص مرور الطرق داخل المباني والأراضي (تقرير فقط)."""
import json, math, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R=json.load(open(os.path.join(ROOT,'world_roads_v2.json')))['roads']
V=json.load(open(os.path.join(ROOT,'village_v2.json')))
PL=json.load(open(os.path.join(ROOT,'world_plots_v2.json')))
def pip(x,z,poly):
    c=False;j=len(poly)-1
    for i in range(len(poly)):
        xi,zi=poly[i];xj,zj=poly[j]
        if (zi>z)!=(zj>z) and x<(xj-xi)*(z-zi)/(zj-zi)+xi:c=not c
        j=i
    return c
def inset_depth(x,z,poly):
    best=1e9
    for i in range(len(poly)):
        (ax,az),(bx,bz)=poly[i],poly[(i+1)%len(poly)]
        dx,dz=bx-ax,bz-az;L=dx*dx+dz*dz;t=max(0,min(1,((x-ax)*dx+(z-az)*dz)/L)) if L else 0
        best=min(best,math.hypot(x-ax-dx*t,z-az-dz*t))
    return best
def samples(r,step=2.0):
    p=r['p']
    for i in range(0,len(p)-2,2):
        ax,az,bx,bz=p[i],p[i+1],p[i+2],p[i+3];n=max(1,int(math.hypot(bx-ax,bz-az)//step))
        for k in range(n): yield ax+(bx-ax)*k/n,az+(bz-az)*k/n
def house_hit(x,z,h,pad):
    dx,dz=x-h['x'],z-h['z']
    if math.hypot(dx,dz)>math.hypot(h['w'],h['d'])/2+pad+1:return False
    hits=[]
    for a in (h['ang'],-h['ang']):
        c,s=math.cos(a),math.sin(a);lx,lz=dx*c-dz*s,dx*s+dz*c
        hits.append(abs(lx)<=h['w']/2+pad and abs(lz)<=h['d']/2+pad)
    return all(hits)      # الاصطلاحان معاً → إيجابيات مؤكدة فقط
def run():
    out={'house':[], 'plot':[]}
    for ri,r in enumerate(R):
        if r['k'] in ('stripe','link','path','walk','parking'): continue
        hh=set();pp={}
        for x,z in samples(r):
            for h in V['houses']:
                if house_hit(x,z,h,r['w']/2): hh.add(h['id'])
            for pl in PL:
                if r.get('to')==pl['id']: continue
                if pip(x,z,pl['poly']) and inset_depth(x,z,pl['poly'])>r['w']/2+3:
                    pp[pl['id']]=pp.get(pl['id'],0)+2
        for h in hh: out['house'].append((ri,r['k'],h))
        for k,v in pp.items(): out['plot'].append((ri,r['k'],k,v))
    return out
if __name__=='__main__':
    o=run()
    print('road×house',len(o['house']),o['house'][:20]);print('road×plot interior',len(o['plot']),o['plot'][:30])
