# rewritten from public sources: Sage manual, sage.repl.ipython_kernel.interact,
# widgets_sagenb, widgets, and Sage 10.10 printed answers.
import builtins, json, sys, _interact as ui
sys.tracebacklimit = 0
original = builtins.__pyjs_host__
pages, targets = [], []

def host(op, *args):
    if op == "interact":
        pages.append(json.loads(args[0]))
        return True
    if op == "target":
        targets.append(args[0])
        return None
    return original(op, *args)

builtins.__pyjs_host__ = host
count = 0

def check_value(got, expected):
    if isinstance(expected, tuple):
        assert isinstance(got, tuple) and len(got) == len(expected), (got, expected)
        for a,b in zip(got, expected):
            check_value(a, b)
    elif hasattr(expected, "html_color"):
        assert got.html_color() == expected.html_color()
    else:
        assert got == expected and parent(got) == parent(expected), (got, parent(got), expected, parent(expected))

def check(abbrev, kind, value, initial, edits, label="z", identity=False, **traits):
    global count
    count += 1
    seen = []
    def capture(z=abbrev):
        seen.append(z)
    interact(capture)
    page = pages[-1]
    spec, = page["controls"]
    expected = dict(kind=kind, name="z", value=value, label=label, **traits)
    for key, want in expected.items():
        assert key in spec and spec[key] == want, (count, spec, key, want)
    # Round trip the page's own initial value, then two independent moves.
    for wire, result in [(value, initial)] + edits:
        ui._update(page["id"], json.dumps({"z": wire}))
        assert targets[-2:] == [page["id"], None]
    assert len(seen) == 4, (count, seen)
    for got, wanted in zip(seen, [initial, initial] + [v for k,v in edits]):
        if identity:
            assert got is wanted, (count, got, wanted)
        else:
            check_value(got, wanted)

from _sage_interact import Color
for i in range(10):
    lo = i - 5
    hi = lo + 12
    title = "choice " + str(i)
    check(slider(lo,hi,3,lo+6,title,False), "slider", lo+6, lo+6,
          [(lo,lo),(hi,hi)], title, min=lo, max=hi, step=3, ints=True, readout=False)
    check(range_slider(lo,hi), "range", [lo+3,lo+9], (lo+3,lo+9),
          [([lo,hi],(lo,hi)),([i,i],(i,i))], min=lo, max=hi, step=1)
    check(slider(i, i+1, RR(0.25)), "slider", i, RR(i),
          [(i+0.25,RR(i+0.25)),(i+1,RR(i+1))], min=i, max=i+1, step=0.25, ints=False)
    check(range_slider(i,i+1,RDF(0.25)), "range", [i+0.25,i+0.75], (RDF(i+0.25),RDF(i+0.75)),
          [([i,i+1],(RDF(i),RDF(i+1))),([i,i],(RDF(i),RDF(i)))], step=0.25, ints=False)
    big = (-1)^i * (2^(53+i) + 1)
    labels = [str(big+j) for j in range(5)]
    check(slider(big,big+4,1,big+2), "slider", 2, big+2, [(1,big+1),(4,big+4)],
          labels=labels, min=0, max=4, step=1, exact=str(big+2))
    check(range_slider(big,big+4), "range", [1,3], (big+1,big+3),
          [([0,2],(big,big+2)),([3,4],(big+3,big+4))], labels=labels, exact=[str(big+1),str(big+3)])
    q = 1/(i+3)
    qs = [j*q for j in range(4)]
    check(slider(0,3*q,q), "slider", 1, q, [(0,QQ(0)),(3,3*q)],
          labels=list(map(str,qs)), min=0, max=3, step=1)
    vs = srange(0,4*q,q)
    check(slider(vs,default=5*q/2), "slider", 2, vs[2],
          [(1,vs[1]),(3,vs[3])], identity=True, labels=list(map(str,vs)))
    objects = [[i], {"v": i}, sin(x+i)]
    check(slider(objects), "slider", 0, objects[0], [(1,objects[1]),(2,objects[2])], identity=True,
          labels=list(map(repr,objects)))
    check(selector([(objects[0],"left"),(objects[1],"right")],title,objects[1],1,2,12),
          "selector", 1, objects[1], [(0,objects[0]),(1,objects[1])], title, True,
          options=["left","right"], buttons=True, nrows=1, ncols=2, width=12)
    check(selector([q,2*q,3*q], buttons=bool(i%2)), "selector", 0, q, [(2,3*q),(1,2*q)],
          buttons=bool(i%2), options=list(map(str,[q,2*q,3*q])))
    check(checkbox(i%2,title), "checkbox", bool(i%2), bool(i%2), [(True,True),(False,False)], title)
    check(input_box(str(i)+"^2",title,width=20+i,height=3), "input", str(i)+"^2", i^2,
          [("1/3",1/3),("2^5",32)], title, rows=3, width=20+i)
    check(input_box(i,type=float), "input", str(i), float(i), [("1/4",float(0.25)),("2^3",float(8))])
    check(color_selector("orange",title,hide_box=bool(i%2)), "color", "#ffa500", Color("orange"),
          [("#112233",Color("#112233")),("#ffffff",Color("white"))], title, hex=True, hide_box=bool(i%2))
    # Static text stays constant while another argument changes.
    seen = []
    @interact
    def note(z=text_control(title), t=True):
        seen.append((z,t))
    page = pages[-1]
    assert page["controls"][0] == dict(kind="text",value=title,name="z",label="")
    for state in [False, True]:
        ui._update(page["id"],json.dumps({"t":state}))
    assert seen == [(title,True),(title,False),(title,True)]
    count += 1
    check((lo,hi,4), "slider", lo+4, lo+4, [(lo,lo),(hi,hi)], min=lo,max=hi,step=4)
    check((title,(i,i+10)), "slider", i+5, i+5, [(i,i),(i+10,i+10)], title, step=1)
    check([("a",q),("b",2*q)], "selector", 0, q, [(1,2*q),(0,q)], options=["a","b"],buttons=False)
    check((i+1,[i,i+1]), "selector", 1, i+1, [(0,i),(1,i+1)], options=[str(i),str(i+1)])
    check(title, "input", title, title, [("1/3","1/3"),("2^4","2^4")])
    check(bool(i%2), "checkbox", bool(i%2), bool(i%2), [(True,True),(False,False)])
    a,b = min(-lo,3*lo), max(-lo,3*lo)
    if lo == 0:
        b = 1
    check(lo, "slider", lo, lo, [(a,a),(b,b)], min=a,max=b,step=1)

