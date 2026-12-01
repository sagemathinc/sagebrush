# Exact polynomial inputs pinned to Sage 10.10.
def show(label, result):
    try:
        print(label, result())
    except Exception as e:
        print(label, type(e).__name__)

Q = QQ['x']
show("large root index", lambda: Q(2)**(QQ(1)/2**30))
show("large root index on denominator", lambda: Q(QQ(1)/2)**(QQ(1)/2**30))
show("large root index on unit", lambda: Q(1)**(QQ(1)/2**30))
show("root at bit length", lambda: Q(2)**(QQ(1)/2))
show("signed rational exact root", lambda: Q(-QQ(27)/8)**(QQ(1)/3))
show("mixed-script coefficient", lambda: Q('x + 1\u0660'))
show("mixed-script exponent", lambda: Q('x^1\u0660'))
show("ASCII rational", lambda: Q('x + 10/20'))
show("Unicode identifier", lambda: QQ['a\u0660']('a\u0660 + 10'))
