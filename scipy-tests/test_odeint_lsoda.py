"""Pinned live-oracle short LSODA gate; see design/odeint-lsoda.md."""
from _odeint_checks import run, wrapper_checks, analytic_checks
from _odeint_fixtures import SHORT

run(SHORT,include_lu=True)
wrapper_checks()
analytic_checks()
