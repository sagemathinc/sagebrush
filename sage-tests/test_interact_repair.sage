# rewritten from public sources: Sage 10.10 and ipywidgets 8.1.8 printed answers.
import sys, json, builtins
sys.tracebacklimit = 0
local = sys.implementation.name == "pyjs"
pages = []
try:
    import ipywidgets as iw
    if local:
        import _interact as ui
        from _sage_interact import Color
        original = builtins.__pyjs_host__
        def host(op,*args):
            if op == "interact":
                pages.append(json.loads(args[0]))
                return True
            if op == "target":
                return None
            return original(op,*args)
        builtins.__pyjs_host__ = host
    else:
        import contextlib, io
        from sage.repl.ipython_kernel.widgets_sagenb import slider, range_slider, selector, text_control, color_selector, input_box
        from sage.repl.ipython_kernel.interact import sage_interactive
        from sage.plot.colors import Color
        from sage.repl.user_globals import set_globals
        set_globals(globals())
except Exception as e:
    print(type(e).__name__, str(e))

def case(point, name, f):
    try:
        if local:
            v = f()
        else:
            with contextlib.redirect_stdout(io.StringIO()):
                v = f()
        print(point, name, repr(v))
    except Exception as e:
        print(point, name, type(e).__name__)

def call(z, start, widgets=False):
    seen = []
    def f(z=start):
        seen.append(z)
    if widgets:
        iw.interact(f,z=z)
    elif local:
        interact(f,z=z)
    else:
        sage_interactive(f,z=z)
    return seen

def abbreviated(z, end=False):
    data = []
    def f(z=z):
        data.append(z)
    if local:
        interact(f)
        if end:
            page = pages[-1]
            c = page["controls"][0]
            ui._update(page["id"],json.dumps({"z":c["max"]}))
    else:
        it = sage_interactive(f)
        if end:
            w = it.children[0]
            w.value = w.max
    return data

def moved(a,b,step,x,y,t,upper):
    w = range_slider(a,b,step,(x,y))
    if local:
        seen = []
        def f(z=w):
            seen.append(z)
        interact(f)
        page = pages[-1]
        pair = page["controls"][0]["value"]
        # An HTML range input reports its nearest step for an untouched handle.
        other = 0 if upper else 1
        lo = float(a)
        k = int((pair[other]-lo)/float(step)+float(0.5))
        pair[other] = lo+k*float(step)
        pair[1-other] = float(t)
        ui._update(page["id"],json.dumps({"z":pair}))
        return seen[-1]
    w.value = (x,t) if upper else (t,y)
    return w.get_interact_value()

def untouched(a,span):
    seen=[]
    def f(z=slider(a,a+span),other=True):
        seen.append(z-a)
    if local:
        interact(f)
        page=pages[-1]
        ui._update(page["id"],json.dumps({"z":page["controls"][0]["value"],"other":False}))
    else:
        it=sage_interactive(f)
        it.children[1].value=False
    return seen

def manual(choices,i):
    seen=[]
    def f(z=choices,auto_update=False):
        seen.append(z)
    if local:
        interact(f)
        page=pages[-1]
        run=page["controls"][-1]
        assert run["kind"]=="button" and run["text"]=="Run Interact"
        def change(j):
            ui._update(page["id"],json.dumps({"z":j}),True)
        def click(n):
            ui._update(page["id"],json.dumps({run["name"]:n}),True)
    else:
        it=sage_interactive(f)
        def change(j):
            it.children[0].value=choices[j]
        def click(n):
            it.manual_button.click()
    out=[list(seen)]
    change(i)
    out.append(list(seen))
    click(1)
    out.append(list(seen))
    change(0)
    out.append(list(seen))
    click(2)
    return out+[seen]

def linked(i):
    a,b=iw.IntSlider(value=i),iw.IntSlider()
    link=iw.link((a,"value"),(b,"value"))
    seen=[]
    def capture(z):
        seen.append(z)
    iw.interact(capture,z=b)
    a.value=i+1
    return seen

for i in range(12):
    case(1,i,lambda: linked(i))