assert count == 230
print("passed",count,"control cases")

# The manual's decorator and sage_interactive calls through the local decorator.
def twice(page, key, a, b):
    for v in [a,b]:
        ui._update(page["id"],json.dumps({key:v}),True)

seen = []
@interact
def simple(x=(0,10)):
    seen.append(x)
twice(pages[-1],"x",1,9)
assert seen == [5,1,9]

seen = []
def myfunc(x=10,y="hello",z=None):
    seen.append((x,y,z))
interact(myfunc,x=(0,100),z=["one","two","three"])
twice(pages[-1],"z",1,2)
assert seen == [(10,"hello","one"),(10,"hello","two"),(10,"hello","three")]

seen = []
@interact
def manual(x=[1,2,3],auto_update=False):
    seen.append(x)
page = pages[-1]
run = page["controls"][-1]
assert run["kind"] == "button" and run["text"] == "Run Interact" and run["manual"] is True
assert seen == []
ui._update(page["id"],json.dumps({"x":1}),True)
assert seen == []
ui._update(page["id"],json.dumps({run["name"]:1}),True)
assert seen == [2]

def gen():
    yield 1
    yield 2
    yield 3
    yield 4
    yield 5

check([1..5],"selector",0,1,[(1,2),(4,5)])
for it in [iter([1..5]),(1..5),(x for x in [1..5]),gen()]:
    check(it,"slider",0,1,[(1,2),(4,5)],labels=["1","2","3","4","5"])
check("sin(x)","input","sin(x)","sin(x)",[("x","x"),("2^3","2^3")])
check(sin(x),"input","sin(x)",sin(x),[("x",x),("cos(x)",cos(x))])
check(matrix([[1,2],[3,4]]),"input","[[1, 2], [3, 4]]",matrix([[1,2],[3,4]]),
      [("[[2, 0], [0, 2]]",matrix([[2,0],[0,2]])),("matrix([[1,3],[0,1]])",matrix([[1,3],[0,1]]))])
check(Color("cornflowerblue"),"color","#6495ed",Color("#6495ed"),
      [("#000000",Color("black")),("#ffffff",Color("white"))])
