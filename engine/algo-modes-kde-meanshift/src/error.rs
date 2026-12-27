use std::fmt;

/// Everything that can go wrong; nothing here panics.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// No points.
    Empty,
    /// Lengths that do not fit together, or d outside 1..=MAX_DIM.
    Shape,
    /// A coordinate that is NaN or infinite.
    NotFinite,
    /// A coordinate or bandwidth too large or too small for the arithmetic (SPEC.md, section 4).
    Range,
    /// h <= 0 or NaN.
    BadBandwidth,
    /// A weight that is negative, NaN or infinite, or weights too far apart.
    BadWeight,
    /// No weight is positive (for leave-one-out: fewer than two are).
    ZeroWeight,
    /// atol or rtol negative or NaN.
    BadTolerance,
    /// Another parameter outside its range.
    BadParameter,
    /// More points than MAX_POINTS, or not enough memory for the arrays that grow with them.
    TooLarge,
    /// No point lies within h of any seed.
    NoSeedReached,
    /// Not offered for this kernel.
    Unsupported,
    /// The cancel function said stop.
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Error::Empty => "no points",
            Error::Shape => "lengths do not match, or the dimension is 0 or above 2^26",
            Error::NotFinite => "a coordinate is not finite",
            Error::Range => "a number is outside the supported range",
            Error::BadBandwidth => "the bandwidth must be positive",
            Error::BadWeight => "weights must be finite, nonnegative and of comparable size",
            Error::ZeroWeight => "too few points of positive weight",
            Error::BadTolerance => "tolerances must be nonnegative",
            Error::BadParameter => "a parameter is outside its range",
            Error::TooLarge => "too many points or not enough memory",
            Error::NoSeedReached => "no point lies within the bandwidth of any seed",
            Error::Unsupported => "not available for this kernel",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}
