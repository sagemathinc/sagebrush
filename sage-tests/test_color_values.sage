# rewritten from public sources: Sage 10.10 printed answers.
import sys
if sys.implementation.name == 'pyjs':
    from _sage_interact import Color
def t(f):
    try: return repr(f())
    except Exception as e: return type(e).__name__
c=Color('red'); d=Color(0.1,0.2,0.3)
for x in (c,d,Color('#336699'),Color(0.5,0.5,0.5),Color('white')):
    print(x, t(lambda:x.hsv()), t(lambda:x.hls()), t(lambda:x.hsl()), t(lambda:x.rgb()), t(lambda:x.html_color()))
    print(t(lambda:x.lighter()), t(lambda:x.darker()), t(lambda:x.lighter(0.5)), t(lambda:x.darker(1/4)), t(lambda:x.blend(Color('blue'))), t(lambda:x.blend(Color('blue'),0.2)))
    print(t(lambda:x+Color('blue')), t(lambda:x*0.5), t(lambda:0.5*x), t(lambda:x/2), t(lambda:x-Color('blue')), t(lambda:x[0]), t(lambda:list(x)), t(lambda:hash(x)==hash(Color(*x))), t(lambda:type(x[0])), t(lambda:x+'blue'), t(lambda:x.blend('blue')), t(lambda:x.blend(3)))
print(t(lambda:Color(0.5,0.5,0.5,space='hsv')), t(lambda:Color(0.5,0.5,0.5,space='hls')), t(lambda:Color(0.5,0.5,0.5,space='hsl')), t(lambda:Color(1,2,3,space='zz')), t(lambda:Color(0.5)), t(lambda:Color(0.5,0.5)), t(lambda:Color('nosuch')), t(lambda:Color(c)), t(lambda:Color()), t(lambda:Color((0.5,0.2))), t(lambda:Color(None)))
print(t(lambda:c.lighter(0)), t(lambda:c.lighter(1)), t(lambda:c.lighter(2)), t(lambda:c.darker(-1)), t(lambda:c.blend(d,2)), t(lambda:hue(0.5)), t(lambda:c<d), t(lambda:c*2), t(lambda:c/0), t(lambda:c==(1.0,0.0,0.0)), t(lambda:-c))
