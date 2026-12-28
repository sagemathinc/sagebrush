"""x tick labels that reach into the plot area (va='center_baseline' and others): over what is filled there, the margin and
the title above, turned about their anchor, on a colorbar. Each case prints the first and last row and column, or the first
and last row, of what is red in the picture and of what is blue: printed the same way by Matplotlib 3.11.1
(python3 test/mpl_tick_inside_cases.py > test/mpl_tick_inside_cases.out) and by Sagebrush (test/mpl-tick-inside.test.ts,
within a few pixels).
"""
import matplotlib as mpl; mpl.use('Agg')
import matplotlib.pyplot as plt, numpy as np, io, itertools
def arr(f):
    b=io.BytesIO(); f.savefig(b,format='png',dpi=100); b.seek(0); return (plt.imread(b)*255+.5).astype(int)
def rows(m):
    i=np.where(m.any(1))[0]; j=np.where(m.any(0))[0]
    return (int(i[0]),int(i[-1]),int(j[0]),int(j[-1])) if len(i) else None
def px(f):
    b=arr(f).astype(int); return rows((b[...,0]>170)&(b[...,1]<110)&(b[...,2]<110))
def show(n,f):
    try: print(n,f())
    except Exception as e: print(n,type(e).__name__,str(e)[:140])
def rb(f):
    # (first and last row of what is red, and of what is blue)
    b=arr(f).astype(int); r=rows((b[...,0]>170)&(b[...,1]<110)&(b[...,2]<110)); q=rows((b[...,2]>170)&(b[...,1]<110)&(b[...,0]<110)); plt.close('all'); return r and r[:2],q and q[:2]
def top(a,both=False): a.tick_params(axis='x',labeltop=True,labelbottom=both)
def lab(a,s,**k): a.set_xlim(0,1); a.set_yticks([]); a.set_xticks([.5],[s],**dict(dict(va='center_baseline',color='red'),**k))
def behind(what,side,rot,mode,va='center_baseline',s='Temperature'):
    # (a label that stands in the plot area is drawn over what is filled there, and under a line)
    f=plt.figure(figsize=(6,5)); a=f.add_axes([.3,.35,.4,.3]); lab(a,s,rotation=rot,rotation_mode=mode,fontsize=12,va=va)
    if what=='bar': a.bar([.5],[.9 if side=='bottom' else .97],color='black')
    if what=='fill': a.fill([0,1,1,0],[0,0,1,1],color='black')
    if what=='imshow': a.imshow([[0,0]],cmap='gray',extent=(0,1,0,1),aspect='auto')
    if what=='line': a.plot([0,1],[.9,.9],color='black',lw=30)
    a.set_xlim(0,1); a.set_ylim(0,1)
    if side!='bottom': top(a,side=='both')
    return what,side,rot,mode,va,rb(f)
for what,side,rot,mode in itertools.product(('nothing','bar','fill','imshow','line'),('top','bottom','both'),(45,90),('default','anchor')): show('cb over',lambda:behind(what,side,rot,mode))
for what,va in itertools.product(('bar','imshow'),('bottom','center','baseline')): show('cb over',lambda:behind(what,'bottom',90,'default',va)); show('cb over',lambda:behind(what,'top',90,'default',{'bottom':'top'}.get(va,va)))
def sub(s,size,rot,grid=111,title=None):
    f=plt.figure(figsize=(6,5)); a=f.add_subplot(grid); lab(a,s,rotation=rot,fontsize=size); top(a)
    if title: a.set_title(title,color='blue')
    return s,size,rot,grid,title,rb(f)
for (s,size),rot,grid in itertools.product((('HIGH',16),('Temperature',12)),(45,90,270),(111,211,221)): show('cb subplot',lambda:sub(s,size,rot,grid))
def anchor(s,size,rot,side):
    f=plt.figure(figsize=(6,5)); a=f.add_axes([.3,.35,.4,.3]); lab(a,s,rotation=rot,rotation_mode='anchor',fontsize=size)
    if side=='top': top(a)
    r=px(f); plt.close('all'); return s,size,rot,side,r
for s,size,rot,side in itertools.product(('July','High'),(24,36,48),(0,30,90,135,180,270),('bottom','top')): show('cb anchor',lambda:anchor(s,size,rot,side))
def bar(loc,rot,mode,va,size):
    f=plt.figure(figsize=(6,5)); im=f.add_axes([.2,.15,.6,.2]).imshow([[0.,1.]],cmap='gray'); a=f.add_axes([.2,.6,.6,.1]); f.colorbar(im,cax=a,location=loc); a.set_xlabel('Axis',color='blue')
    a.set_xticks([.5],['HIGH'],fontsize=size,rotation=rot,rotation_mode=mode,color='red',va=va); return loc,rot,mode,va,size,rb(f)
for loc,rot,mode,size in itertools.product(('top','bottom'),(0,1,45,90),('default','anchor'),(10,16)): show('cb colorbar',lambda:bar(loc,rot,mode,'center_baseline',size))
for va,rot in itertools.product(('top','center','bottom','baseline'),(0,90)): show('cb colorbar',lambda:bar('top',rot,'default',va,16))
def titled(rot,size):
    f=plt.figure(figsize=(6,5)); a=f.add_axes([.3,.35,.4,.3]); lab(a,'HIGH',rotation=rot,fontsize=size); top(a); a.set_title('Title',color='blue'); return rot,size,rb(f)
for rot,size in itertools.product((0,45,90),(12,20)): show('cb title',lambda:titled(rot,size))
