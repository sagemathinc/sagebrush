# Sums whose ends or terms need numeric values of erf and zeta. They have none under plain CPython,
# so this file has no copy in preparsed/ (see test_sum_float_ranges for the others).
var('k n x m y'); g = function('g')
def show(t, f, h=None):
    try:
        if h: h()
        print(t, '->', f())
    except Exception as e:
        print(t, '-> error')
    forget()
show('erf(k),k,0.5,4', lambda: sum(erf(k),k,0.5,4))
show('k,k,x,erf(1)+x', lambda: sum(k,k,x,erf(1)+x))
show('1,k,0,zeta(3)', lambda: sum(1,k,0,zeta(3)))
show('1,k,0,erf(2)+3', lambda: sum(1,k,0,erf(2)+3))
show('1,k,0.0,erf(1)', lambda: sum(1,k,0.0,erf(1)))
show('1,k,erf(1),zeta(3)+2', lambda: sum(1,k,erf(1),zeta(3)+2))
show('k,k,0,exp(erf(1))', lambda: sum(k,k,0,exp(erf(1))))
show('1,k,0,erf(1)*3', lambda: sum(1,k,0,erf(1)*3))
show('1,k,0,exp(erf(1))', lambda: sum(1,k,0,exp(erf(1))))
show('1,k,1/10,erf(1)', lambda: sum(1,k,1/10,erf(1)))
show('1,k,erf(1)-3,erf(1)', lambda: sum(1,k,erf(1)-3,erf(1)))
show('k,k,0.5,erf(1)+3', lambda: sum(k,k,0.5,erf(1)+3))
show('1,k,0,erf(1)', lambda: sum(1,k,0,erf(1)))
show('k,k,0,zeta(3)', lambda: sum(k,k,0,zeta(3)))
