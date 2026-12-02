"""Reproducible authored plates for the Forest Journey renderer test; this is not ComfyUI."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
import math, random, sys

out=Path(sys.argv[1])
out.mkdir(parents=True,exist_ok=True)
W,H=1440,720
Y,X=np.mgrid[:H,:W].astype(np.float32)
def paint(seed):
    rng=np.random.default_rng(seed)
    return rng.normal(0,.8,(H,W))
def tree(d,x,bottom,h,w,a,r):
    y=bottom-h
    d.polygon([(x-w*1.32,bottom),(x-w*.59,bottom-h*.19),(x-w*.38,y),(x+w*.4,y),(x+w*.45,bottom-h*.13),(x+w*1.26,bottom)],fill=a)
    d.line([(x-w*.43,bottom),(x-w*.23,bottom-h*.39),(x-w*.21,y)],fill=tuple(min(255,c+9) for c in a[:3])+(a[3],),width=max(1,round(w*.17)))
    for j in range(3):
        side=(-1)**j
        y0=y+h*(.22+j*.18)
        d.line([(x,y0),(x+side*w*1.1,y0-h*.13),(x+side*w*2.7,y0-h*r.uniform(.17,.26))],fill=a,width=max(2,int(w*.30)))
def environment():
    rng=random.Random(173)
    glow=(np.sin(X/W*math.tau-.6)+1)/2*np.exp(-((Y/H-.37)*2.2)**2)
    low=np.maximum(0,1-abs(Y/H-.79)*5)
    grain=paint(18)
    rgb=np.stack([8+42*glow+15*low+grain,18+53*glow+21*low+grain,33+58*glow+23*low+grain],axis=-1)
    far=Image.fromarray(np.uint8(rgb.clip(0,255))).convert('RGBA')
    for depth in range(4):
        d=ImageDraw.Draw(far,'RGBA')
        for k in range(22):
            x=34+k*63+rng.randint(-19,19)
            bottom=rng.randint(440,555)+depth*14
            color=(37-depth*4,61-depth*8,68-depth*6,255)
            tree(d,x,bottom,rng.randint(430,660),rng.randint(4,12)+depth,color,rng)
    far.convert('RGB').save(out/'distance.jpg',quality=94)
    mid=Image.new('RGBA',(W,H)); d=ImageDraw.Draw(mid)
    for k in range(16):
        x=49+k*88+rng.randint(-19,19); bottom=rng.randint(524,610)
        tree(d,x,bottom,rng.randint(510,720),rng.randint(10,25),(13,31,35,245),rng)
        for _ in range(7):
            xx=x+rng.randint(-35,35); yy=bottom-rng.randint(0,27)
            d.polygon([(xx-8,yy),(xx,yy-rng.randint(10,37)),(xx+5,yy)],fill=(19,38,39,208))
    for x in range(0,W,8):
        y=int(620+10*math.sin(x/W*math.tau*4)+4*math.sin(x/W*math.tau*13))
        d.line((x,y,x,H),fill=(21,34,37,255),width=8)
        for _ in range(5):
            xx=x+rng.randint(0,7); yy=y+rng.randint(1,100)
            d.line((xx,yy,xx+rng.randint(2,26),yy-rng.randint(0,2)), fill=rng.choice([(33,45,44,255),(28,40,41,255),(41,48,46,255)]),width=1)
    mid.save(out/'mid.png')
    front=Image.new('RGBA',(W,H));d=ImageDraw.Draw(front)
    for k in range(22):
        x=41+k*63+rng.randint(-12,12); height=rng.randint(36,108); facing=rng.choice((-1,1))
        pts=[(x,731),(x+facing*17,731-height*.50),(x+facing*49,731-height)]
        d.line(pts,fill=(11,23,27,245),width=3)
        for j in range(1,8):
            u=j/8
            bx=x+facing*(15*u+38*u*u);by=730-u*height;leaf=(1-u*.75)*26
            for side in (-1,1):
                d.polygon([(bx,by),(bx+side*leaf,by-leaf*.60),(bx+side*leaf*.56,by-leaf*.11)],fill=(12+rng.randint(0,5),25,29,245))
    front.filter(ImageFilter.GaussianBlur(.8)).save(out/'front.png')

def traveler(i):
    # Normalized raster sheets: common canvas, foot anchor, palette, and hand attachment per pose.
    S=2; w,h=318,360
    body=Image.new('RGBA',(w*S,h*S)); deta=Image.new('RGBA',body.size); prop=Image.new('RGBA',body.size)
    phase=i*math.tau/8; lift=int(8*math.cos(phase*2))
    def tools(im):
        d=ImageDraw.Draw(im)
        def coords(seq): return [(round(x*S),round(y*S)) for x,y in seq]
        return (
          lambda seq,col:d.polygon(coords(seq),fill=col),
          lambda seq,col,n=1:d.line(coords(seq),fill=col,width=n*S,joint='curve'),
          lambda box,col:d.ellipse([round(z*S) for z in box],fill=col))
    p,l,e=tools(body)
    def limb(points,thickness,outline,fill):
        l(points,outline,thickness+4);l(points,fill,thickness)
    drop=lift*.45
    for leg,dark in ((0,True),(math.pi,False)):
        phi=phase+leg; hip=(158,208+drop); step=42*math.cos(phi); elevation=max(0,math.sin(phi))*20
        knee=(152+step*.66+12*max(0,math.sin(phi)),257-elevation*.60)
        foot=(156+step,312-elevation)
        limb([hip,knee,foot],24 if dark else 26,(22,25,29,255),(54,61,58,255) if dark else (78,82,67,255))
        l([(knee[0]+6,knee[1]),(foot[0]+6,foot[1]-4)],(110,106,79,255),2)
        x,y=foot
        p([(x-13,y-11),(x+11,y-10),(x+15,y+3),(x+29,y+8),(x+29,y+13),(x-16,y+13)],(27,22,23,255))
        l([(x-15,y+12),(x+27,y+12)],(125,86,54,255),2)
    back=math.sin(phase)*5
    p([(139,95+drop),(171,98+drop),(185,125+drop),(183,165),(193,222),(164,234),(128,226),(112+back,229),(132,167),(123,122)],(38,28,28,255))
    p([(140,99+drop),(170,102+drop),(181,126+drop),(177,161),(189,219),(165,229),(132+back*.4,223),(117+back,224),(136,164),(128,119)],(116,62,38,255))
    p([(140,104+drop),(159,111+drop),(152,165),(147,208),(119+back,221),(136,161),(127,124)],(67,43,33,255))
    p([(164,112+drop),(175,121+drop),(173,165),(187,216),(162,227),(156,210),(162,160)],(143,78,44,255))
    l([(170,113+drop),(173,153),(170,174),(185,219)],(190,116,66,255),2)
    l([(136,163),(151,166),(178,162)],(40,29,30,255),8)
    p([(167,158),(178,157),(180,165),(168,168)],(139,103,58,255))
    p([(126,120+drop),(143,124+drop),(138,158),(122,174),(112,171),(117,143)],(54,46,38,255))
    y=drop
    p([(132,108+y),(128,76+y),(134,57+y),(150,40+y),(169,38+y),(190,51+y),(194,68+y),(186,85+y),(179,101+y),(157,115+y)],(36,44,40,255))
    p([(132,101+y),(132,76+y),(142,56+y),(156,45+y),(174,45+y),(189,56+y),(189,63+y),(174,58+y),(166,71+y),(164,92+y),(177,108+y),(154,112+y)],(68,82,60,255))
    l([(134,72+y),(145,55+y),(156,45+y),(175,46+y),(189,56+y)],(121,126,79,255),2)
    p([(173,61+y),(186,62+y),(191,74+y),(198,81+y),(192,86+y),(194,90+y),(188,99+y),(175,99+y),(164,91+y),(165,78+y)],(183,128,84,255))
    p([(168,78+y),(175,84+y),(189,85+y),(194,90+y),(188,99+y),(175,100+y),(165,91+y)],(112,75,58,255))
    l([(183,75+y),(189,75+y)],(35,29,27,255),2)
    l([(182,70+y),(189,71+y)],(82,49,35,255),2)
    l([(187,91+y),(192,91+y)],(66,41,39,255),1)
    # Arm and lantern move with the same cycle, without separate hand placement.
    arm=math.sin(phase)*13; elbow=(170+arm*.35,151+y); hand=(207+arm,143+y)
    limb([(153,122+y),elbow,hand],19,(51,34,30,255),(114,64,40,255))
    l([(157,121+y),(elbow[0]+3,elbow[1]-3),(hand[0]-4,hand[1]-2)],(158,92,53,255),2)
    e((hand[0]-2,hand[1]-4,hand[0]+8,hand[1]+5),(192,135,82,255))
    pp,pl,pe=tools(prop); x,y=hand; j=math.sin(phase-.48)*8
    pl([(x+2,y+3),(x+3+j*.45,y+14),(x+j,y+22)],(120,82,45,255),2)
    x+=j; y+=35
    pp([(x-9,y-13),(x+9,y-13),(x+15,y-4),(x+10,y+12),(x-10,y+12),(x-15,y-4)],(56,37,23,255))
    pp([(x-8,y-7),(x+8,y-7),(x+10,y+6),(x+6,y+10),(x-7,y+10),(x-10,y+5)],(255,164,51,255))
    pe((x-5,y-5,x+6,y+7),(255,226,147,255))
    pl([(x-12,y+9),(x+12,y+9)],(109,67,33,255),3)
    pl([(x-12,y-8),(x+12,y-8)],(157,108,48,255),3)
    a,b,_=tools(deta); y=drop
    a([(180,67+y),(189,69+y),(189,72+y),(180,71+y)],(183,128,84,255))
    b([(181,68+y),(188,72+y)],(71,45,33,255),2)
    body.resize((w,h),Image.Resampling.LANCZOS).save(out/f'walk-{i}.png')
    prop.resize((w,h),Image.Resampling.LANCZOS).save(out/f'lantern-{i}.png')
    deta.resize((w,h),Image.Resampling.LANCZOS).save(out/f'reaction-{i}.png')

environment()
for i in range(8): traveler(i)