for i,d in enumerate([0.3,0.7,0.1,0.2,0.4,0.5,0.6,0.8,0.9,1.0,0.58,0.6666666666666666,0.123,0.0,2/3]):
    case(2,i,lambda: [slider(0,1,s,d).get_interact_value() for s in [1/10,1/5,1/3,1/100]])
for i,z in enumerate([(0.0,0.6,0.1),(0.0,0.3,0.05),(0.,1.,0.1),(0.,0.7,0.05),(0.,1.2,0.2),
                      (0.1,0.5,0.2),(0.2,1.4,0.2),(0.1,0.3,0.1),(-1,2,0.1),(0,1,0.1),
                      (1,4,0.1),(0.,0.8,0.1),(0.,1.6,0.4),(1.0,2.0,0.25),(0.,2.,0.3)]):
    case(3,i,lambda: abbreviated(z))
for n in [2,20,3,4,5,6,7,8,9,10,11,12,25,100]:
    case(4,n,lambda: abbreviated((0,1/n),True))
for i,z in enumerate([(0,1,1/10^9),(0,10^7/3),(1/3,2),(1/10,1/2,1/5),(0,1,1/3),
                      (0,1/2,1/20),(1/7,2/7),(0,2,1/10^12),(1,2,1/5),(-1,0,1/10),
                      (-1/2,1/2,1/4),(1/2,10),(1/3,2/3,1/6),(0,10^10/7),(0,10^12/3)]):
    case(5,i,lambda: abbreviated(z))
for i,v in enumerate([20,0,-2,9,1,10,29,1/10,1/3,1/2,4/3,2.75,1000]):
    case(6,i,lambda: call((1/2,10),v))
for i,v in enumerate(['hello','',[],[3],(2,4),{},'1/3','4',2,0,1,3,True,7.5]):
    case(7,i,lambda: (call((0,10),v),call([1,3],v)))
for i,v in enumerate([3,0,7,10,20,-1,1/3,1.5,'3','xyz',False,True,5]):
    case(9,i,lambda: call(('label',slider(0,10)),v))
N=2^53
case(10,'wide',lambda: moved(N+1,N+10001,8,N+5,N+5001,N+6000,True))
case(10,'small',lambda: moved(0,10,2,3,7,10,True))
for j in range(1,7):
    case(10,j,lambda: moved(-j,20+j,2,3-j,7+j,20+j,True))
    case(10,-j,lambda: moved(-j,20+j,2,3-j,7+j,-j,False))
for i in range(12):
    case(11,i,lambda: untouched(10^(309+i),2000+i))
for i,opts in enumerate([[1,True],[True,1],[0,False],[False,0],[1,QQ(1)],[QQ(1),1],[2,2.0],[2.0,2],
                         [1,float(1)],[float(1),1],[0,float(0)],[float(0),0],['a','a']]):
    case(12,i,lambda: [fn(opts,default=opts[-1]).get_interact_value() for fn in [selector,slider]])
d={'A':7,'B':9}
for i,v in enumerate([d.keys(),d.values(),'xyz','a','hello',range(3),[5,6],(3,4),iter([4,5]),{7},
                      frozenset([8]),(j for j in [6,7]),map(int,['2','3']),d,d.items()]):
    case(13,i,lambda: slider(v).get_interact_value())
for i,v in enumerate([(1.9,1.1),('2','10'),range(2),iter([2,8]),'12',[0,10],[-9,12],(1/2,2/3),
                      (-1.9,-1.1),[False,True],['3','7'],(9.99,9.0),range(7,9),('02','05')]):
    case(14,i,lambda: range_slider(0,10,default=v).get_interact_value())
for i,v in enumerate(['10em',0,-1,2.5,0.5,1/2,1,2,3,4,10,20,80]):
    case(15,i,lambda: [selector(['a','b'],width=v).get_interact_value(),selector([1],nrows=v).get_interact_value()])
    if not isinstance(v,str):
        case(15,'box'+str(i),lambda: input_box('123',type=str,width=v,height=0).get_interact_value())
for i,v in enumerate([{'a':3,'b':4}.values(),{7},d.keys(),d.values(),d.items(),d,range(5),[3,4],frozenset([1]),
                      iter([2,3]),(j for j in [8,9]),map(int,['8','9']),zip(['x','y'],[4,5]),filter(bool,[0,2])]):
    case(16,i,lambda: abbreviated(v))
