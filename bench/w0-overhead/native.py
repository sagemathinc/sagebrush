"""Build an isolated, timer-instrumented copy of the native binding."""
import shutil
import subprocess
import tempfile
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[2] / "engine"

# One benchmark process, one caller. Workers can run inside guarded().
PROBE = """
static W0_NS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn w0_time<T>(f: impl FnOnce() -> T) -> T {
    let t = std::time::Instant::now();
    let result = f();
    W0_NS.fetch_add(t.elapsed().as_nanos() as u64, std::sync::atomic::Ordering::Relaxed);
    result
}

#[pyfunction]
fn w0_read() -> u64 {
    W0_NS.swap(0, std::sync::atomic::Ordering::Relaxed)
}
"""


def build():
    dest = ENGINE / "target" / "w0"
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        work = Path(tmp)
        shutil.copytree(ENGINE / "py/src", work / "src")
        shutil.copy(ENGINE / "Cargo.lock", work)
        manifest = (ENGINE / "py/Cargo.toml").read_text().split("[lints]")[0]
        manifest = manifest.replace('path = "../', f'path = "{ENGINE}/')
        (work / "Cargo.toml").write_text(manifest + """
[workspace]
[profile.release]
lto = true
codegen-units = 1
""")
        lib = work / "src/lib.rs"
        code = lib.read_text()
        for expr in ("sagebrush_web::call(&request)", "sagebrush_mpoly::call_framed(&request)",
                     "sagebrush_web::bin_ops::call_bin(req)", "sagebrush_web::bin_ops::call_bin(&req)"):
            assert code.count(expr) == 1
            code = code.replace(expr, "w0_time(|| " + expr + ")")
        # The native modular-forms module bypasses the JSON dispatcher.
        # Restrict these substitutions to the relevant PyO3 functions.
        for start, end, exprs in (
            ("fn dims<'py>", "    Ok(d)", [
                "(1..=n).filter(|m| n % m == 0 && m % f == 0).map(|m| beta(n / m) * dim_cusp_forms(&eps.restrict(m), k) as i64).sum()",
                "dim_cusp_forms(&eps, k)", "dim_eisenstein(&eps, k)", "dim_modsym(&eps, k)"]),
            ("fn newforms<'py>", "    let orbits = tr", [
                "sagebrush_modsym::newspace::newspace_orbits(n, k, &eps, &f)",
                "sagebrush_modsym::traces::labelled_orbits(n, k, &eps, &r, bound)"]),
        ):
            i = code.index(start)
            j = code.index(end, i)
            fragment = code[i:j]
            for expr in exprs:
                assert fragment.count(expr) == 1
                fragment = fragment.replace(expr, "w0_time(|| " + expr + ")")
            code = code[:i] + fragment + code[j:]
        marker = "fn _native(m: &Bound<'_, PyModule>) -> PyResult<()> {"
        assert code.count(marker) == 1
        lib.write_text(code.replace(marker, marker + "\n    m.add_function(wrap_pyfunction!(w0_read, m)?)?;") + PROBE)
        subprocess.run(["cargo", "build", "--release", "-j4", "--features", "pyo3/abi3-py310",
                        "--target-dir", str(dest)], cwd=work, check=True)
    package = dest / "sagebrush"
    shutil.copytree(ENGINE / "py/python/sagebrush", package, dirs_exist_ok=True)
    shutil.copy(dest / "release/libsagebrush_native.so", package / "_native.abi3.so")


if __name__ == "__main__":
    build()
