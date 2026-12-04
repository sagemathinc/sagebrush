# multinomial, quadratic_residues, primitive_root of a negative modulus, inverse_mod of a unit modulo 0, and
# number_of_partitions of a negative n (B34 F3-F6, F8): each row as Sage 10.10 prints it, a refusal as its type and
# message.
def show(l, f):
    try:
        r = f()
        print(l, "|", r, "|", parent(r) if not isinstance(r, list) else "list")
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

# (multinomial([]) is Python's int 1 in Sage; int and Integer are one type here, B22 F1: its value only)
print("multinomial([]) |", multinomial([]))
for ks in [[1, 2, 3], [0, 0], [5], [-1, 2], [2, -1], [1/2, 1], [3/2, 1/2], [2^128, 1], [10, 10, 10], [0], [1, 1, 1, 1, 1], [7, 0, 3]]:
    show("multinomial(%s)" % ks, lambda: multinomial(ks))
show("multinomial(1, 2, 3)", lambda: multinomial(1, 2, 3))
show("multinomial(4)", lambda: multinomial(4))
for n in list(range(-20, 0)) + list(range(1, 40)) + [100, 101, 1000, 2^10 + 1]:
    show("quadratic_residues(%d)" % n, lambda: quadratic_residues(n))
show("quadratic_residues(0)", lambda: quadratic_residues(0))
for n in list(range(-30, 0)) + [1, 2, 3, 4, 9, 18, 23, 50]:
    show("primitive_root(%d)" % n, lambda: primitive_root(n))
for a, m in [(1, 0), (-1, 0), (2, 0), (0, 0), (3, 7), (3, -7), (5, -1), (5, 1), (-3, 0), (1, 1)]:
    show("inverse_mod(%d, %d)" % (a, m), lambda: inverse_mod(a, m))
for n in [-1, -5, -100, 0, 1, 5, 50]:
    show("number_of_partitions(%d)" % n, lambda: number_of_partitions(n))