case(17,'empty',lambda: text_control(None).get_interact_value())
for i in range(1,13):
    case(17,i,lambda: input_box(str(i)+'/'+str(i+2),type=list).get_interact_value())
    case(17,-i,lambda: slider([('a',i),('b',i+1)],default=i+1).get_interact_value())
for i in range(12):
    case(18,i,lambda: manual([1+i,2+i,3+i],1+i%2))
for i,v in enumerate([1.2,float(1.2),-1.2,8/3,True,'4','bad',2,11,9.7,5.99,'-2',0]):
    case(19,i,lambda: call((0,10),v,True))
for i in range(9):
    case(19,'wide'+str(i),lambda: call((N,N+8),N+i,True))
for i in range(6):
    case(20,i,lambda: call(iw.IntSlider(step=-i),None,True))
    case(20,'range'+str(i),lambda: call(iw.IntRangeSlider(step=-i),None,True))
    case(20,'float'+str(i),lambda: call(iw.FloatSlider(value=float('nan'),step=1-i),None,True))
def colors(v):
    c=Color(v)
    return (str(c),c.html_color(),Color(c)==c,c==tuple(c),c!=tuple(c),c==Color("red"))
for i,v in enumerate(['blue','red','orange','green','gray','automatic','rebeccapurple','Red','bad','#abc',
                      '#AaBBcc','#fff','#ffaa','#ff00gg','ff0000',None,1,(1,2),[1,0,0],(1/3,1/5,1/2),
                      (1.5,0.0,-0.5),(0.3,0.1,0.5),(2,3,4),(-0.25,0.75,1)]):
    case('G',i,lambda: colors(v))
case('G','triple',lambda: Color(1,0,0))
case('G','picker',lambda: color_selector((1.5,0.0,-0.5)).get_interact_value())
for i,v in enumerate([3,4,5,10,11,12,15,20,31,32]):
    case(2,'offset'+str(i),lambda: [slider(a,4,1/10,RR(v)/10).get_interact_value() for a in [-1/10,1/10]])
for i,make in enumerate([lambda:slider(0,5,default=4),lambda:selector([1,3]),
                         lambda:slider([1,3]),lambda:input_box("4",type=str),lambda:range_slider(0,9),
                         lambda:slider(1,3,1/3),lambda:10,lambda:3.0]):
    case(9,'control'+str(i),lambda: call(("amount",make()),("hi" if i==3 else (3,6) if i==4 else 3)))
case(13,'rows',lambda: slider(matrix([[1,2],[3,4]])).get_interact_value())
case(13,'vector',lambda: slider(vector([1,2])).get_interact_value())
case(13,'number field',lambda: slider(NumberField(x^2-2,'a').gen()).get_interact_value())
case(13,'mixed',lambda: slider([(1,2),3],default=3).get_interact_value())
case(17,'pair',lambda: input_box('CC(1,2)',type=list).get_interact_value())
case(17,'tuple',lambda: input_box('1/3',type=tuple).get_interact_value())
case(17,'string',lambda: input_box("'abc'",type=list).get_interact_value())
case(17,'whole',lambda: input_box('1',type=list).get_interact_value())
case(6,'above',lambda: call((1/2,10),10^310))
case(6,'below',lambda: call((1/2,10),-10^310))
case(6,'infinite',lambda: call((1/2,10),oo))
case(9,'indexed',lambda: call(('x',slider(N,N+8,2)),N+3))
case(9,'indexed-pair',lambda: call(('x',range_slider(N,N+8,2)),(N+1,N+3)))
case(15,'width',lambda: input_box('123',type=str,width=2.5).get_interact_value())
case('G','hue',lambda: Color(hue(0.5)))
case('G','default',lambda: Color())

def options_kind(values):
    if local:
        c=ui._si()._sage_control('z',values)
        kind=c.kind
    else:
        c=sage_interactive.widget_from_abbrev(values)
        kind='slider' if isinstance(c,iw.SelectionSlider) else 'selector' if isinstance(c,iw.Dropdown) else 'other'
    return kind,c.get_interact_value()

