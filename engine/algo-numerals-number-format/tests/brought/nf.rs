//! A line-by-line front end for check/check.py: tab-separated fields in, `|`-separated fields out ("!Error" on failure).
//! Doubles travel as 16 hexadecimal digits, `-` is a missing cell.
use std::io::{BufRead, Write};
use tb_number_format::*;

fn num(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
fn cells(s: &str) -> Vec<Option<f64>> {
    s.split(',').filter(|c| !c.is_empty()).map(|c| if c == "-" { None } else { Some(num(c)) }).collect()
}
fn mode(s: &str) -> Mode {
    match s {
        "he" => Mode::HalfEven,
        "hu" => Mode::HalfUp,
        "dn" => Mode::Down,
        "up" => Mode::Up,
        "fl" => Mode::Floor,
        _ => Mode::Ceiling,
    }
}
/// mode, e(xact) or p(rinted), 0 or 1 for the negative zero: "he:e:0"
fn rounding(s: &str) -> Rounding {
    let p: Vec<&str> = s.split(':').collect();
    Rounding { mode: mode(p[0]), basis: if p[1] == "p" { Basis::AsPrinted } else { Basis::Exact }, negative_zero: p[2] == "1" }
}
fn styles() -> Vec<Style> {
    vec![
        Style::plain(), Style::grouped(",", "."), Style::grouped(".", ","), Style::indian(",", "."),
        Style::si(" ", "."), Style::si(" ", ","),
    ]
}
fn style(s: &str) -> Style {
    styles()[s.parse::<usize>().unwrap()].clone()
}
fn digits(s: &str) -> EngDigits {
    let n = s[1..].parse().unwrap();
    if s.starts_with('s') { EngDigits::Significant(n) } else { EngDigits::Places(n) }
}
/// sig:7 | places:6 | trim:6 ; min ; fixed | sci | narrower:0 | range:lo:hi:w ; rounding ; align ; zero ; drop ; style
fn column_options(s: &str) -> ColumnOptions {
    let p: Vec<&str> = s.split(';').collect();
    let (kind, n) = p[0].split_once(':').unwrap();
    let n = n.parse().unwrap();
    let q: Vec<&str> = p[2].split(':').collect();
    ColumnOptions {
        decimals: match kind {
            "sig" => Decimals::Significant(n),
            k => Decimals::Places { places: n, trim: k == "trim" },
        },
        min_decimals: p[1].parse().unwrap(),
        notation: match q[0] {
            "fixed" => Notation::Fixed,
            "sci" => Notation::Scientific,
            "narrower" => Notation::Narrower { penalty: q[1].parse().unwrap() },
            _ => Notation::Range { below: num(q[1]), above: num(q[2]), max_width: q[3].parse().unwrap() },
        },
        rounding: rounding(p[3]),
        align: match p[4] {
            "n" => Align::None,
            "r" => Align::Right,
            _ => Align::Point,
        },
        zero: if p[5].is_empty() { None } else { Some(p[5].into()) },
        drop_trailing: p[6] == "1",
        style: style(p[7]),
        ..ColumnOptions::r_style()
    }
}
fn unc(s: &str) -> UncertaintyOptions {
    let p: Vec<&str> = s.split(';').collect();
    UncertaintyOptions {
        digits: if p[0] == "pdg" { ErrorDigits::Pdg } else { ErrorDigits::Fixed(p[0].parse().unwrap()) },
        form: match p[1] {
            "par" => ErrorForm::Parenthesis,
            "full" => ErrorForm::ParenthesisFull,
            _ => ErrorForm::PlusMinus,
        },
        exponent: match p[2] {
            "never" => Exponent::Never,
            "auto" => Exponent::Auto,
            k => Exponent::Fixed(k.parse().unwrap()),
        },
        rounding: rounding(p[3]),
        error_mode: mode(p[4]),
        ..UncertaintyOptions::default()
    }
}
fn bits(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}
fn column(c: &Column) -> String {
    format!("{}|{}|{}|{}|{}", c.scientific as u8, c.width, c.decimals, c.significant, c.cells.join("|"))
}
pub fn run(f: &[&str]) -> Result<String, Error> {
    let int = |i: usize| f[i].parse::<i64>().unwrap();
    Ok(match f[0] {
        "rd" | "rs" => {
            let v = if f[0] == "rd" {
                round_decimals(num(f[1]), int(2) as i32, rounding(f[3]))?
            } else {
                round_significant(num(f[1]), int(2) as usize, rounding(f[3]))?
            };
            format!("{}|{}|{}", v.text, bits(v.value), v.exact as u8)
        }
        "col" => column(&format_column(&cells(f[2]), &column_options(f[1]))?),
        "pandas" => column(&format_column(&cells(f[1]), &ColumnOptions::pandas_style())?),
        "cplx" => {
            let [a, b] = format_complex_column(&cells(f[2]), &cells(f[3]), "i", &column_options(f[1]))?;
            format!("{}|{}", b.decimals, column(&a))
        }
        "mat" => {
            // short, or places;low;high;integer limit;rounding;zero
            let p: Vec<&str> = f[1].split(';').collect();
            let mut o = MatrixOptions::matlab_short();
            if p.len() > 1 {
                (o.places, o.low, o.high, o.integer_limit) = (p[0].parse().unwrap(), num(p[1]), num(p[2]), num(p[3]));
                (o.rounding, o.zero) = (rounding(p[4]), if p[5].is_empty() { None } else { Some(p[5].into()) });
            }
            let m = format_matrix(&cells(f[2]), &o)?;
            format!("{}|{}|{}", m.scale, m.width, m.cells.join("|"))
        }
        "eng" | "bin" => {
            let g = if f[0] == "eng" { engineering } else { binary_prefix };
            let s = g(num(f[1]), digits(f[2]), rounding(f[3]))?;
            format!("{}|{}|{}|{}", s.mantissa, s.exponent, s.prefix.unwrap_or("none"), s.with_unit(" ", "m"))
        }
        "bytes" => format_bytes(f[1].parse().unwrap(), f[2] == "1", int(3) as usize)?,
        "num" => format_number(num(f[1]), int(2) as usize, rounding(f[3]), &style(f[4]))?,
        "pct" => format_percent(num(f[1]), int(2) as usize, rounding(f[3]), &style(f[4]), "%")?,
        "unc" => {
            let u = format_uncertainty(num(f[1]), num(f[2]), &unc(f[3]))?;
            format!("{}|{}|{}|{}", u.value, u.error, u.exponent, u.text)
        }
        "asym" => {
            let u = format_uncertainty_asymmetric(num(f[1]), num(f[2]), num(f[3]), &unc(f[4]))?;
            format!("{}|{}|{}|{}|{}", u.value, u.error, u.error_minus.unwrap_or("none".into()), u.exponent, u.text)
        }
        "p" => format_p_value(
            num(f[1]),
            &PValueOptions {
                places: int(2) as usize,
                limit: num(f[3]),
                near_one: f[4] == "1",
                leading_zero: f[5] == "1",
                rounding: rounding(f[6]),
                style: Style::plain(),
            },
        )?,
        "cur" | "curm" => {
            // symbol, before or after, gap, minor digits, parentheses or minus, style, then x and rounding or minor units
            let c = Currency {
                symbol: f[1].into(),
                position: if f[2] == "b" { SymbolPosition::Before } else { SymbolPosition::After },
                gap: f[3].into(),
                minor_digits: int(4) as usize,
                negative: if f[5] == "p" { NegativeForm::Parentheses } else { NegativeForm::Minus },
            };
            if f[0] == "cur" { format_currency(num(f[7]), &c, rounding(f[8]), &style(f[6]))? } else { format_currency_minor(int(7), &c, &style(f[6]))? }
        }
        "curread" => {
            let o = ParseOptions { currency_symbols: f[2].split('|').map(String::from).collect(), ..ParseOptions::default() };
            parse_number(f[1], &style(f[3]), &o).map_or("Bad".into(), |p| format!("{}|{}", bits(p.value), p.currency as u8))
        }
        "parse" => {
            let p = parse_number(f[1], &style(f[2]), &ParseOptions::default())?;
            format!("{}|{}", bits(p.value), p.places)
        }
        "one" => match read_number(f[1], &styles()[1..5], &ParseOptions::default())? {
            Reading::Unique(p, i) => format!("{}|{i:?}", bits(p.value)),
            Reading::Ambiguous(r) => r.iter().map(|(i, p)| format!("{i}:{}", bits(p.value))).collect::<Vec<_>>().join("|"),
            Reading::Invalid(e @ (Error::AmbiguousFraction | Error::Overflow)) => format!("{e:?}"),
            Reading::Invalid(_) => "Bad".into(), // (which error a text without meaning gets is left to the fixed tests)
        },
        _ => {
            let t: Vec<&str> = f[1].split('|').collect();
            let r = parse_column(&t, &styles()[1..5], &["NA"], &ParseOptions::default())?;
            let v = r.values.map_or("none".into(), |v| v.iter().map(|x| x.map_or("-".into(), bits)).collect::<Vec<_>>().join(","));
            format!("{:?}|{:?}|{:?}|{:?}|{v}", r.verdict, r.counts, r.dominant, r.failures)
        }
    })
}
fn main() {
    let out = std::io::stdout();
    let mut out = std::io::BufWriter::new(out.lock());
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        let f: Vec<&str> = line.split('\t').collect();
        let t = run(&f).unwrap_or_else(|e| format!("!{e:?}"));
        writeln!(out, "{t}").unwrap();
    }
}
