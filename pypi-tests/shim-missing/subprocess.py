"""subprocess where Sagebrush has none (pypi-tests/harness.py puts this
directory last on sys.path): there is no process to start, so a test that needs
one fails with that."""


def run(*args, **kwargs):
    raise NotImplementedError("subprocess: Sagebrush starts no processes")


Popen = check_call = check_output = call = run
