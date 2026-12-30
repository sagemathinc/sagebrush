//! How large a unit of rounding is in each coordinate of each point, for the joining of vertices (SPEC.md, section 6).  By columns: a time beside a length
//! says nothing about the length's digits.  algo-polygons-delaunay-nd and algo-triangles-power-voronoi have the same file.

/// Half a unit in the last place of 1.
pub(crate) const U: f64 = 1.0 / (1u64 << 53) as f64;
/// Turning a point puts the rounding of its large coordinates into the small: the size of a coordinate is at least this part of the largest one of its point,
const PART: f64 = 0.125;
/// but only of columns whose usual size is at most so many times its own.  (A time beside a length says nothing about the length's digits.)
const LIKE: f64 = 1048576.0;
/// A column's usual size counts for a point up to so many times the point's own largest coordinate.
const OWN: f64 = 1024.0;
/// Up to so many units a column, or a point, can be nothing but rounding of the others.
const NOISE: f64 = 16.0;
/// So many zero bits at the end of a number are no accident; half as many in two different numbers of a column.
const CHANCE: i64 = 20;

/// What one column says of its rounding.  (Its last digits prove nothing against it: a clock of 256 ticks a second gives long numbers with a common last step.)
#[derive(Clone, Copy)]
pub(crate) struct Column {
    /// it has none
    pub exact: bool,
    /// the usual size of its numbers
    pub scale: f64,
}
/// The size that the numbers of a point have at least in a column of this scale, `own` being the largest of them in the columns with rounding.
pub(crate) fn least(scale: f64, own: f64) -> f64 {
    if own > NOISE * U * scale { scale.min(OWN * own) } else { scale }
}
/// The largest coordinate of a point in the columns with rounding.
pub(crate) fn largest(p: &[f64], columns: &[Column], of: impl Fn(&Column) -> bool) -> f64 {
    p.iter().zip(columns).filter(|(_, c)| !c.exact && of(c)).fold(0.0f64, |m, (v, _)| m.max(v.abs()))
}

/// The size of each coordinate of each point: U times that is a unit of its rounding.  By columns (SPEC.md, section 6).
///
/// `x` are the points as given, d numbers each, and `s` the same over a power of 2, all below 1 or not far from it, with numbers that are tiny beside the others
/// perhaps 0; `one` is room for a column.  What it returns is said of the columns of `s`.
pub(crate) fn sizes(x: &[f64], s: &[f64], d: usize, sizes: &mut [f64], one: &mut Vec<f64>) -> Vec<Column> {
    // the median of those that aren't 0
    let mut usual = |all: &mut dyn Iterator<Item = f64>| {
        one.clear();
        one.extend(all.map(f64::abs).filter(|v| *v > 0.0));
        let k = one.len() / 2;
        if k == 0 { one.first().copied().unwrap_or(0.0) } else { *one.select_nth_unstable_by(k, f64::total_cmp).1 }
    };
    // for each column: is it without rounding, its usual size; and the middle
    let (mut columns, mut middles): (Vec<Column>, Vec<f64>) = (Vec::with_capacity(d), Vec::with_capacity(d));
    for j in 0..d {
        let column = || s.iter().skip(j).step_by(d).copied();
        let exact = exact(x.iter().skip(j).step_by(d).copied());
        let scale = usual(&mut column());
        let (low, high) = column().fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), v| (l.min(v), h.max(v)));
        let middle = usual(&mut column().map(|v| v - low)) + low;
        columns.push(Column { exact, scale });
        middles.push(if middle <= high { middle } else { high });
    }
    let most = usual(&mut s.chunks_exact(d).map(|p| p.iter().zip(&middles).fold(0.0f64, |m, (v, c)| m.max((v - c).abs()))));
    // (a column can be nothing but rounding of the others)
    let wide: Vec<Column> = columns.iter().map(|c| Column { scale: if c.scale <= NOISE * U * most { most } else { c.scale }, ..*c }).collect();
    for (p, sizes) in s.chunks_exact(d).zip(sizes.chunks_exact_mut(d)) {
        let own = largest(p, &wide, |_| true);
        for (j, (size, c)) in sizes.iter_mut().zip(&wide).enumerate() {
            if !c.exact {
                let like = largest(p, &wide, |k| k.scale <= LIKE * c.scale);
                *size = p[j].abs().max(least(c.scale, own)).max(PART * like);
            }
        }
    }
    columns
}
/// Has a column no rounding?  Let 2^e be the greatest power of 2 of which all its numbers are whole multiples: do so many different numbers say so that it is no
/// accident, with few steps of 2^e between them and the last ten bits free?  Or are they whole numbers, of a size where a double could have a fraction?  (That is too
/// much to believe now and then.  Then vertices stay apart, which does little harm.)
fn exact(column: impl Iterator<Item = f64> + Clone) -> bool {
    let some = column.clone().filter(|v| *v != 0.0);
    let Some(step) = some.clone().map(last).min() else { return true };
    let (low, high) = column.clone().fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), v| (l.min(v), h.max(v)));
    if low == high {
        return true;
    }
    // the last bits of the largest number that are 0 in all; and how many different numbers say so
    let free = step - (exponent(low.abs().max(high.abs())) - 53);
    if free <= 0 || step >= 0 {
        return free > 0;
    }
    let range = exponent(high / 2.0 - low / 2.0) + 1 - step;
    let first = some.clone().next();
    range <= 20 && 2 * free >= CHANCE && (free >= CHANCE || some.clone().any(|v| first != Some(v)))
}
/// The exponent e of the last bit of a number that isn't 0: it is an odd multiple of 2^e.
fn last(v: f64) -> i64 {
    let (e, m) = ((v.to_bits() >> 52 & 0x7ff) as i64, v.to_bits() & ((1 << 52) - 1));
    let m = if e == 0 { m } else { m | 1 << 52 };
    e.max(1) - 1075 + m.trailing_zeros() as i64
}

/// floor(log2 |x|) + 1 for a normal number.
pub(crate) fn exponent(x: f64) -> i64 {
    ((x.to_bits() >> 52) & 0x7ff) as i64 - 1022
}
