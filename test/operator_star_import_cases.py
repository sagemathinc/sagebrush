# _operator imported before operator, then star-imported: every public name, as CPython's, compared with CPython by
# csv-operator.test.ts; a fresh process, so _operator comes first
import _operator
from _operator import *

names = dict(globals())
print("star import", [n in names for n in ("add", "iconcat", "index", "itemgetter", "attrgetter", "methodcaller")])
import operator
print("after operator", operator.add is _operator.add, operator.add is operator.__add__, operator.itemgetter is _operator.itemgetter)