check((0,10),"slider",5,5,[(0,0),(10,10)])
check(("number",(0,10)),"slider",5,5,[(2,2),(3,3)],"number")
check((3,(0,10)),"slider",3,3,[(5,5),(7,7)])
check((2,[("one",1),("two",2),("three",3)]),"selector",1,2,[(0,1),(2,3)],options=["one","two","three"])
check((sqrt(2),pi),"slider",float(2.277903107981444),float(2.277903107981444),
      [(float(sqrt(2)),float(sqrt(2))),(float(pi),float(pi))],min=float(sqrt(2)),max=float(pi))
print("manual examples passed")

# A failing input leaves the output target and callback usable.
seen = []
factor = 4
@interact
def retry(z=input_box("factor^2")):
    seen.append(z)
page = pages[-1]
twice(page,"z","1/0","factor/3")
assert seen == [16,4/3] and targets[-4:] == [page["id"],None,page["id"],None]
twice(page,"z","1+","2^5")
assert seen == [16,4/3,32] and targets[-4:] == [page["id"],None,page["id"],None]
check(input_box("4+5",type=sqrt),"input","4+5",3,[("16",4),("25",5)])
check(input_box("4+5",type=str),"input","4+5","4+5",[("bad text","bad text"),("","")])
check(slider(0,1,1/3,3/5),"slider",1,1/3,[(2,2/3),(3,QQ(1))])
check((0,1,1/3),"slider",0,float(0),[(float(1/3),float(1/3)),(1,float(1))],ints=False)
check(1/3,"slider",7,1/3,[(0,-1/3),(1,-7/30)])
check(3.5,"slider",3.5,float(3.5),[(0,float(0)),(1,float(1))],min=-3.5,max=10.5,step=0.1)
check(range(4),"selector",0,0,[(2,2),(3,3)])
check({"one":1,"two":2},"selector",0,1,[(1,2),(0,1)],options=["one","two"])
check(("wrapped",slider(2,6)),"slider",2,2,[(3,3),(4,4)],"wrapped")
small = selector(["a","b"],nrows=0,ncols=-1,width="10em").spec()
assert small["buttons"] and all(k not in small for k in ("nrows","ncols","width"))
small = input_box("123",type=str,width=2.5,height=0).spec()
assert "width" not in small and "rows" not in small
for bad in [lambda: slider([]), lambda: slider([1,2],4), lambda: slider([1,2],step_size=1),
            lambda: slider(2,1), lambda: slider(1,2,0), lambda: slider(1,2,-1),
            lambda: slider(1/2,2), lambda: slider(0,1,1/3,2), lambda: slider(0,float("inf")),
            lambda: range_slider(0,1,1/3), lambda: range_slider([1,2]),
            lambda: range_slider(1,5,default=(4,2)), lambda: range_slider(1,5,default=2),
            lambda: selector([1,2],default=9), lambda: selector([(1,"a"),2]),
            lambda: input_box("4",type=7),
            lambda: color_selector("no-such"), lambda: text_control(3),
            lambda: ui._si()._sage_control("bad",(1,2,3,4))]:
    try:
        bad()
    except (TypeError, ValueError, NotImplementedError):
        continue
    raise AssertionError("invalid arguments accepted")
try:
    selector(range(10^12))
except MemoryError:
    pass
else:
    raise AssertionError("missing option memory check")
builtins.__pyjs_host__ = original
print("recovery and refusals passed")

# Mixed fields, unrelated objects and the controls shared with ipywidgets.
pair = ("x",1)
c = slider([pair,3])
assert c.value is pair and c.convert(1) == 3 and c.convert(0) is pair
assert slider([[1,2],[3,4]]).convert(1) == 4
assert selector([[1,2],[3,4]]).convert(1) == 4
assert selector([(1,2),[3,4]]).convert(1) == 3
for a,b,field in [(RR(1),RDF(4),RR),(RDF(1),RR(4),RDF),(float(1),RR(4),RR),
                  (RealField(80)(1),RR(4),RR),(RealField(80)(1),float(4),float),
                  (RealField(80)(1),RealField(60)(4),RealField(60))]:
    c = slider(a,b)
    assert parent(c._initial()) == field and parent(c.convert(2)) == field
assert slider(0,1,1/3,0.6666666666666666)._initial() == 1/3
assert range_slider(-10,-1).convert([-7,-3]) == (-7,-3)
assert slider(2^60+1,2^60+8,3,2^60+2).convert(1) == 2^60+2
assert ui._si()._snap(2^60+8,2^60+1,3,2^60+10) == 2^60+7
assert slider(0,10^25,default=10^24+1)._initial() == 10^24+1
assert slider(0,2^60).convert(2.0^59) == 2^59
assert parent(ui._si()._sage_control("x",(0,2^60))._initial()) is ZZ
assert slider({"A":7,"B":8}).convert(1) == "B" and slider({("a",7):1,"b":2})._initial() == ("a",7)

