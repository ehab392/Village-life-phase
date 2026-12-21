"""يملأ فجوات الإنارة على شوارع القرية (الحلقة الخارجية/الطرق التي تبعد >30م عن أقرب عمود). idempotent: يقرأ من النسخة الأصلية."""
import json, math, os, shutil, sys
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC=os.path.join(ROOT,'village_v2.json'); BAK=os.path.join(ROOT,'_backup_village_v2.before_lamps_v3.json')
if not os.path.exists(BAK): shutil.copyfile(SRC,BAK)
V=json.load(open(BAK)); R=json.load(open(os.path.join(ROOT,'world_roads_v2.json')))['roads']
lamps=[list(l) for l in V['lamps']]; added=[]
SPACING=28; FAR=30; MINGAP=14
def near_house(x,z,pad=4.0):
    for h in V['houses']:
        if math.hypot(x-h['x'],z-h['z'])<math.hypot(h['w'],h['d'])/2+pad: return True
    return False
def road_dist(x,z,skip):
    best=1e9
    for ri,r in enumerate(R):
        if r['k'] in ('stripe','link','parking','walk','path') or ri==skip: continue
        p=r['p']
        for i in range(0,len(p)-2,2):
            dx,dz=p[i+2]-p[i],p[i+3]-p[i+1];L=dx*dx+dz*dz
            t=max(0,min(1,((x-p[i])*dx+(z-p[i+1])*dz)/L)) if L else 0
            d=math.hypot(x-p[i]-dx*t,z-p[i+1]-dz*t)-r['w']/2
            if d<best:best=d
    return best
for ri,r in enumerate(R):
    if r['k']!='village': continue
    p=r['p']; acc=0
    for i in range(0,len(p)-2,2):
        ax,az,bx,bz=p[i],p[i+1],p[i+2],p[i+3];L=math.hypot(bx-ax,bz-az)
        if L<1e-6: continue
        nx,nz=-(bz-az)/L,(bx-ax)/L
        n=max(1,int(L//2))
        for k in range(n):
            acc+=L/n
            if acc<SPACING: continue
            x=ax+(bx-ax)*k/n; z=az+(bz-az)*k/n
            if min(math.hypot(x-a,z-b) for a,b in lamps)<=FAR: continue
            for side in (1,-1):
                off=r['w']/2+2.5
                lx,lz=x+nx*off*side,z+nz*off*side
                if near_house(lx,lz): continue
                if road_dist(lx,lz,ri)<1.5: continue
                if min(math.hypot(lx-a,lz-b) for a,b in lamps)<MINGAP: continue
                lamps.append([round(lx,1),round(lz,1)]); added.append((ri,round(lx),round(lz))); acc=0; break
V['lamps']=lamps
if '--check' not in sys.argv: json.dump(V,open(SRC,'w'),separators=(',',':'),ensure_ascii=False)
print('lamps before',len(json.load(open(BAK))['lamps']),'added',len(added),'total',len(lamps))
