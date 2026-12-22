"""Negative controls for each identity, using the smallest case per operation."""
import json
import sys
import run


def corrupt(op, result):
    if op in ("rankZZ", "rankK", "cusp"):
        return result - 1
    if op == "galois":
        class Trivial:
            def order(self):
                return 1
        return Trivial()
    if op == "Tate":
        class Good:
            def kodaira_symbol(self):
                return "I0"
        return Good()
    if op in ("Delta", "E4"):
        return [result[0]+1]
    if op in ("mul61", "mul89", "inv2", "LLL"):
        result[0, 0] += 1
    elif op == "kernel":
        # The zero vector also satisfies A v = 0. Reject a zero basis.
        class Fake:
            def dimension(self):
                return 1

            def basis(self):
                return [[0]*len(result.basis()[0])]
        return Fake()
    elif op in ("minpoly", "charK", "minK", "mulQ", "mul2", "compose", "resultant"):
        return result + 1
    elif op == "multi":
        result[0] += 1
    elif op == "quo":
        return result[0], result[1] + 1
    elif op == "sat":
        return result[0], result[1] - 1
    elif op in ("elim", "intersect", "quotient"):
        return result.ring().ideal(1)
    elif op == "minimize":
        result.x[0] += 1
    elif op == "ivp":
        result.y[0, -1] += 1
    elif op == "quad":
        return result[0] + 1, result[1]
    elif op == "assign":
        result[1][0] = result[1][1]
    elif op == "lu":
        result[0][0, 0] += 1
    else:
        result[0] += 1
    return result


def main():
    mode = sys.argv[1]
    if mode == "sage":
        run.install_codecs()
    make = run.sage_case if mode == "sage" else run.numeric
    with open("rows.json") as f:
        group = json.load(f)[mode]
    for op, sizes, _, _ in group:
        fn, check = make(op, sizes[0])
        value = fn()
        if not check(value) or check(corrupt(op, value)):
            raise AssertionError(op)
        print("rejected", op)


if __name__ == "__main__":
    main()
