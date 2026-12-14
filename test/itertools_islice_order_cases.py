from itertools import islice

class Bound:
    def __init__(self, name, values, trace):
        self.name, self.values, self.trace = name, iter(values), trace
    def __index__(self):
        self.trace.append(self.name)
        return next(self.values)

# The same object can supply different start and stop values.
trace = []
x = Bound('shared', [0, 1], trace)
print('shared', list(islice([42], x, x)), trace)

# Bounds are converted start, stop, step, before obtaining the source iterator.
class Source:
    def __init__(self, trace): self.trace = trace
    def __iter__(self):
        self.trace.append('iter')
        return iter([10, 20, 30, 40])
trace = []
print('separate', list(islice(Source(trace), Bound('start', [0], trace),
    Bound('stop', [4], trace), Bound('step', [2], trace))), trace)

# Invalid start is reported after converting stop, before step or source.
trace = []
try:
    islice(Source(trace), Bound('start', [-1], trace),
        Bound('stop', [4], trace), Bound('step', [1], trace))
except ValueError as e:
    print('invalid-start', type(e).__name__, str(e), trace)

trace = []
print('stop-only', list(islice(Source(trace), Bound('stop', [1], trace))), trace)
print('none-start', list(islice([10, 20], None, 2)))

# A failed conversion still precedes stop; it is reported only after both.
class FailingBound:
    def __init__(self, trace): self.trace = trace
    def __index__(self):
        self.trace.append('start-error')
        raise BaseException('index')
trace = []
try:
    islice(Source(trace), FailingBound(trace), Bound('stop', [2], trace))
except ValueError as e:
    print('failed-start', type(e).__name__, str(e), trace)

for stop in [-1, -2, 2**63, 2**63 - 1]:
    try:
        print('stop-boundary', stop, list(islice([], stop)))
    except ValueError as e:
        print('stop-boundary', stop, type(e).__name__, str(e))

# When both bounds fail conversion, the stop diagnostic takes precedence.
try:
    islice([], 'a', 'b')
except ValueError as e:
    print('both-invalid', type(e).__name__, str(e))
