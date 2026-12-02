"""_operator imported on its own, before operator (audit B1031, review rounds)."""
import sys
import _operator

print("operator" in sys.modules)
print(_operator.add(1, 2), type(_operator.add).__name__)
print("operator" in sys.modules)
try:
    _operator.add(a=1, b=2)
except TypeError as e:
    print(e)
import operator

print(operator.add is _operator.add)
