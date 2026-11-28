from PIL import Image, ImageDraw
import numpy as np, json, math
lab=np.load('lab.npy'); H,W=lab.shape
a=np.array(Image.open('nttr-diagram.png')).astype(int)
r,g,b=a[...,0],a[...,1],a[...,2]
blue=(b>195)&(b-r>12)&(g>170)&(r<225); mag=(r>170)&(g<150)&(b>130)&(r-g>50)
SEEDS={
 'REV NORTH':[(565,140)],'REV SOUTH':[(400,195),(845,173)],'71N':[(50,300)],'4809A':[(130,300)],'ECW':[(205,330)],'ECE':[(295,330)],
 'COYD':[(395,250)],'COYC':[(530,330)],'COYB':[(670,380)],'CALA':[(770,380)],'CALB':[(870,380)],'CALC':[(1050,320)],'ELGIN':[(930,600)],
 '71S':[(75,365)],'74C':[(355,345)],'74B':[(365,413)],'74A':[(387,440)],'COYA':[(585,440)],'76':[(90,420)],'75W':[(190,420)],'75E':[(250,445)],
 'FAC A':[(88,500)],'PAHUTE B':[(255,480)],'PAHUTE A':[(320,470),(322,505)],'4808A':[(485,470)],
 'ECS':[(190,600)],'4808D':[(283,560)],'4808B':[(365,560)],'61A':[(590,600)],'61B':[(640,600)],'ALAMO A':[(690,530),(698,600)],
 '65A':[(500,598)],'65B':[(474,650)],'64A':[(542,650)],'62A':[(618,650)],'ALAMO B':[(696,643),(700,682)],'SALLY':[(770,620)],
 '4808E':[(290,680)],'4808S':[(263,752)],'4808C':[(390,700)],'65C':[(470,730)],'64B':[(543,712)],'62B':[(620,715)],'ALAMO C':[(700,712),(685,765)],
 '63A':[(584,748),(640,748)],'63B':[(620,795)],'63C':[(609,846),(646,844)],'63B HIGH':[(650,875),(610,853),(662,854)],
 '65D':[(450,775)],'64D':[(472,810)],'64C':[(555,785)],
}
MANUAL={'FAC B':[(109,462),(155,462),(205,472),(205,481),(109,481)],'TPECR':[(109,481),(205,481),(212,490),(222,512),(109,512)],'64F':[(548,800),(574,800),(574,812),(566,820),(548,814)]}
def comp_at(x,y):
    for rad in range(0,12):
        best=None
        for dy in range(-rad,rad+1):
            for dx in range(-rad,rad+1):
                k=lab[y+dy,x+dx]
                if k and (blue[y+dy,x+dx] or mag[y+dy,x+dx] or rad>4): return k
    raise Exception(f'no comp near {x},{y}')
owner=np.zeros((H,W),int); names=list(SEEDS)+list(MANUAL)
used={}
for i,n in enumerate(names,1):
    if n in MANUAL:
        m=Image.new('L',(W,H),0); ImageDraw.Draw(m).polygon(MANUAL[n],fill=1); mm=np.array(m)>0
        owner[mm & (owner==0)]=i; continue
    for (x,y) in SEEDS[n]:
        k=comp_at(x,y)
        if k in used and used[k]!=n: print('CLASH',n,used[k],k)
        used[k]=n; owner[(lab==k)&(owner==0)]=i
# fill holes per region (text inside), then grow into unowned non-background pixels (lines) a few px
bg=(r>225)&(g>200)&(b<230)&(r-b>12)   # beige outside
for it in range(4):
    o=owner.copy()
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        sh=np.roll(np.roll(owner,dy,0),dx,1)
        m=(o==0)&(sh>0)&~bg
        o[m]=sh[m]
    owner=o
# hole fill: any unowned pixel fully enclosed by a single region within bbox
for i,n in enumerate(names,1):
    m=owner==i
    if not m.any(): print('EMPTY',n); continue
    ys,xs=np.nonzero(m); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max()
    sub=m[y0:y1+1,x0:x1+1]; free=(owner[y0:y1+1,x0:x1+1]==0)
    # flood from bbox border through free pixels
    reach=np.zeros_like(sub); stack=[(yy,xx) for yy in range(sub.shape[0]) for xx in (0,sub.shape[1]-1)]+[(yy,xx) for xx in range(sub.shape[1]) for yy in (0,sub.shape[0]-1)]
    while stack:
        yy,xx=stack.pop()
        if 0<=yy<sub.shape[0] and 0<=xx<sub.shape[1] and free[yy,xx] and not reach[yy,xx]:
            reach[yy,xx]=1; stack+= [(yy+1,xx),(yy-1,xx),(yy,xx+1),(yy,xx-1)]
    holes=free&~reach.astype(bool)
    owner[y0:y1+1,x0:x1+1][holes]=i
np.save('owner.npy',owner); json.dump(names,open('names.json','w'))
rng=np.random.default_rng(7); col=np.zeros((len(names)+1,3),np.uint8)+240
for i in range(1,len(names)+1): col[i]=rng.integers(70,230,3)
img=Image.fromarray(col[owner]); d=ImageDraw.Draw(img)
for i,n in enumerate(names,1):
    ys,xs=np.nonzero(owner==i)
    if len(xs)==0: continue
    d.text((int(xs.mean())-8,int(ys.mean())-5),n,fill=(0,0,0))
img.save('owner.png'); print('regions',len(names))
