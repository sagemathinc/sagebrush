"""Full-tier LSODA corpus, selected by its resolved directory."""
import os
import sys
sys.path.insert(0,os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from _odeint_checks import run
from _odeint_fixtures import LONG

run(LONG)
