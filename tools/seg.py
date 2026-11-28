from PIL import Image, ImageDraw
import numpy as np, json, collections
a=np.array(Image.open('nttr-diagram.png')).astype(int)
H,W=a.shape[:2]
r,g,b=a[...,0],a[...,1],a[...,2]
mx=a.max(-1); mn=a.min(-1)
blue=(b>195)&(b-r>12)&(g>170)&(r<225)
mag=(r>170)&(g<150)&(b>130)&(r-g>50)
black=mx<60
white=mn>232
passable=blue|mag|black|white
# legend box and scale bar area excluded
passable[790:,:400]=False
# Boundary lines hidden under labels, redrawn from zoomed crops.
from PIL import ImageDraw as _D
bar=Image.new('L',(W,H),0); dd=_D.Draw(bar)
for line in [[(45,462),(155,462)],[(109,462),(109,482)],[(205,472),(212,490),(222,512)],[(300,456),(300,514)],[(342,479),(344,514)],
             [(661,498),(661,640)],[(572,741),(665,741)],[(588,837),(667,837)],[(596,850),(667,850)],[(665,696),(665,746)]]:
    dd.line(line,fill=255,width=3)
passable&=~(np.array(bar)>0)
lab=np.zeros((H,W),int); n=0
sizes={}
for y0 in range(H):
    for x0 in range(W):
        if passable[y0,x0] and lab[y0,x0]==0:
            n+=1; q=collections.deque([(y0,x0)]); lab[y0,x0]=n; cnt=0; isfill=0
            while q:
                y,x=q.popleft(); cnt+=1; isfill+= blue[y,x] or mag[y,x]
                for yy,xx in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
                    if 0<=yy<H and 0<=xx<W and passable[yy,xx] and lab[yy,xx]==0:
                        lab[yy,xx]=n; q.append((yy,xx))
            sizes[n]=(cnt,isfill)
keep=[k for k,(c,f) in sizes.items() if f>25]
print('components',n,'kept',len(keep))
np.save('lab.npy',lab)
# render
rng=np.random.default_rng(3)
col=np.zeros((n+1,3),np.uint8)+235
for k in keep: col[k]=rng.integers(60,230,3)
img=Image.fromarray(col[lab]); d=ImageDraw.Draw(img)
info={}
for k in keep:
    ys,xs=np.nonzero(lab==k)
    # label point: pixel of region farthest inside approx = median
    cy,cx=int(np.median(ys)),int(np.median(xs))
    if lab[cy,cx]!=k:
        i=np.argmin((ys-cy)**2+(xs-cx)**2); cy,cx=ys[i],xs[i]
    info[k]=dict(px=int(cx),py=int(cy),area=int(len(ys)),mag=bool(mag[ys,xs].mean()>0.5))
    d.text((cx-6,cy-5),str(k),fill=(0,0,0))
img.save('components.png')
json.dump(info,open('components.json','w'))
