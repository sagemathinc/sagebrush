import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    t=table(columns=[[1,2],[33,4]],header_row=['a','b'],header_column=['id','x','y'],frame=True,align='right')
    print(t)
    print(t.options())
    print(t.options(frame=False,align='center',header_row=False))
    print(t.options())
    print(t)
    print(table([1,2,3]))
    print(table([[1,2],[3]],header_column=True))
    show(lambda:t.options(header_column=1))
    show(lambda:table([[1]],columns=[[2]]))
    show(lambda:table([]))
except Exception as e:
    print(type(e).__name__, str(e))
