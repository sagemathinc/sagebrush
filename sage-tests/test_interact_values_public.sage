# rewritten from public sources: Sage manual, sage.repl.ipython_kernel.widgets_sagenb and Sage 10.10 printed answers.
import sys
sys.tracebacklimit = 0
try:
    if 'slider' not in globals() and sys.implementation.name != 'pyjs':
        from sage.repl.ipython_kernel.widgets_sagenb import slider, range_slider, selector, checkbox, input_box, color_selector, text_control
except Exception as err:
    print(type(err).__name__, str(err))

def show_control(s):
    try:
        w = sage_eval(s, locals=globals())
        if s.startswith("input_box(") and "type=str" not in s:
            print(s, repr(w.value), repr(sage_eval(w.value, locals=globals())))
            return
        v = w.get_interact_value()
        if hasattr(v, 'html_color'):
            print(s, w.value, v.html_color())
        else:
            print(s, repr(w.value), repr(v), [str(parent(x)) for x in (v if isinstance(v, tuple) else (v,))])
    except Exception as err:
        print(type(err).__name__, str(err))

for s in """slider(5)
slider(-5)
slider(-5,-1)
slider(5,20,default=12)
slider(0,10,3,5)
slider(0,10,default=30)
slider(5,20,0.5)
slider(5,20,step_size=RDF('0.1'))
slider(5,20,step_size=10/3)
slider(0,1,1/3)
slider(0,1,1/3,3/5)
slider(1/2,4,1)
slider([1,2,3,4],default=5/2)
slider([3,2,1],default=3/2)
slider(['b','a'])
slider([('first',1),('second',2)])
slider(srange(0,1,1/3),default=2/3)
slider(2^53+1,2^53+5)
range_slider(5)
range_slider(5,20)
range_slider(5,20,0.5)
range_slider(-10,-1)
range_slider(1,20,4)
range_slider(5,20,default=(12,15))
range_slider(1,10,default=(-2,12))
selector([1,2])
selector([])
selector([(1,'one'),(2,'two')],default=2)
selector([1/3,2/3],ncols=2)
checkbox()
checkbox(default=0)
input_box('4+5',type=str)
input_box(None,type=str)
input_box('1/3')
input_box('4+5')
color_selector()
color_selector('orange',hide_box=True)
color_selector((0.1,0.2,0.3))
text_control('hello')""".splitlines():
    show_control(s)
