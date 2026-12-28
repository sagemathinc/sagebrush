"""Ticks and their labels on the far side of an Axes, by tick_params, tick_right, rcParams and twinx; clear and reset; titles.
Each case prints rows and columns of the picture where something red is (first and last), and the texts drawn: printed
the same way by Matplotlib 3.11.1 (python3 test/mpl_tick_sides_cases.py > test/mpl_tick_sides_cases.out) and by Sagebrush
(test/mpl-tick-sides.test.ts, within a few pixels).
"""
import matplotlib as mpl; mpl.use('Agg')
import matplotlib.pyplot as plt, numpy as np, io, re, sys
mpl.rcParams['svg.fonttype']='none'
def arr(f):
    b=io.BytesIO(); f.savefig(b,format='png',dpi=100); b.seek(0); return (plt.imread(b)*255+.5).astype(int)
def rows(m): 
    i=np.where(m.any(1))[0]; j=np.where(m.any(0))[0]
    return (int(i[0]),int(i[-1]),int(j[0]),int(j[-1])) if len(i) else None
def px(f):
    b=arr(f).astype(int); return rows((b[...,0]>170)&(b[...,1]<110)&(b[...,2]<110))
def svg(f):
    b=io.StringIO(); f.savefig(b,format='svg'); return [re.sub('<[^>]*>','',t) for t in re.findall(r'<text[^>]*>(.*?)</text>',b.getvalue(),re.S)]
def XY(x):
    f=plt.figure(figsize=(4,3)); a=f.add_axes([.25,.25,.5,.5]); (a.set_xticks if x else a.set_yticks)([.5],['AA']); (a.set_yticks if x else a.set_xticks)([]); return f,a
def C(v=1):
    f=plt.figure(figsize=(4,3)); h=f.add_axes([0,0,.1,.1]); h.set_visible(False); im=h.imshow([[0.,v]],cmap='gray'); a=f.add_axes([.45,.2,.1,.6]); c=f.colorbar(im,cax=a,ticks=[v/2]); return f,a,c
def show(n,f):
    try: print(n,f())
    except Exception as e: print(n,type(e).__name__,str(e)[:140])
def c1(k,v=1e-9):
    f,a,c=C(v); a.tick_params(**k); return svg(f)
show(1,lambda:c1(dict(labelright=False,labelleft=True))); show(1,lambda:c1(dict(reset=True))); show(1,lambda:c1({}))
show(1,lambda:c1(dict(left=True,labelleft=True,right=False,labelright=False),1e6)); show(1,lambda:c1(dict(labelright=False,labelleft=True),1e8))
import itertools
def c9(x,k):
    f,a=XY(x); a.tick_params(colors='red',**k); return k,px(f),svg(f)
for l,r,ll,lr in itertools.product((True,False),repeat=4):
    show(9,lambda:c9(0,dict(left=l,right=r,labelleft=ll,labelright=lr))); show(10,lambda:c9(1,dict(bottom=l,top=r,labelbottom=ll,labeltop=lr)))
def c10(k,x=1):
    f,a=XY(x); a.tick_params(color='red',**k); return k,px(f),svg(f)
for k in (dict(top=True,bottom=False),dict(top=True),dict(bottom=False),dict(labeltop=True),dict(labeltop=True,labelbottom=False)): show(10,lambda:c10(k))
for k in (dict(right=True,left=False),dict(right=True),dict(labelright=True),dict(labelright=True,labelleft=False)): show(9,lambda:c10(k,0))
def auto(k,ax):
    f=plt.figure(figsize=(4,3)); a=f.add_axes([.25,.25,.5,.5]); a.plot([0,1]); a.tick_params(axis=ax,colors='red',**k); return px(f),sorted(svg(f))
for k in (dict(left=False,right=True,labelleft=False,labelright=True),dict(right=True),dict(labelright=True)): show(9,lambda:auto(k,'y'))
for k in (dict(top=True,bottom=False,labeltop=True,labelbottom=False),dict(top=True),dict(labeltop=True)): show(10,lambda:auto(k,'x'))
def c11():
    f,a=XY(1); a.tick_params(labeltop=True); a.tick_params(reset=True); return svg(f)
show(11,c11)
def c12():
    f,a=XY(1); a.tick_params(labelbottom=False); a.clear(); a.set_xticks([.5],['AA']); return svg(f)
