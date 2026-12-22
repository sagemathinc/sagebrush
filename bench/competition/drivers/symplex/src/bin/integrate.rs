// integrate: Ex::try_integrate (rule families, Risch, Rothstein-Trager with
// Lazard-Rioboo-Trager for rational functions; src/api/expr_funcs.rs:L1955).
// The integrand is built once (its arena is the Context's), outside the timing.
use serde_json::Value;
use symplex::prelude::*;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let poly = |ctx: &Context, x: &Ex, v: &Value| -> Ex {
        let mut acc = ctx.int(0);
        for (i, c) in v.as_array().unwrap().iter().enumerate() {
            let c: i64 = c.as_str().unwrap().parse().unwrap();
            if c != 0 {
                acc = &acc + &(&ctx.int(c) * &x.powi(i as i64));
            }
        }
        acc
    };
    let setup = || {
        let ctx = Context::new();
        let x = ctx.symbol(inp["var"].as_str().unwrap());
        let f = &poly(&ctx, &x, &inp["num"]) / &poly(&ctx, &x, &inp["den"]);
        (ctx, x, f)
    };
    let (times, r) = bench(setup, |(_ctx, x, f)| f.try_integrate(&x).map(|e| e.to_string()).map_err(|e| e.to_string()));
    finish(&a, times, r, Value::from);
}