# the right end of a number's own slider can be reached, exactly
c = ui._si()._sage_control("x",1/3)
assert c.values[0] == -1/3 and c.convert(c.spec()["max"]) == 1 and c._initial() == 1/3
c = ui._si()._sage_control("x",2/5)
assert c.convert(c.spec()["max"]) == 6/5 and c._initial() == 2/5
for n in [10^30, -10^30, 2^53+1]:
    c = ui._si()._sage_control("x",n)
    assert c._initial() == n
    assert sorted([c.convert(c.spec()["min"]), c.convert(c.spec()["max"])]) == sorted([-n,3*n])

# Sliders of many exact rationals: the page has numbers, not a list of labels, so what is made for it doesn't grow with
# the steps, and the function gets the exact step.
import sage_all, time
lists = [0]
srange_, began = sage_all.srange, time.time()
def counted(*args, **kwds):
    lists[0] += 1
    return srange_(*args, **kwds)
sage_all.srange = counted
ui._si()._sage_control("x",1/3)
assert lists == [1]
for n in [10^4+1/2, 30000+1/3, 10^6+1/2, 10^30+1/3, -10^9-1/7]:
    c = ui._si()._sage_control("x",n)
    spec = c.spec()
    assert "labels" not in spec and len(json.dumps(spec)) < 400, (n, spec)
    assert c._initial() == n and parent(c._initial()) is QQ
    assert c.convert(spec["value"]) == n
    assert [c.convert(spec["min"]),c.convert(spec["max"])] == sorted([-n,3*n])
c = ui._si()._sage_control("x",10^6+1/2)
assert c.convert(1000000.6) == 5000003/5 and c.convert(-1000000.4) == -5000002/5 and c.convert(0.12) == 1/10
c = slider(0,10^6,1/3)
assert c._initial() == 500000 and c.convert(0.34) == 1/3 and c.convert(999999.7) == 2999999/3 and c.convert(1000000) == 10^6
assert slider(0,10^6,1/3,2/3)._initial() == 2/3
assert slider(0,1,1/10^15).convert(0.5) == 1/2
# (a list of the steps of 10^6+1/2 alone took more than 45 seconds)
assert lists == [1] and time.time() - began < 20, (lists, time.time() - began)
sage_all.srange = srange_
assert ui._si()._sage_control("x",("n",slider(0,10^6,1/3)),7/3)._initial() == 7/3

# A matrix's box keeps its ring and its shape, or says why it can't.
for typed, words in [("[[1, 2]]","this control needs a 2 by 2 matrix"),
                     ("5","this control needs a 2 by 2 matrix"),
                     ("[[1, 2], [3, 1/7]]","the entry 1/7 in row 1 and column 1 is not in the Finite Field of size 7")]:
    try:
        ui._si()._sage_control("m",matrix(GF(7),[[3,2],[3,4]])).convert(typed)
    except (TypeError, ValueError, ArithmeticError) as err:
        assert words in str(err), str(err)
    else:
        raise AssertionError("a misfit was taken")
try:
    ui._si()._sage_control("p",Primes())
except NotImplementedError as err:
    assert "finitely many" in str(err)
else:
    raise AssertionError("infinitely many choices")

import ipywidgets as iw
for widget,kind,wire,result in [
    (iw.IntSlider(value=3),"slider",7,7),
    (iw.FloatSlider(step=None),"slider",0.25,float(0.25)),
    (iw.IntRangeSlider(),"range",[2,6],(2,6)),
    (iw.FloatRangeSlider(step=None),"range",[0.25,0.75],(float(0.25),float(0.75))),
    (iw.SelectionSlider(options=[("a",1),("b",2)]),"slider",1,1),
    (iw.Dropdown(options=[]),"selector",None,None),
    (iw.ColorPicker(),"color","#112233","#112233"),
    (iw.Checkbox(),"checkbox",True,True)]:
    c = widget._control()
    assert c.spec()["kind"] == kind
    check_value(c.convert(wire), result)
assert iw.Label("hi")._control().spec() == {"kind":"text","value":"hi"}
assert ui.button("go").spec() == {"kind":"button","value":0,"text":"go"}
print("shared controls passed")
