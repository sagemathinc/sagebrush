/// Everything that can go wrong; no function of this crate panics.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// A NaN or an infinity where a number is needed.
    NonFinite,
    /// A digit count, number of places, width or exponent outside its documented range.
    BadDigits,
    /// A style with a mark that is empty, too long, clashing or holds a letter or digit, a minus sign that begins with a blank, or a group size of 0.
    BadStyle,
    /// A numeral that does not follow the grammar.
    BadNumeral,
    /// Group separators in wrong places.
    BadGrouping,
    /// A fraction with denominator 0.
    ZeroDenominator,
    /// A fraction whose blank may also be a group separator.
    AmbiguousFraction,
    /// The value is beyond the f64 range.
    Overflow,
    /// An uncertainty that is not positive and finite.
    BadUncertainty,
    /// A p-value outside [0, 1], or a limit below the last decimal shown.
    BadProbability,
    /// Slices whose lengths differ.
    LengthMismatch,
    /// Input or output beyond the documented size.
    TooLarge,
    /// The caller asked for a stop.
    Interrupted,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::NonFinite => "the number is not finite",
            Error::BadDigits => "a digit count or exponent is out of range",
            Error::BadStyle => "the number style is not valid",
            Error::BadNumeral => "not a number",
            Error::BadGrouping => "group separators in wrong places",
            Error::ZeroDenominator => "a fraction with denominator 0",
            Error::AmbiguousFraction => "a blank that may group digits or precede a fraction",
            Error::Overflow => "the number is too large for a double",
            Error::BadUncertainty => "the uncertainty is not positive and finite",
            Error::BadProbability => "not a probability, or a limit below the last decimal shown",
            Error::LengthMismatch => "the lengths differ",
            Error::TooLarge => "the input or output is too large",
            Error::Interrupted => "interrupted",
        })
    }
}

impl std::error::Error for Error {}