for i,v in enumerate([d.keys(),d.values(),d.items(),d,range(3),{7},frozenset([1]),iter([2,3]),
                      (x for x in [4,5]),map(int,['1','2']),zip(['a','b'],[1,2]),filter(bool,[0,2])]):
    case(16,'kind'+str(i),lambda:options_kind(v))

def missing(v):
    try:
        return options_kind(v)
    except Exception as e:
        if type(e).__name__ in ('ValueError','TraitError'):
            return 'refused'
        raise

for i,v in enumerate([(3,[1,5]),(3,iter([1,5])),(8,range(3)),(1,d),(2,{3,4}),(2,d.values()),(3,('label',[1,5]))]):
    case(8,'absent'+str(i),lambda:missing(v))

def full_manual():
    seen=[]
    def f(z=[1,2,3],auto_update=False):
        seen.append((z,auto_update))
    if local:
        interact(f)
        page=pages[-1]
        run=page["controls"][-1]
        def send(i,n):
            ui._update(page["id"],json.dumps({"z":i,run["name"]:n}))
    else:
        it=sage_interactive(f)
        last=[0]
        def send(i,n):
            it.children[0].value=i+1
            if n>last[0]:
                it.manual_button.click()
                last[0]=n
    result=[]
    for i,n in [(1,0),(1,1),(2,1),(0,1),(0,2),(0,3)]:
        send(i,n)
        result.append(list(seen))
    return result
case(18,'full',full_manual)
# (a color control with a label starts at the parameter's own default where that is a color)
for i,v in enumerate(['blue','#00ff00','#0f0','lime','rebeccapurple','automatic','nosuch','','#FF00aa','#f008','#ff000080',
                      'rgb(0,0,255)','transparent','DARKBLUE','Blue','#12345','grey',(0,1,0),Color('blue'),5,None,[0,1,0]]):
    case('C',i,lambda: call(('col',color_selector((1,0,0))),v))
    case('C','color'+str(i),lambda: call(('col',Color('red')),v))
    case('C','plain'+str(i),lambda: call(color_selector((1,0,0)),v))
# (whole ends and a symbolic step: the middle is rounded down to an integer first)
for i,v in enumerate([(2,15,pi/4),(0,10,pi),(0,2*pi,pi/4),(1,2*pi,pi/6),(2,15,RR(pi/4)),(2,15,float(pi/4)),(sqrt(2),10,1),
                      (sqrt(2),10,pi),(1,10,sqrt(2)),(-3,15,pi/4),(1/2,15,pi/4),(1,e,1/10),(2,15,sqrt(2)/3),(3,20,pi/4),
                      (2,16,pi/4),(5,31,pi/3),(-7,2,pi/5),(2,15,RealField(20)(pi)/4)]):
    case('S',i,lambda: abbreviated(v))
# (a function as a default is itself)
for i,v in enumerate([sin,cos,exp,factorial]):
    case('F',i,lambda: [x is v for x in abbreviated(v)])

# a text that can't be read: no call, also when another control is moved, until it is mended
def mended(text):
    seen=[]
    def f(a=input_box('5'),b=True):
        seen.append((a,b))
    if local:
        interact(f)
        page=pages[-1]
        def send(name,x):
            ui._update(page["id"],json.dumps({name:x}),True)
    else:
        it=sage_interactive(f)
        def send(name,x):
            it.children["ab".index(name)].value=x
    result=[]
    for name,x in [('a',text),('b',False),('b',True),('a','7'),('b',False)]:
        send(name,x)
        result.append(list(seen))
    return result
for i,t in enumerate(['2+','nosuchname','','1/0','(','3']):
    case('T',i,lambda: mended(t))

# an empty label is none: the parameter's name is shown
def label_of(c):
    def f(name=c):
        pass
    if local:
        interact(f)
        return pages[-1]["controls"][0]["label"]
    return sage_interactive(f).children[0].description
for i,c in enumerate([lambda: slider(0,10,1,3,label=''),lambda: range_slider(0,10,label=''),lambda: selector([1,2],label=''),
                      lambda: input_box('1',label=''),lambda: color_selector('red',label=''),lambda: ('',5),
                      lambda: ('',[1,2]),lambda: slider(0,10,label=' '),lambda: slider([1,2],label='')]):
    case('L',i,lambda: label_of(c()))
if local:
    builtins.__pyjs_host__=original