show(12,c12)
def c16():
    f=plt.figure(figsize=(4,3)); a=f.add_axes([.25,.25,.5,.5]); a.plot([0,1]); plt.tick_params(colors='red'); return px(f)
show(16,c16)
for k in (dict(colour='red'),dict(bogus=1)): show(20,lambda:c9(1,k))
def st(s,k={},yl=(0,1),**kw):
    f=plt.figure(figsize=(4,3)); a=f.add_axes([.2,.2,.6,.5]); t=f.suptitle(s,**kw); b=arr(f).astype(int)[:58]; m=b.sum(2)<255+3*60; return s,kw,rows(m),svg(f)[-2:]
for s,kw in (("AAA\nBBB",{}),("AAA\nBBB",{'color':'red'}),("AAA\nBBB",{'fontsize':9}),("AAA\nBBB",{'x':.2,'ha':'left'}),("AAA\nBBB",{'y':.9}),("AAA\nBBB",{'va':'bottom','y':.9})): show('st',lambda:st(s,**kw))
def layout(g):
    f,a=plt.subplots(figsize=(4,3)); f.suptitle("AAA\nBBB"); a.set_title("T"); getattr(f,g)() if g!='c' else f.set_layout_engine('constrained'); f.canvas.draw(); return g,[round(float(v)*s) for v,s in zip(a.get_position().bounds,(400,300)*2)]
show('st',lambda:layout('tight_layout'))
def sup(n):
    f=plt.figure(figsize=(4,3)); f.add_axes([.3,.3,.5,.5]); getattr(f,n)("AAA\nBBB",color='red'); return n,px(f)
show('st',lambda:sup('suptitle'))


# rcParams, twins, minor ticks, resets
mpl.rcParams.update({"xtick.major.size":9,"ytick.major.size":9,"xtick.minor.size":6,"ytick.minor.size":6})
def sides(f,a):
    b=arr(f); r=(b[...,0]-b[...,1]>45); B=[]
    for m in (r[:73],r[229:],r[:,:97],r[:,304:],r[78:223,103:298]): t=rows(m); B.append(t and [t[1]-t[0]+1,t[3]-t[2]+1])
    return B,svg(f)
def mk(rc={},tw=False,how=lambda f,a,b:None,log=False,minor=True):
    with plt.rc_context(rc):
        f=plt.figure(figsize=(4,3)); a=f.add_axes([.25,.25,.5,.5])
        a.set_xticks([.5],['AA']); a.set_yticks([.5],['BB'])
        if minor: a.set_xticks([.25],['c'],minor=True); a.set_yticks([.25],['d'],minor=True)
        a.tick_params(colors='red',which='both'); b=None
        if tw:
            b=a.twinx(); b.set_yticks([.7],['ZZ']); b.set_yticks([.2],['e'],minor=True); b.tick_params(colors='red',which='both')
        how(f,a,b); return sides(f,a)
E1=[{'xtick.top':True},{'ytick.right':True},{'xtick.top':True,'ytick.right':True,'xtick.direction':'in','ytick.direction':'in'},{'xtick.labeltop':True},{'ytick.labelright':True,'ytick.labelleft':False},{'xtick.bottom':False},{'ytick.left':False},{'xtick.labelbottom':False},{'ytick.right':True,'ytick.minor.right':False},{'xtick.top':True,'xtick.major.top':False},{'xtick.minor.bottom':False}]
for rc in E1:
    show('rc',lambda:(rc,mk(rc))); show('rc twin',lambda:(rc,mk(rc,True)))
    show('rc reset',lambda:(rc,mk(rc,how=lambda f,a,b:a.tick_params(reset=True,colors='red')))); show('rc clear',lambda:(rc,mk(rc,how=lambda f,a,b:(a.clear(),a.set_xticks([.5],['AA']),a.set_yticks([])))))
