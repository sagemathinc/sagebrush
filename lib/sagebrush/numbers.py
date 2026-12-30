__doc__ = """Numbers as text: rounding, units, currency, uncertainties, columns; and reading them back.

    from sagebrush.numbers import format_uncertainty, format_bytes
    format_uncertainty(1.2345, 0.0012)     # '1.2345(12)'
    format_bytes(123456789)     # '118 MiB'

    Style                  decimal mark, group separators, minus sign
    round_decimals         round to a number of decimals, by any of six rules
    round_significant      round to a number of significant digits
    format_number          with a number of decimals
    format_significant     with a number of significant digits
    format_percent         as a percentage
    format_currency        an amount of money
    format_currency_minor  an amount in cents
    engineering            with an SI prefix: 1.5 k
    binary_prefix          with a binary prefix: 1.5 Ki
    format_bytes           a size in bytes
    ordinal                1st, 2nd, 3rd
    format_uncertainty     a value with its uncertainty: 1.234(5)
    format_p_value         a p-value: <0.001
    format_column          a column, its decimal points aligned
    format_matrix          a matrix, its columns aligned
    parse_number           a number from text
    parse_column           a column of numbers from texts

Each is also in `sagebrush` itself: sagebrush.Style.  Each has its own help, help(sagebrush.numbers.Style).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.numbers")
