"""R mode's example runner for the function catalog (catalog/SCHEMA.md,
Examples; lib/_catalog.py RUNNERS): an example's code runs as
`sagebrush --r -c CODE` runs it (lib/_rill run: a fresh session, one
statement at a time, each visible value printed), and its result is what
that prints, stdout and stderr in the order written, an error's message
last.
"""

# (the first megabyte an example prints is kept, as lib/_matlab_examples.py keeps it)
LIMIT = 1 << 20


def run(code):
    """What `sagebrush --r -c code` prints, stdout and stderr together"""
    import _rill
    parts = []
    n = [0]

    def write(s):
        if n[0] < LIMIT:
            s = s[:LIMIT - n[0]]
            parts.append(s)
            n[0] += len(s)

    _rill.run(code, write, write)
    return "".join(parts)
