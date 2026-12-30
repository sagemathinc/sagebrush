//! One calibrator per class against all others, with the probabilities normalised.
use crate::util::{all_finite, check_labels, check_rows, mapped, with_room, Clock, PIECE};
use crate::{Cancel, Error, Isotonic, IsotonicParams, Outside, Sigmoid};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Sigmoid,
    /// Increasing; points outside the fitted range take the value at the nearer end.
    Isotonic,
}

#[derive(Clone, Debug, PartialEq)]
enum One {
    Sigmoid(Sigmoid),
    Isotonic(Isotonic),
}

/// Calibrators for the columns of a table of scores. A single column holds the scores of the second of two classes.
#[derive(Clone, Debug, PartialEq)]
pub struct OneVsRest {
    columns: Vec<One>,
}

impl OneVsRest {
    /// With [`Method::Sigmoid`] look at `sigmoid(j).error()` for each column j: None means that no bound was found and that this column's fit can be far from its
    /// minimum, though the result is `Ok`. It happens with weights over very many powers of ten.
    pub fn fit(scores: &[f64], columns: usize, labels: &[usize], weights: Option<&[f64]>, method: Method, cancel: Cancel) -> Result<OneVsRest, Error> {
        let mut clock = Clock::new(cancel);
        let clock = &mut clock;
        check_labels(scores.len(), columns, labels, columns.max(2), clock)?;
        check_rows(labels.len() as u64)?;
        all_finite(scores, clock)?;
        let mut out = with_room(columns)?;
        for j in 0..columns {
            let class = if columns == 1 { 1 } else { j };
            let x = mapped(labels.len(), 4, clock, |i| Ok(scores[i * columns + j]))?;
            out.push(match method {
                Method::Sigmoid => {
                    let positive = mapped(labels.len(), 1, clock, |i| Ok(labels[i] == class))?;
                    One::Sigmoid(Sigmoid::fit_with(&x, &positive, weights, clock)?)
                }
                Method::Isotonic => {
                    let params = IsotonicParams { outside: Outside::Clip, ..Default::default() };
                    One::Isotonic(Isotonic::fit_with(&x, |i| (labels[i] == class) as u8 as f64, weights, &params, clock, |_| Ok(true))?)
                }
            });
        }
        Ok(OneVsRest { columns: out })
    }

    /// The sigmoid of a column, if the method is that.
    pub fn sigmoid(&self, column: usize) -> Option<&Sigmoid> {
        match self.columns.get(column)? {
            One::Sigmoid(s) => Some(s),
            One::Isotonic(_) => None,
        }
    }

    pub fn isotonic(&self, column: usize) -> Option<&Isotonic> {
        match self.columns.get(column)? {
            One::Isotonic(s) => Some(s),
            One::Sigmoid(_) => None,
        }
    }

    /// The probabilities of the classes, row by row: two for a single column. A row of zeros becomes uniform. They are not to be trusted if a
    /// column's sigmoid has no bound, see [`OneVsRest::fit`].
    pub fn predict(&self, scores: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut clock = Clock::new(cancel);
        let k = self.columns.len();
        if !scores.len().is_multiple_of(k) {
            return Err(Error::BadShape);
        }
        all_finite(scores, &mut clock)?;
        let mut out = with_room(scores.len().checked_mul(if k == 1 { 2 } else { 1 }).ok_or(Error::TooLarge)?)?;
        for row in scores.chunks(k) {
            let start = out.len();
            for (score, column) in row.iter().zip(&self.columns) {
                clock.tick(32)?;
                let [no, yes] = match column {
                    One::Sigmoid(s) => s.probabilities(*score),
                    One::Isotonic(s) => {
                        let p = s.clipped(*score);
                        [1.0 - p, p]
                    }
                };
                if k == 1 {
                    out.push(no);
                }
                out.push(yes);
            }
            if k == 1 {
                continue;
            }
            let mut total = 0.0;
            for piece in out[start..].chunks(PIECE) {
                clock.tick(piece.len())?;
                total = piece.iter().fold(total, |a, p| a + p);
            }
            for piece in out[start..].chunks_mut(PIECE) {
                clock.tick(piece.len())?;
                piece.iter_mut().for_each(|p| *p = if total > 0.0 { *p / total } else { 1.0 / k as f64 });
            }
        }
        Ok(out)
    }
}