H={'both in':lambda f,a,b:a.tick_params(which='both',direction='in',top=True,right=True),'minor':lambda f,a,b:a.tick_params(which='minor',top=True,right=True,labelright=True,labeltop=True),'minor off':lambda f,a,b:a.tick_params(which='minor',left=False,labelleft=False,labelright=True),
 'reset':lambda f,a,b:a.tick_params(reset=True,colors='red'),'reset minor':lambda f,a,b:a.tick_params(reset=True,which='minor',colors='red'),'reset both':lambda f,a,b:a.tick_params(reset=True,which='both',colors='red'),'labeltop reset':lambda f,a,b:(a.tick_params(labeltop=True,labelright=True),a.tick_params(reset=True,colors='red')),
 'size':lambda f,a,b:a.tick_params(right=True,labelright=True,top=True,length=10,width=3,labelsize=14,pad=8),'rot':lambda f,a,b:a.tick_params(labelright=True,labelrotation=45),'inout':lambda f,a,b:a.tick_params(which='both',direction='inout',top=True,right=True,length=9)}
for n,h in H.items():
    show(n,lambda:mk(how=h)); show(n+' twin',lambda:mk(tw=True,how=h)); show(n+' on twin',lambda:mk(tw=True,how=lambda f,a,b:h(f,b,a)))
    show(n+' then twin',lambda:mk(how=lambda f,a,b:(h(f,a,b),a.twinx().set_yticks([]))))
for k in ('AA\nBB',): 
  for kw in (dict(right=True,labelright=True),dict(labelright=True,labelleft=False),dict(top=True,labeltop=True)):
    def tb():
        f=plt.figure(figsize=(4,3)); a=f.add_axes([.25,.25,.5,.5]); a.set_yticks([.5],['WWWW']); a.set_xticks([.5],['WW']); a.tick_params(**kw); b=io.BytesIO(); f.savefig(b,format='png',dpi=100,bbox_inches='tight'); b.seek(0); return kw,plt.imread(b).shape
    show('tight',tb)
    def tl():
        f,a=plt.subplots(figsize=(4,3)); a.set_yticks([.5],['WWWW']); a.set_xticks([.5],['WW']); a.tick_params(**kw); a.set_title('T'); f.tight_layout(); return kw,[round(float(v)*s) for v,s in zip(a.get_position().bounds,(400,300)*2)]
    show('layout',tl)
def sm():
    f,ax=plt.subplots(2,2,figsize=(4,3),sharex=True,sharey=True); ax[0,0].plot([1e6,3e6],[1e6,3e6]); [a.tick_params(top=True,right=True,labelright=True,which='both') for a in ax.flat]; return sorted(svg(f))
show('shared',sm)
for n,h in H.items():
  for tw in (0,1):
    def tl2():
        f,ax=plt.subplots(1,2,figsize=(6,3)); a=ax[0]; a.set_yticks([.5],['WWWW']); a.set_xticks([.5],['WW']); a.set_yticks([.2],['QQQQQ'],minor=True); a.set_ylabel('L'); a.set_title('T'); b=None
        if tw: b=a.twinx(); b.set_yticks([.5],['ZZZ']); b.set_ylabel('R'); h(f,b,a)
        else: h(f,a,None)
        f.tight_layout(); return [[round(float(v)*s) for v,s in zip(x.get_position().bounds,(600,300)*2)] for x in ax]
    show('layout '+n+str(tw),tl2)


# clear() and reset=True
def go(k,do='clear'):
    f=plt.figure(figsize=(4,3)); a=f.add_axes([.25,.25,.5,.5]); a.tick_params(**k)
    if do=='clear': a.clear()
    if do=='reset': a.tick_params(reset=True)
    a.set_xticks([.5],['AA']); a.set_yticks([.5],['BB']); a.set_xticks([.25],minor=True)
    b=arr(f); m=b[...,:3].sum(2)<600; m[72:229,97:304]=False; r=b[...,0]-b[...,1]>45
    return do,k,rows(m[:72]) ,rows(m[229:]),rows(m[:,:97]),rows(m[:,304:]),rows(r),svg(f)
K=[{},dict(labelbottom=False),dict(length=12),dict(length=12,which='both'),dict(colors='red'),dict(color='red'),dict(labelcolor='red'),dict(labelsize=20),dict(pad=15),dict(direction='in'),dict(width=5),dict(top=True,right=True),dict(labelrotation=45),dict(left=False),dict(labeltop=True),dict(labelright=True,labelleft=False),dict(top=True,which='both')]
for d in ('none','clear','reset'):
    for k in K: show(d,lambda:go(k,d))


