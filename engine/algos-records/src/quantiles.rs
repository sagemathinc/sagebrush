//! Order statistics by selection (engine/algo-records-quantiles), for lib/_packs/records_quantiles.py.

use algohost::*;
use tb_quantiles::{quantiles, Error, NanPolicy, Options, Prob, QuantileType};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        Error::NanInData(_) => own(0),
        _ => HOST,
    }
}

/// The values at given places of each row, as if the row were sorted.  Arrays: the rows one after the other (float64 or
/// float32), the places (uint32, from 0, below a row's length).  Number: the rows.  Result: a row of values for each row,
/// of the data's type; a zero is +0.0.  Own error 0: a NaN.
pub const PLACES: Kernel = Kernel {
    name: "places",
    what: "Selecting order statistics",
    // For one row of n values and m places, as wasm32 lays them out: the row as float64 if it comes as float32 (8 n) and
    // its keys (8 n); a sample or the medians of pieces of 1024 (n / 100 and 16 kB at most); for each place its fraction
    // (24), the same in lowest terms (24), its two neighbours and weight (40), its rank twice (8), once more to sort them
    // (4), its value (8).  Then all values as float64, and once more as float32.  (`len` doesn't say which type it is.)
    need: |x, len| {
        let (&[rows], &[values, m]) = (x, len) else { return Need::default() };
        let (n, out) = (values / rows.max(1.0), rows * m);
        Need { work: 16.0 * n + n / 100.0 + 108.0 * m + 12.0 * out + 65536.0, largest: (8.0 * n).max(40.0 * m).max(8.0 * out), results: 8.0 * out }
    },
    run: |call| {
        let [rows] = call.numbers()?;
        let (rows, data, places) = (rows as usize, call.array(0).ok_or(HOST)?, call.u32s(1)?);
        let len = match &data {
            Array::F64(v) => v.len(),
            Array::F32(v) => v.len(),
            _ => return Err(HOST),
        };
        if rows == 0 || len == 0 || len % rows != 0 {
            return Err(HOST);
        }
        let (n, m) = (len / rows, places.len());
        // Definition 1 at the exact fraction k/n is the k-th smallest value
        let mut p: Vec<Prob> = room(m)?;
        for part in places.chunks(BLOCK) {
            polled()?;
            for &k in part {
                if k as usize >= n {
                    return Err(HOST);
                }
                p.push(Prob::Ratio(k as u64 + 1, n as u64));
            }
        }
        let options = Options { kind: QuantileType::new(1).map_err(code)?, fuzz: false, nan: NanPolicy::Error };
        let mut out: Vec<f64> = room(rows.checked_mul(m).ok_or(MEMORY)?)?;
        let mut row: Vec<f64> = room(if matches!(data, Array::F32(_)) { n } else { 0 })?;
        for i in 0..rows {
            let x = match &data {
                Array::F64(v) => &v[i * n..(i + 1) * n],
                Array::F32(v) => {
                    row.clear();
                    for part in v[i * n..(i + 1) * n].chunks(BLOCK) {
                        polled()?;
                        row.extend(part.iter().map(|&x| x as f64));
                    }
                    &row
                }
                _ => return Err(HOST),
            };
            out.extend(quantiles(x, &p, &options, &stop).map_err(code)?.values);
        }
        if matches!(data, Array::F32(_)) {
            let mut single: Vec<f32> = room(out.len())?;
            for part in out.chunks(BLOCK) {
                polled()?;
                single.extend(part.iter().map(|&x| x as f32));
            }
            return call.give(Array::F32(single), &[rows, m]);
        }
        call.give(Array::F64(out), &[rows, m])
    },
};

/// How many numbers a loop handles between two polls.
const BLOCK: usize = 1 << 20;

fn polled() -> Result<(), i32> {
    if stop() { Err(STOPPED) } else { Ok(()) }
}

/// An empty list with room for n.
fn room<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}
