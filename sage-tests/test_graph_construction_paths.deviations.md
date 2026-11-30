Sage 10.10 gives `3` for row `10 equal numeric labels`. Iterating that same
graph yields two vertices. The graph backend uses Python dictionary keys and
raises `NotImplementedError` when a floating-point label would merge with an
existing nonnegative integer vertex.

Sage 10.10 gives `nan` for row `40 NaN`. There are two routes between the
endpoints and a NaN weight has no ordering relative to the finite cost.
Sagebrush raises `ValueError` for an ambiguous reachable NaN weight. The
fixture also checks a sole NaN edge and a NaN in another component.