# a reset with sides turned off, minor labels of another size on the right, colorbars' sides, a twin's twin
import itertools
def G():
    f=plt.figure(figsize=(4,4),dpi=100); a=f.add_axes([.25,.25,.5,.5]); a.set_xticks([]); a.set_yticks([]); return f,a
def red(f):
    m=arr(f); return rows(m[...,0]-m[...,1]>102)
for ax,(p,q) in dict(x=('bottom','top'),y=('left','right')).items():
    for u,v,w,z in itertools.product((None,False,True),(None,False),('major','both'),(0,1)):
        def rs():
            f,a=G(); b=a.twinx() if z else a; b.set_yticks([]); t=b.set_xticks if ax=='x' else b.set_yticks; t([.5]); t([.3],minor=True)
            b.tick_params(axis=ax,which=w,reset=True,color='red',length=15,width=3,**{n:s for n,s in ((p,u),(q,v)) if s is not None}); return red(f)
        show('off %s %s %s %s %d'%(ax,u,v,w,z),rs)
for s,r,sd in itertools.product((6,20),(0,45,90),('left','right')):
    def ml():
        f,a=G(); a.set_yticks([.5],['LONG'],minor=True); a.tick_params(axis='y',labelsize=14)
        a.tick_params(axis='y',which='minor',labelright=sd=='right',labelleft=sd=='left',labelcolor='red',labelsize=s,labelrotation=r); return red(f)
    show('minor label %s %s %s'%(s,r,sd),ml)
for loc,(p,q) in dict(top=('top','bottom'),bottom=('bottom','top'),left=('left','right'),right=('right','left')).items():
    for m,r,(u,v),lab in itertools.product((0,1),(False,True),((None,None),(False,True),(True,False),(None,False)),('','label')):
        def cb():
            f,a=G(); h=f.add_axes([0,0,.05,.05]); h.set_visible(False); f.colorbar(h.imshow([[0.,1.]]),cax=a,location=loc,ticks=[.5]); ax='x' if loc in('top','bottom') else 'y'
            if m: (a.set_xticks if ax=='x' else a.set_yticks)([.25],['c'],minor=True)
            k={lab+n:s for n,s in ((p,u),(q,v)) if s is not None}
            a.tick_params(axis=ax,which='minor' if m else 'major',colors='red',length=15,width=3,labelsize=16,**k,**({'reset':True} if r else {})); return red(f)
        show('bar %s %s %s %s %s %s'%(loc,m,r,u,v,lab),cb)
for off in (False,True):
    def tt():
        f,a=G(); b=a.twinx(); b.set_yticks([.5],['ABC']); b.tick_params(labelright=not off); c=b.twinx(); c.set_yticks([.7],['QQ']); b.tick_params(axis='y',labelcolor='red',color='red',width=3); return red(f),svg(f)
    show('twin of a twin %s'%off,tt)
def cb(s,side='',minor=False,how='ticks',**k):
    # (va='center_baseline': the tick at half the ascent below the top of the label's box, the turned box's too)
    f=plt.figure(figsize=(6,5)); a=f.add_axes([.3,.35,.4,.3]); a.set_xlim(0,1); a.set_yticks([]); k=dict(va='center_baseline',fontsize=12 if '\n' in s else 24,color='red',**k)
    if how=='labels': a.set_xticks([.5]); a.set_xticklabels([s],**k)
    elif how=='plt': plt.xticks([.5],[s],**k)
    else: a.set_xticks([]); a.set_xticks([.5],[s],minor=minor,**k)
    if side: a.tick_params(axis='x',which='minor' if minor else 'major',labeltop=True,labelbottom=side=='both')
    return s,side,minor,how,sorted((n,v) for n,v in k.items() if n in ('ha','rotation','rotation_mode')),px(f)
for s,mode,rot in itertools.product(('AAA','HHHHH','AA\nBB'),('default','anchor'),(0,30,90,135,180,270)): show('cb',lambda:cb(s,rotation=rot,rotation_mode=mode))
for ha,side,mode,rot in itertools.product(('left','right'),('','top','both'),('default','anchor'),(45,-60,90)): show('cb',lambda:cb('HHHH',side,ha=ha,rotation=rot,rotation_mode=mode))
for k in (dict(minor=True),dict(how='labels'),dict(how='plt'),dict(minor=True,side='top')): show('cb',lambda:cb('HHHH',rotation=90,**k))
