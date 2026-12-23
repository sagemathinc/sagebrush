"""Optional profile workloads. Keep startup and verification outside hot()."""
import sys
import run


def hot(fn, repeat, op):
    for _ in range(repeat):
        run.fresh(op)
        result = fn()
    return result


def main():
    mode, op, n, repeat = sys.argv[1:]
    make = run.numeric
    if mode == "sage":
        run.install_codecs()
        make = run.sage_case
    fn, check = make(op, int(n))
    assert check(fn())
    if run.JS:
        value = hot(fn, int(repeat), op)
    else:
        import cProfile
        import pstats
        profiler = cProfile.Profile()
        value = profiler.runcall(hot, fn, int(repeat), op)
        pstats.Stats(profiler).strip_dirs().sort_stats("tottime").print_stats(10)
    assert check(value)


if __name__ == "__main__":
    main()
