"""doctest where Sagebrush has none (pypi-tests/harness.py puts this directory
last on sys.path): the OutputChecker a suite derives its own from. Nothing here
runs a doctest."""


class OutputChecker:
    def check_output(self, want, got, optionflags):
        return want == got
