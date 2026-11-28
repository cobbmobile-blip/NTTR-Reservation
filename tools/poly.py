import numpy as np, json, math
exec(open('geo.py').read().split('# --- initial affine')[0])   # reuse loaders (owner, names, FAA boundaries, merc)
A=np.array(json.load(open('affine.json')))
def apply(p): return np.asarray(p,float)@A[:,:2].T+A[:,2]
def trace(mask):
    # largest component, Moore-neighbour outer contour
    H,W=mask.shape
    lab=np.zeros_like(mask,int); best=None; n=0
    for y,x in zip(*np.nonzero(mask)):
        if lab[y,x]: continue
        n+=1; st=[(y,x)]; lab[y,x]=n; cnt=0
        while st:
            yy,xx=st.pop(); cnt+=1
            for a,b in ((yy+1,xx),(yy-1,xx),(yy,xx+1),(yy,xx-1)):
                if 0<=a<H and 0<=b<W and mask[a,b] and not lab[a,b]: lab[a,b]=n; st.append((a,b))
        if not best or cnt>best[1]: best=(n,cnt)
    m=lab==best[0]
    ys,xs=np.nonzero(m); y0=ys.min(); x0=xs[ys==y0].min()
    dirs=[(0,-1),(-1,-1),(-1,0),(-1,1),(0,1),(1,1),(1,0),(1,-1)]  # (dy,dx) clockwise starting W
    pts=[(x0,y0)]; cy,cx=y0,x0; back=0
    for _ in range(200000):
        found=False
        for k in range(8):
            d=(back+1+k)%8; dy,dx=dirs[d]; ny,nx=cy+dy,cx+dx
            if 0<=ny<H and 0<=nx<W and m[ny,nx]:
                back=(d+4)%8; cy,cx=ny,nx; found=True; break
        if not found or (cy,cx)==(y0,x0): break
        pts.append((cx,cy))
    return pts
def dp(pts,tol):
    pts=np.asarray(pts,float)
    if len(pts)<3: return pts
    a,b=pts[0],pts[-1]; ab=b-a; L=np.hypot(*ab)
    d=np.abs(np.cross(ab,pts-a))/L if L>0 else np.hypot(*(pts-a).T)
    i=d.argmax()
    if d[i]>tol: return np.vstack([dp(pts[:i+1],tol)[:-1],dp(pts[i:],tol)])
    return np.vstack([a,b])
def simplify_ring(pts,tol):
    pts=np.asarray(pts,float); far=np.argmax(np.hypot(*(pts-pts[0]).T))
    return np.vstack([dp(pts[:far+1],tol)[:-1],dp(np.vstack([pts[far:],pts[:1]]),tol)[:-1]])
faa_all=np.vstack([faa_r,faa_m])
feats=[]
for i,n in enumerate(names,1):
    m=owner==i
    if m.sum()<20: print('skip',n); continue
    ring=simplify_ring(trace(m),1.1)
    xy=apply(ring+0.5)
    # snap vertices within 450 m of an FAA boundary onto it
    for j in range(0,len(xy)):
        dd=np.hypot(*(faa_all-xy[j]).T); k=dd.argmin()
        if dd[k]<450: xy[j]=faa_all[k]
    ll=[[round(c,5) for c in unmerc(x,y)] for x,y in xy]; ll.append(ll[0])
    feats.append({'type':'Feature','properties':{'name':n,'kind':'MOA' if n in MOA else 'Restricted'},'geometry':{'type':'Polygon','coordinates':[ll]}})
json.dump({'type':'FeatureCollection','properties':{'source':'NTTR sub-range diagram supplied by the v366th, fitted to the FAA special use airspace boundaries (median fit error ~250 m)'},'features':feats},open('../src/data/nttr-ranges.json','w'),separators=(',',':'))
print(len(feats),'features')
