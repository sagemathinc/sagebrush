"""Artists placed by transforms, clip_on, the tight box of arrows, labels of two lines, and lines and fills with values of 0 or less on log axes.
Each case prints rows and columns of the picture where something red is (first and last), and the texts drawn: printed
the same way by Matplotlib 3.11.1 (python3 test/mpl_transforms_log_cases.py > test/mpl_transforms_log_cases.out) and by Sagebrush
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
from matplotlib.patches import FancyArrowPatch, Rectangle
from matplotlib.transforms import IdentityTransform
def F():
    f=plt.figure(figsize=(4,4),dpi=100); a=f.add_axes([.25,.25,.5,.5]); a.set_axis_off(); return f,a
def red(f,**k):
    b=io.BytesIO(); f.savefig(b,format='png',dpi=100,**k); b.seek(0); m=(plt.imread(b)*255+.5).astype(int); return m.shape[:2],rows(m[...,0]-m[...,1]>90)
def show(n,f):
    try: print(n,f())
    except Exception as e: print(n,type(e).__name__,str(e)[:140])
def lim(a): a.set_xlim(0,2); a.set_ylim(0,2)
def c3(t,xy=(.5,.5),**k):
    f,a=F(); lim(a); n=a.annotate("H",xy,color='r',weight='bold',**k); n.set_transform(t(f,a)); return red(f)
show('3 axes',lambda:c3(lambda f,a:a.transAxes)); show('3 fig',lambda:c3(lambda f,a:f.transFigure)); show('3 data',lambda:c3(lambda f,a:a.transData,(1.5,1.5))); show('3 id',lambda:c3(lambda f,a:IdentityTransform(),(100,100))); show('3 none',lambda:c3(lambda f,a:None,(100,100)))
show('3 text',lambda:c3(lambda f,a:a.transAxes,xytext=(.2,.2),arrowprops=dict(arrowstyle='-',color='r')))
show('3 off',lambda:c3(lambda f,a:a.transAxes,xytext=(20,20),textcoords='offset points'))
show('3 kw',lambda:(lambda f,a:(lim(a),a.annotate("H",(.5,.5),color='r',weight='bold',transform=a.transAxes),red(f))[-1])(*F()))
show('3 text()',lambda:(lambda f,a:(lim(a),a.text(.5,.5,"H",color='r',weight='bold').set_transform(a.transAxes),red(f))[-1])(*F()))
for u,v in ((True,False),(False,True),(None,False),(True,None)):
    def c4():
        f,a=F(); lim(a); n=a.annotate("HHH",(-.25,.5),annotation_clip=False,color='r',weight='bold',**({} if u is None else {'clip_on':u}))
        if v is not None: n.set_clip_on(v)
        return red(f)
    show('4 %s %s'%(u,v),c4)
def c5(w):
    f,a=F(); a.set_xscale('log'); a.set_xlim(.1,10); a.set_ylim(0,1); X=a.get_xaxis_transform(); 
    if w==0: a.plot([0,1],[.5,.5],'r',lw=4,transform=X,clip_on=False)
    if w==1: a.plot([.1,1],[.5,.5],'r',lw=4,transform=X)
    if w==2: a.plot([1,10],[.2,.8],'r',lw=4,transform=X,clip_on=False)
    if w==3: a.plot([-1,1],[.5,.5],'r',lw=4,transform=X)
    return red(f)
for w in range(4): show('5 %d'%w,lambda:c5(w))
def c10(w):
    f,a=F(); lim(a); A=a.transAxes
    if w==0: a.add_patch(FancyArrowPatch((-.25,.25),(.75,.75),arrowstyle='-',shrinkA=0,shrinkB=0,transform=A,color='r',lw=4,clip_on=False))
    if w==1: a.add_patch(FancyArrowPatch((-.25,.25),(1.2,.75),arrowstyle='->',mutation_scale=20,transform=A,color='r',lw=2,clip_on=False))
    if w==2: a.add_patch(Rectangle((-.2,.2),.4,.4,transform=A,color='r',clip_on=False))
    if w==3: a.plot([-.3,.5],[.5,.5],'r',transform=A,clip_on=False)
    if w==4: a.annotate('',(-.3,.5),(.5,.5),xycoords='axes fraction',arrowprops=dict(arrowstyle='->',color='r'),annotation_clip=False)
    if w==5: a.add_patch(FancyArrowPatch((-.5,.25),(1,1),color='r',lw=4,clip_on=False))
    if w==6: a.add_patch(FancyArrowPatch((-.5,.25),(1,1),color='r',lw=4))
    if w==7: a.arrow(-.5,.5,1,0,color='r',clip_on=False)
    return red(f,bbox_inches='tight',pad_inches=.1)
for w in range(8): show('10 %d'%w,lambda:c10(w))
def c12(t,h=None,**k):
    import warnings; warnings.simplefilter('error')
    f,a=F(); lim(a); r=a.hist(h or [150],color='r',transform=t(f,a),**k); return red(f),[float(v) for v in a.get_xlim()+a.get_ylim()]
show('12 none',lambda:c12(lambda f,a:None,bins=[100,200],weights=[150],clip_on=False)); show('12 axes',lambda:c12(lambda f,a:a.transAxes,[.3,.6,.7],bins=[0,.5,1],density=True)); show('12 blend',lambda:c12(lambda f,a:a.get_xaxis_transform(),[.3,.6,.7,1.2],bins=[0,.5,1,1.5],density=True)); show('12 step',lambda:c12(lambda f,a:a.transAxes,[.3,.6,.7],bins=[0,.5,1],density=True,histtype='step',lw=3)); show('12 data',lambda:c12(lambda f,a:a.transData,[.3,.6,.7],bins=3))
def c20(k):
    f,a=F(); l=k(a); r=[l.get_clip_on()]; l.set_clip_on(not r[0]); return r+[l.get_clip_on()]
for n,k in dict(plot=lambda a:a.plot([1],[1])[0],off=lambda a:a.plot([1],[1],clip_on=False)[0],text=lambda a:a.text(1,1,'x'),ann=lambda a:a.annotate('x',(1,1)),sc=lambda a:a.scatter([1],[1]),scoff=lambda a:a.scatter([1],[1],clip_on=False),bar=lambda a:a.bar([1],[1])[0],baroff=lambda a:a.bar([1],[1],clip_on=False)[0],rect=lambda a:a.add_patch(Rectangle((0,0),1,1)),im=lambda a:a.imshow([[1]]),axh=lambda a:a.axhline(1),vl=lambda a:a.vlines([1],0,1),fill=lambda a:a.fill_between([0,1],[1,1]),title=lambda a:a.set_title('x')).items(): show('20 '+n,lambda:c20(k))
def lab(w,**k):
    f=plt.figure(figsize=(6,4) if w<9 else (6,16)); a=f.add_axes([.25,.25,.5,.5]); s="HHH\nBBB"
    {0:lambda:a.set_ylabel(s,rotation=0,loc='top',color='r'),1:lambda:a.set_ylabel(s,color='r'),2:lambda:a.set_ylabel(s,rotation=0,color='r'),3:lambda:a.set_ylabel(s,rotation=0,loc='bottom',color='r'),4:lambda:a.set_xlabel(s,color='r',loc='left'),5:lambda:a.set_ylabel(s,loc='top',color='r'),6:lambda:a.set_ylabel(s,rotation=0,ha='right',va='center',color='r'),
     7:lambda:a.set_title(s,y=1.08,color='r'),8:lambda:a.set_title(s,y=.8,color='r'),9:lambda:a.set_title(s,y=1.08,color='r'),10:lambda:a.set_title(s,color='r',pad=20),11:lambda:a.set_title(s,y=1.08,color='r',loc='left'),12:lambda:a.set_title(s,y=1.3,color='r')}[w](); return red(f)
for w in range(13): show('lab %d'%w,lambda:lab(w))


# log axes
D={'zero':([0,1],[.5,.5]),'neg':([-1,1],[.2,.8]),'mid':([.2,0,5],[.2,.5,.8]),'negmid':([.2,-3,5],[.2,.5,.8]),'end':([1,3,0],[.2,.5,.8]),'two':([0,0,1],[.2,.5,.8]),'pos':([.01,1],[.2,.8]),'yy':([.5,1,2],[.2,0,.8])}
def g(n,m,lx,ly,kw):
    f,a=F(); x,y=D[n]; a.plot(x,y,'r',lw=3)
    if lx: a.set_xscale('log',**kw); a.set_xlim(.1,10)
    if ly: a.set_yscale('log'); a.set_ylim(.1,1)
    else: a.set_ylim(0,1)
    if m=='b': 
        a.set_xscale('log',**({'nonpositive':'mask'}))
    return red(f)
for n in D:
    for lx,ly in ((1,0),(0,1),(1,1)): show('%s %d%d'%(n,lx,ly),lambda:g(n,'',lx,ly,{}))
    show('%s m'%n,lambda:g(n,'b',1,0,{}))
def h(k,n):
    f,a=F(); x,y=D[n]; k(a)(x,y,'r',lw=3); a.set_xlim(.1,10); a.set_ylim(.1,1); return red(f)
for n in D:
    show('sx '+n,lambda:h(lambda a:a.semilogx,n)); show('sy '+n,lambda:h(lambda a:a.semilogy,n)); show('ll '+n,lambda:h(lambda a:a.loglog,n))


import numpy as np
def z(k,lx=0,ly=1,**kw):
    f,a=F()
    if lx: a.set_xscale('log')
    if ly: a.set_yscale('log')
    k(a); a.set_xlim(*((.1,10) if lx else (0,4))); a.set_ylim(*((.1,10) if ly else (0,4))); return red(f,**kw)
K=dict(
 eb=lambda a:a.errorbar([1,2,3],[1,2,3],yerr=[2,1,1],color='r',lw=3),
 eb2=lambda a:a.errorbar([1,2,3],[1,0,3],yerr=.5,color='r',lw=3,capsize=4),
 ebx=lambda a:a.errorbar([1,2,3],[1,2,3],xerr=[2,1,1],color='r',lw=3),
 step=lambda a:a.step([1,2,3],[1,0,3],'r',lw=3),
 steppost=lambda a:a.step([0,2,3],[1,0,3],'r',lw=3,where='post'),
 fill=lambda a:a.fill_between([1,2,3],[1,2,3],[0,0,0],color='r'),
 stem=lambda a:a.stem([1,2,3],[1,2,3],linefmt='r-',markerfmt=' ',basefmt=' '),
 vl=lambda a:a.vlines([1,2],0,[1,2],color='r',lw=3), hl=lambda a:a.hlines([1,2],0,[1,2],color='r',lw=3),
 dash=lambda a:a.plot([1,2,3],[5,0,5],'r--',lw=3), noc=lambda a:a.plot([1,2,3],[5,0,5],'r',lw=3,clip_on=False),
 mk=lambda a:a.plot([1,2,3],[1,0,3],'ro-'), nan=lambda a:a.plot([1,2,3,3.5],[5,0,np.nan,4],'r',lw=3),
 hist=lambda a:a.hist([1,1,2,3,3,3],bins=3,histtype='step',color='r',lw=3), far=lambda a:a.plot([1,2,3],[1e-9,1,0],'r',lw=3),
 up=lambda a:a.plot([1,2],[1e9,0],'r',lw=3), big=lambda a:a.plot(np.arange(5),np.r_[1,0,2,0,4],'r',lw=3), bar=lambda a:a.bar([1,2],[1,2],color='r'))
for n,k in K.items():
    for l in ((0,1),(1,0),(1,1)): show('%s %d%d'%((n,)+l),lambda:z(k,*l))
def au(n):
    f,a=plt.subplots(); a.semilogy([1,2,3],[1e-3,0,1]) if n==0 else a.loglog([0,1,10],[1,2,3]); return [round(float(v),6) for v in a.get_xlim()+a.get_ylim()]
show('au0',lambda:au(0)); show('au1',lambda:au(1))
from matplotlib.text import Text
def fx(k,**o):
    f,a=F(); a.set_yscale('log'); a.set_ylim(.1,10); a.set_xlim(0,4); x=np.linspace(0,4,9); k(a,x); return red(f)
show('fx half',lambda:fx(lambda a,x:a.fill_between(x,np.where(x>2,0,2.),color='r')))
show('fx where',lambda:fx(lambda a,x:a.fill_between(x,x,0,where=x>1,color='r')))
show('fx step',lambda:fx(lambda a,x:a.fill_between(x,x,0,step='mid',color='r')))
show('fx fill',lambda:fx(lambda a,x:a.fill([1,2,3],[0,3,0],'r')))
show('fx neg',lambda:fx(lambda a,x:a.fill_between(x,-1,x+1,color='r')))
def tc(b):
    f,a=F(); t=a.set_title('HHHH',color='r',weight='bold'); t.set_clip_on(b); return red(f)


# fills and lines on log axes: nonpositive='mask', a zoomed view, -inf; clip_on given; straight FancyArrowPatches in a tight box
from matplotlib.patches import Polygon
INF=float('inf')
S=dict(fb=lambda a:a.fill_between([1,3],[1,1],color='r',lw=0),fb2=lambda a:a.fill_between([0,1],[0,100],color='r',lw=0),fb3=lambda a:a.fill_between([0,1,2,4],[.5,-1,3,1],[0,.2,.3,5],color='r',lw=0),
 fill=lambda a:a.fill([1,2,3],[0,3,0],'r',lw=0),edge=lambda a:a.add_patch(Polygon([(0,-2),(2,20),(4,.5)],fill=False,edgecolor='r',lw=4)),bar=lambda a:a.bar([1,2],[1,3],color='r'),
 step=lambda a:a.fill_between([0,1,2,4],[.5,2,3,1],step='mid',color='r',lw=0),ninf=lambda a:a.fill([1,2,3],[-INF,3,.5],'r',lw=0),l1=lambda a:a.plot([1,3],[1,-INF],'r',lw=3),l2=lambda a:a.plot([1,2,3],[1,-INF,5],'r',lw=3),l3=lambda a:a.plot([1,2,3],[1,INF,5],'r',lw=3))
for n,k in S.items():
    for m in ('clip','mask'):
        for v in ((.1,10),(1,1.01),(10,.1),(2,2.0001)):
            def fl():
                f,a=F(); a.set_yscale('log',nonpositive=m); a.set_xlim(0,4); k(a); a.set_ylim(*v); return red(f)
            show('%s %s %s'%(n,m,v),fl)
    def li():
        f,a=F(); k(a); a.set_xlim(1,1.0001); a.set_ylim(1,1.00001); return red(f)
    if n[0]!='l': show('%s linear'%n,li)
def cl(k):
    f,a=F(); k=k(f,a); return [k(clip_on=v).get_clip_on() for v in (False,True)]+[k().get_clip_on()]
for n,k in dict(ann=lambda f,a:lambda **k:a.annotate('A',(.5,.5),**k),title=lambda f,a:lambda **k:a.set_title('A',**k),xlabel=lambda f,a:lambda **k:a.set_xlabel('A',**k),ylabel=lambda f,a:lambda **k:a.set_ylabel('A',**k),suptitle=lambda f,a:lambda **k:f.suptitle('A',**k)).items(): show('clip '+n,lambda:cl(k))
show('clip ticks',lambda:(lambda f,a:[t.get_clip_on() for t in (a.get_xticklabels()[0],a.get_yticklabels()[0],a.contourf([[0,1],[2,3]]))])(*F()))
for p,q in (((.5,.5),(1.5,.5)),((.5,.5),(.5,1.5)),((.31,.27),(-.4,.27)),((1.2,.2),(1.4,.2)),((1.2,.2),(1.2,.2))):
    for c in (False,True):
        def ti():
            f,a=F(); a.add_patch(FancyArrowPatch(p,q,arrowstyle='-',shrinkA=0,shrinkB=0,color='r',lw=3,clip_on=c)); return red(f,bbox_inches='tight',pad_inches=.1)
        show('tight %s %s %s'%(p,q,c),ti)


# nonpositive='mask' leaves out corners: the runs of an outline between them, its last one joined to the first corner; a bar's far
# edge; with the number of red pixels in hundreds.  clip_on= given to tick labels
def ma(k,lx=0,ly=1,m='mask',v=(.1,10)):
    f,a=F(); k(a)
    if lx: a.set_xscale('log',nonpositive=m)
    if ly: a.set_yscale('log',nonpositive=m)
    a.set_xlim(*((.1,10) if lx else (0,4))); a.set_ylim(*(v if ly else (0,4)))
    b=io.BytesIO(); f.savefig(b,format='png',dpi=100); b.seek(0); q=(plt.imread(b)*255+.5).astype(int); q=q[...,0]-q[...,1]>90
    return int(q.sum())//100,rows(q)
O={'first':([1,1,3,3],[4,0,1,4]),'start':([1,1,3,3],[0,4,4,1]),'end':([1,1,3,3],[1,4,4,0]),'two':([1,1.5,2,2.5,3,3.5],[4,0,4,.5,-1,5]),'none':([1,2,3],[0,-1,0]),'one':([1,2,3],[0,3,0])}
for n,(x,y) in O.items():
    show('mask fill '+n,lambda:ma(lambda a:a.fill(x,y,color='red',lw=0))); show('mask zoom '+n,lambda:ma(lambda a:a.fill(x,y,color='red',lw=0),v=(1,3)))
    show('mask edge '+n,lambda:ma(lambda a:a.fill(x,y,facecolor='none',edgecolor='red',lw=4)))
    show('mask open '+n,lambda:ma(lambda a:a.add_patch(Polygon(list(zip(x,y)),closed=False,facecolor='red',edgecolor='red',lw=4))))
    show('mask turned '+n,lambda:ma(lambda a:a.fill(y,x,color='red',lw=0),1,0))
for n,k in dict(bar=lambda a,**k:a.bar([1,2],[1,3],**k),neg=lambda a,**k:a.bar([1,2],[-1,3],bottom=[2,.5],**k),barh=lambda a,**k:a.barh([1,2],[1,3],**k),hist=lambda a,**k:a.hist([1,1,2,3],bins=[.5,1.5,2.5,3.5],**k),
                hh=lambda a,**k:a.hist([1,1,2,3],bins=[.5,1.5,2.5,3.5],orientation='horizontal',**k),own=lambda a,**k:a.bar([1,2],[1,3],**k)[1].set_edgecolor('none')).items():
    for l in ((0,1),(1,0),(1,1)): show('mask %s %d%d'%((n,)+l),lambda:(ma(lambda a:k(a,edgecolor='red',lw=4),*l),ma(lambda a:k(a,edgecolor='red',lw=0),*l)))
def tk(k):
    f,a=plt.subplots(); a.set_xlim(0,4); a.set_ylim(0,4); k(a); return [[t.get_clip_on() for t in g(minor=m)] for g in (a.get_xticklabels,a.get_yticklabels) for m in (False,True)]
for n,k in dict(x=lambda a:a.set_xticks([.5],['A'],clip_on=False),y=lambda a:a.set_yticks([.5,1],['A','B'],clip_on=False),xm=lambda a:a.set_xticks([.5],['A'],minor=True,clip_on=False),ym=lambda a:a.set_yticks([.5,1.5],['A','B'],minor=True,clip_on=False),
                labels=lambda a:(a.set_xticks([1,2]),a.set_xticklabels(['A','B'],clip_on=False)),more=lambda a:(a.set_xticks([1,2],['A','B'],clip_on=False),a.set_xticks([1,2,3])),again=lambda a:(a.set_xticks([1,2],['A','B'],clip_on=False),a.set_xticks([1],['Q'],clip_on=True)),
                reset=lambda a:(a.set_xticks([1,2],['A','B'],clip_on=False),a.tick_params(axis='x',reset=True)),both=lambda a:(a.set_xticks([1,2],['A','B'],clip_on=False),a.tick_params(labeltop=True)),pyplot=lambda a:(a.set_xticks([1,2]),plt.xticks(clip_on=False))).items(): show('clip tick '+n,lambda:tk(k))
