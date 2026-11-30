# _operator imported before operator still has CPython's functions and getter classes (a review's hold), compared with
# CPython line for line by csv-operator.test.ts; a fresh process, so _operator comes first
import _operator
print("getters first", (hasattr(_operator, "itemgetter"), hasattr(_operator, "attrgetter"), hasattr(_operator, "methodcaller")))
import operator
print("after operator", _operator.itemgetter is operator.itemgetter, type(operator.add).__name__, type(_operator.add).__name__)
print("the same function", operator.add is _operator.add, operator.iconcat([1], [2]))
print("its dunder aliases", operator.add is operator.__add__, operator.iconcat is operator.__iconcat__, operator.index is operator.__index__)
