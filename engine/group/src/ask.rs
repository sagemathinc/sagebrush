//! The larger questions about a permutation group, with their answers as JSON: one text for the native engine
//! (engine/web) and for the pack that pages load (engine/algos-groups).
use crate::characters::{stabilizing, Classes};
use crate::{named, series, sylow, Group, Perm};
use sagebrush_bigint::BigInt;
use std::fmt::Write;

/// What [`ask`] answers.
pub const QUESTIONS: [&str; 13] = [
    "sylow",
    "composition_series",
    "chief_series",
    "minimal_normal",
    "lower_central_series",
    "upper_central_series",
    "solvable_radical",
    "centralizer",
    "normalizer",
    "classes",
    "characters",
    "class_index",
    "class_members",
];

/// What a question has beside the group: generators of a subgroup, an element, a prime, and whether the group is a
/// symmetric or alternating one by its name, whose classes then come in that name's order.
#[derive(Default)]
pub struct With {
    pub sub: Vec<Perm>,
    pub g: Option<Perm>,
    pub p: Option<u64>,
    pub natural: bool,
}

/// `[a,b,...]`, each item written by `each`.
fn list<T>(out: &mut String, items: impl IntoIterator<Item = T>, mut each: impl FnMut(&mut String, T)) {
    out.push('[');
    for (i, x) in items.into_iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        each(out, x);
    }
    out.push(']');
}

// (writing to a String can't fail)
fn number(out: &mut String, x: impl std::fmt::Display) {
    let _ = write!(out, "{x}");
}

fn numbers<T: std::fmt::Display>(out: &mut String, xs: &[T]) {
    list(out, xs, |o, x| number(o, x));
}

fn perms(out: &mut String, gs: &[Perm]) {
    list(out, gs, |o, g| {
        sagebrush_interrupt::check();
        numbers(o, &g.0)
    });
}

/// A count: a number below 2^32, otherwise its digits in quotes (a reader of JSON may have only doubles).
fn count(out: &mut String, x: &BigInt) {
    if *x < BigInt::from(1u64 << 32) {
        number(out, x)
    } else {
        let _ = write!(out, "\"{x}\"");
    }
}

/// The answer to one of [`QUESTIONS`].
pub fn ask(g: &Group, what: &str, with: With) -> Result<String, String> {
    let mut out = String::new();
    let element = || with.g.as_ref().ok_or_else(|| "missing g".to_string());
    match what {
        "centralizer" | "normalizer" => {
            let h = Group::new(g.n, with.sub)?;
            perms(&mut out, &stabilizing(g, &h, what == "normalizer")?);
        }
        "classes" | "characters" | "class_index" | "class_members" => {
            let c = Classes::new(g, with.natural)?;
            match what {
                "classes" => list(&mut out, c.summary(), |o, (images, size)| {
                    sagebrush_interrupt::check();
                    o.push('[');
                    numbers(o, images);
                    o.push(',');
                    count(o, size);
                    o.push(']');
                }),
                "characters" => {
                    // (each row: the eigenvalues' multiplicities for the first element of every entry of "cyclic")
                    let t = c.characters()?;
                    out.push_str("{\"cyclic\":");
                    list(&mut out, &t.cyclic, |o, (class, powers)| {
                        let _ = write!(o, "[{class},");
                        numbers(o, powers);
                        o.push(']');
                    });
                    out.push_str(",\"rows\":");
                    list(&mut out, &t.rows, |o, row| {
                        sagebrush_interrupt::check();
                        list(o, row, |o, spectrum| list(o, spectrum, |o, &m| count(o, &BigInt::from(m))))
                    });
                    out.push('}');
                }
                "class_index" => number(&mut out, c.locate(element()?)?),
                _ => perms(&mut out, &c.orbit(element()?)?),
            }
        }
        _ => {
            let found = match what {
                "sylow" => vec![sylow::sylow(g, with.p.filter(|&p| named::is_prime(p)).ok_or("p must be a prime")?)?],
                "composition_series" => series::composition(g)?,
                "chief_series" => series::chief(g)?,
                "minimal_normal" => series::minimal_normal(g)?,
                "lower_central_series" => series::lower_central(g)?,
                "upper_central_series" => series::upper_central(g)?,
                "solvable_radical" => vec![series::solvable_radical(g)?],
                _ => return Err(format!("unknown permutation group property {what}")),
            };
            // (subgroups, each with its order: a series from the largest group down)
            list(&mut out, &found, |o, h| {
                o.push_str("{\"gens\":");
                perms(o, &h.gens);
                let _ = write!(o, ",\"order\":\"{}\"}}", h.order());
            });
        }
    }
    Ok(out)
}
