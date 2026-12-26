# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    for name in [('b',), ('c',), ('foo','bar'), ("a'b",), ('a"b',), ('d',3), ['b'], "a'b",
                 'a"b', "''''", 'a b', "a\tb", 'a,b', 'a\\b', 'a\nb', 'b@c']:
        try:
            print(QQ.__getitem__(['a',name]))
        except Exception as err:
            print(type(err).__name__, str(err))
except Exception as err:
    print(type(err).__name__, str(err))
