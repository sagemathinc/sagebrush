// Runs tests of sagebrush-hmf in wasm, where usize has 32 bits:
//
//     cargo test -p sagebrush-hmf --release --lib --target wasm32-wasip1 --no-run
//     node engine/hmf/tests/wasm-run.mjs <the .wasm> rqf::tests::small_primes_beyond_65537
import { readFile } from 'node:fs/promises';
import { WASI } from 'node:wasi';

const [path, ...tests] = process.argv.slice(2);
const wasi = new WASI({ version: 'preview1', args: ['t', ...tests, '--exact', '--test-threads=1'], env: {}, preopens: {} });
const wasm = await WebAssembly.compile(await readFile(path));
wasi.start(await WebAssembly.instantiate(wasm, wasi.getImportObject()));
