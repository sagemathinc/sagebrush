"""from _operator import *, cold, in a fresh process (audit B1031, review rounds 3 and 4)."""
import sys
from _operator import *

print(add(1, 2), mul(2, 3), type(add).__name__, index(5))
print("operator" in sys.modules)
import operator

print(operator.add is add, operator.mul(2, 3))
