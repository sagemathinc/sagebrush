//! Printing, rounding and reading numbers for tables, on exact decimals. See SPEC.md.

mod column;
mod dec;
mod eng;
mod error;
mod parse;
mod round;
mod style;
mod uncertainty;

pub use column::{
    format_column, format_complex_column, format_matrix, Align, Column, ColumnOptions, Decimals, Matrix, MatrixOptions,
    Notation,
};
pub use dec::{Basis, Dec, Mode};
pub use eng::{binary_prefix, engineering, format_bytes, EngDigits, Scaled};
pub use error::Error;
pub use parse::{
    parse_column, parse_number, read_number, ColumnReading, ParseOptions, Parsed, Reading, Verdict,
};
pub use round::{round_decimals, round_significant, Rounded, Rounding};
pub use style::{
    format_currency, format_currency_minor, format_number, format_percent, ordinal, Currency, NegativeForm, Style,
    SymbolPosition,
};
pub use uncertainty::{
    format_p_value, format_uncertainty, format_uncertainty_asymmetric, ErrorDigits, ErrorForm, Exponent, PValueOptions,
    Uncertain, UncertaintyOptions,
};

/// Digits, decimals and exponents a caller may ask for: the sum of two of them and a double's exponent is an i32.
pub const MAX_PLACES: usize = 1_000_000_000;

thread_local! {
    static STOP: std::cell::Cell<Option<fn() -> bool>> = const { std::cell::Cell::new(None) };
}

/// Runs `f`; its loops ask `stop` too, not only the engine's own flag (a module of kernels has another host to ask).
pub fn with_stop<T>(stop: fn() -> bool, f: impl FnOnce() -> T) -> T {
    let before = STOP.replace(Some(stop));
    let result = f();
    STOP.set(before);
    result
}

/// Every 256 cells: has the caller asked for a stop?
pub(crate) fn poll(i: usize) -> Result<(), Error> {
    if i & 255 == 0 && (sagebrush_interrupt::requested() || STOP.get().is_some_and(|stop| stop())) {
        return Err(Error::Interrupted);
    }
    Ok(())
}
