from PIL import Image, ImageDraw
import numpy as np, json, math
owner=np.load('owner.npy'); names=json.load(open('names.json')); H,W=owner.shape
MOA={'REV NORTH','REV SOUTH','COYA','COYB','COYC','COYD','CALA','CALB','CALC','ELGIN','SALLY'}
R=6378137.0
def merc(lon,lat): return (math.radians(lon)*R, math.log(math.tan(math.pi/4+math.radians(lat)/2))*R)
def unmerc(x,y): return (math.degrees(x/R), math.degrees(2*math.atan(math.exp(y/R))-math.pi/2))
# --- image boundary points by class
def boundary(mask):
    m=mask
    e=m & ~(np.roll(m,1,0)&np.roll(m,-1,0)&np.roll(m,1,1)&np.roll(m,-1,1))
    ys,xs=np.nonzero(e); return np.stack([xs,ys],1).astype(float)
ids_moa=[i for i,n in enumerate(names,1) if n in MOA]
moa_mask=np.isin(owner,ids_moa); r_mask=(owner>0)&~moa_mask
# close small gaps
def close(m,k=3):
    for _ in range(k):
        m=m|np.roll(m,1,0)|np.roll(m,-1,0)|np.roll(m,1,1)|np.roll(m,-1,1)
    for _ in range(k):
        m=m&np.roll(m,1,0)&np.roll(m,-1,0)&np.roll(m,1,1)&np.roll(m,-1,1)
    return m
img_r=boundary(close(r_mask)); img_m=boundary(close(moa_mask))
# --- FAA rasters in mercator
faa=json.load(open('faa-sua-raw.geojson'))
RNAMES={'R-4806E','R-4806W','R-4807A','R-4807B','R-4808N','R-4808S','R-4809'}; MNAMES={'DESERT MOA','REVEILLE NORTH MOA','REVEILLE SOUTH MOA'}
polys={'r':[],'m':[]}
for f in faa['features']:
    n=f['properties']['NAME']; k='r' if n in RNAMES else 'm' if n in MNAMES else None
    if not k: continue
    g=f['geometry']; P=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    for p in P: polys[k].append([merc(*c[:2]) for c in p[0]])
allp=[q for k in polys for p in polys[k] for q in p]
X0=min(p[0] for p in allp); Y1=max(p[1] for p in allp); RES=250.0
GW=int((max(p[0] for p in allp)-X0)/RES)+3; GH=int((Y1-min(p[1] for p in allp))/RES)+3
def raster(k, minus=None):
    im=Image.new('L',(GW,GH),0); d=ImageDraw.Draw(im)
    for p in polys[k]: d.polygon([((x-X0)/RES,(Y1-y)/RES) for x,y in p],fill=1)
    m=np.array(im)>0
    return m
fr=raster('r'); fm=raster('m')&~fr   # MOA area outside the restricted areas
def to_xy(pts): return np.stack([X0+pts[:,0]*RES, Y1-pts[:,1]*RES],1)
faa_r=to_xy(boundary(fr)); faa_m=to_xy(boundary(fm))
# --- initial affine from bounding boxes of everything
src=np.vstack([img_r,img_m]); dst=np.vstack([faa_r,faa_m])
def bbox(p): return p.min(0),p.max(0)
(s0,s1),(d0,d1)=bbox(src),bbox(dst)
sx=(d1[0]-d0[0])/(s1[0]-s0[0]); sy=(d1[1]-d0[1])/(s1[1]-s0[1])
A=np.array([[sx,0,d0[0]-s0[0]*sx],[0,-abs(sy),d1[1]+s0[1]*abs(sy)]])
def apply(A,p): return p@A[:,:2].T+A[:,2]
def nearest(a,b):
    idx=np.empty(len(a),int); dist=np.empty(len(a))
    for i in range(0,len(a),500):
        dd=((a[i:i+500,None,:]-b[None,:,:])**2).sum(-1); j=dd.argmin(1); idx[i:i+500]=j; dist[i:i+500]=np.sqrt(dd[np.arange(len(j)),j])
    return idx,dist
rs=img_r[::2]; ms=img_m[::2]
for it in range(40):
    pr=apply(A,rs); pm=apply(A,ms)
    ir,dr=nearest(pr,faa_r); im_,dm=nearest(pm,faa_m)
    S=np.vstack([rs,ms]); D=np.vstack([faa_r[ir],faa_m[im_]]); dist=np.concatenate([dr,dm])
    keep=dist<np.percentile(dist,85)   # ignore outliers
    M=np.hstack([S[keep],np.ones((keep.sum(),1))])
    sol,*_=np.linalg.lstsq(M,D[keep],rcond=None); A=sol.T
    if it%10==9 or it==39: print(f'iter {it+1}: median {np.median(dist):.0f} m, 85th {np.percentile(dist,85):.0f} m, 95th {np.percentile(dist,95):.0f} m')
json.dump(A.tolist(),open('affine.json','w'))
