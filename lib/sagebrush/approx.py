__doc__ = """Functions as polynomials and rational functions, and derivatives of high order.

    from sagebrush.approx import minimax
    import numpy as np
    minimax(np.exp, 5).error     # 4.5e-05

    minimax             the best approximation of a function by a polynomial or a quotient of two, with a proved lower
                        bound
    chebyshev_series    a function on an interval as a Chebyshev series, its degree found
    ChebyshevSeries     such a series: values, roots, integral, derivative, minimum, arithmetic
    NotResolved         the error if the function needs more coefficients than allowed
    cheb2poly           Chebyshev coefficients to powers
    poly2cheb           powers to Chebyshev coefficients
    cheb2leg            Chebyshev to Legendre coefficients
    leg2cheb            Legendre to Chebyshev coefficients
    robust_pade         a Pade approximant from rounded Taylor coefficients
    nth_derivative      a derivative of order 1 to 8, with an estimate of its error
    jacobian_matrix     the Jacobian matrix at a point, with estimates of the errors
    hessian_matrix      the matrix of second derivatives
    complex_step        a first derivative from complex values, without cancellation
    difference_weights  finite difference weights for any points, with proved bounds

Interpolation through points is in scipy.interpolate.

Each is also in `sagebrush` itself: sagebrush.minimax.  Each has its own help, help(sagebrush.approx.minimax).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.approx")
