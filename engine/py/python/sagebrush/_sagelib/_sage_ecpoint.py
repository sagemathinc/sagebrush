"""The point of an elliptic curve over a finite field from what is typed in E(...).

Rewritten from public sources: the examples of Sage's manual ("Points on
elliptic curves"), answers printed by Sage 10.10, and the proofs below.

The curve is y^2 + a1*x*y + a3*y = x^3 + a2*x^2 + a4*x + a6; its projective
equation is y^2*z + a1*x*y*z + a3*y*z^2 = x^3 + a2*x^2*z + a4*x*z^2 + a6*z^3.

1. For z = 0 the equation says x^3 = 0. So (0 : 1 : 0) is the only point with
   z = 0, in every characteristic.
2. For z != 0, (x : y : z) = (x/z : y/z : 1), and the equation is the affine one
   at (x/z, y/z).
3. Let (x, y) be a point over another field, with p in a denominator of x or y,
   so that it has no residues in the finite field. If y != 0 and both x/y and 1/y
   have residue 0, then (x/y : 1 : 1/y) are coordinates of the same point that
   reduce to (0 : 1 : 0). In every other case the reduced point has z = 0 and
   x != 0, and by 1 it isn't on the curve.
4. Let (x : y : z) be a point over the integers modulo n; no prime dividing n
   divides all three coordinates. If p divides n, reduction modulo p is a ring
   map to every field of characteristic p. It keeps the equation, the image
   isn't (0, 0, 0), and scaling the point scales the image, so the image is a
   point, for which 1 and 2 hold. z may be 0 with x != 0, or have no inverse.
   If it has one, dividing by z before the map gives the same as after it.
   If p doesn't divide n there is no ring map. Where z has no inverse there
   are no affine coordinates either, and the representatives of the same point
   lead to different points: modulo 21, (0 : 1 : 15) = (0 : 17 : 3), but
   modulo 5 these are (0 : 1 : 0) and (0 : 4 : 1). So that is refused.
   Which case it is, one coordinate c != 0 tells: the representatives of c
   and -c add up to n, whose image is 0 exactly if p divides n.

The error texts are those Sage prints wherever the kind of error is the same.
"""


def affine_point(args, field, on_curve, as_point, text):
    """The point E(*args): (x, y), two elements of the field, or None for infinity.

    args      the tuple of the arguments
    field     field(c) converts c, or raises TypeError, ValueError or
              ZeroDivisionError, which go through to the caller
    on_curve  on_curve(x, y): whether two field elements satisfy the equation
    as_point  as_point(t): None if t is no point of an elliptic curve, else
              (whether its curve is this one, its three projective coordinates)
    text      the curve's printed description, for the error texts

    Two or three coordinates may be given one by one or as one list or tuple.
    One zero, of whatever ring, stands for infinity. A point of another curve
    counts by its coordinates only.
    """
    if len(args) == 1:
        arg = args[0]
        if isinstance(arg, int) and not arg:
            return None
        if not isinstance(arg, (list, tuple)):
            return _from_one(arg, field, on_curve, as_point, text)
        args = arg
    elif not args:
        raise IndexError("tuple index out of range")
    if len(args) == 2:
        x, y = args
        if x is None or y is None:
            raise TypeError("None is not a coordinate")
        return _checked(field(x), field(y), on_curve, text)
    if len(args) == 3:
        return _from_projective(args, field, on_curve, text)
    if len(args) > 3 and as_point(args[0]) is not None:
        raise TypeError("a point takes no further coordinates")
    raise _wrong_number(args)


def _checked(x, y, on_curve, text):
    if on_curve(x, y):
        return x, y
    raise _not_on_curve([x, y, 1], text)


def _not_on_curve(coordinates, text):
    return TypeError("Coordinates %r do not define a point on %s" % (coordinates, text))


def _wrong_number(args):
    """args: the list or tuple of coordinates, or the tuple of all arguments."""
    return TypeError("v (=%r) must have 3 components" % (args,))


def _from_projective(coordinates, field, on_curve, text):
    x, y, z = coordinates
    if x is None or y is None or z is None:
        raise TypeError("None is not a coordinate")
    x, y, z = field(x), field(y), field(z)
    if z:
        return _checked(x / z, y / z, on_curve, text)
    if x:
        # Shown with the last coordinate that isn't 0 scaled to 1.
        raise _not_on_curve([x / y, 1, 0] if y else [1, 0, 0], text)
    if y:
        return None
    raise ValueError(
        "[0, 0, 0] does not define a valid projective point since all entries are zero"
    )


def _from_one(arg, field, on_curve, as_point, text):
    """One argument that is no list or tuple: a point, or a zero."""
    # Most zeros are seen here, before the longer question for a point.
    if not hasattr(arg, "__len__") and not arg and arg == 0:
        return None
    found = as_point(arg)
    if found is not None:
        same, (x, y, z) = found
        if not z:
            if not x:
                return None
            return _from_modular(x, y, z, field, on_curve, text)
        try:
            x, y = x / z, y / z
        except ZeroDivisionError:
            return _from_modular(x, y, z, field, on_curve, text)
        if same:
            return x, y
        try:
            image = field(x), field(y)
        except ZeroDivisionError:
            if _reduces_to_infinity(x, y, field):
                return None
            raise
        return _checked(image[0], image[1], on_curve, text)
    # (0, 0, 0) is no point, so a vector of zeros is no zero here.
    if not hasattr(arg, "__len__") and arg == 0:
        return None
    raise _wrong_number((arg,))


def _from_modular(x, y, z, field, on_curve, text):
    """Case 4 above: a point over the integers modulo n without affine coordinates."""
    image = _from_projective((x, y, z), field, on_curve, text)
    c = z if z else x
    if field(c) + field(-c):
        raise TypeError("the point can't be reduced to a point on %s" % text)
    return image


def _reduces_to_infinity(x, y, field):
    """Case 3 above: whether y != 0 and x/y and 1/y both have residue 0."""
    try:
        return not field(x / y) and not field(1 / y)
    except (ZeroDivisionError, TypeError, ValueError):
        return False


def points_over(ring, field, natural_map, group, text):
    """What E(ring) gives: the group of points over the curve's own field.

    ring         a ring, given between the parentheses in place of coordinates
    field        the curve's field
    natural_map  natural_map(ring): whether the field has a natural map into it
    group        group(): the group of points over the field
    text         the curve's printed description

    Without a natural map the curve has no equation over the ring: ValueError.
    Points over any other ring are not available: NotImplementedError.
    """
    if ring == field:
        return group()
    if not natural_map(ring):
        raise ValueError(
            "There must be a natural map S --> R, but S = %s and R = %s" % (field, ring)
        )
    raise NotImplementedError("the points of %s over %s aren't available yet" % (text, ring))
