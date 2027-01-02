// wasm/sagebrush-algos.wasm: the wasm modules of the packs' kernels (engine/algos-<area>, one an area) in one file, so
// that a further area is one more part of it and no change to the pins, the CI jobs or the build scripts, which all name the file
// (scripts/wasm-modules.mjs).  It is a wasm file itself, with nothing in it but a custom section for each area, the area's
// module.  Nobody downloads it: web/build.ts writes each part to a file of its own (algosParts below) and
// scripts/build-cli.mjs the file beside the command line's bundle; src/runtime/algos-modules.ts reads it in a checkout.
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";

const MAGIC = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
const AREA = /^[a-z][a-z0-9]{0,31}$/;

const leb = (n) => {
  const out = [];
  do out.push(n > 127 ? (n & 127) | 128 : n);
  while ((n = Math.floor(n / 128)));
  return Buffer.from(out);
};

/** The file for `parts`, {area: module}. */
export function packAlgos(parts) {
  const out = [MAGIC];
  for (const area of Object.keys(parts).sort()) {
    if (!AREA.test(area)) throw new Error(`engine/algos-${area}: an area's name is a word in lowercase letters and digits`);
    const name = Buffer.from(area), body = [leb(name.length), name, parts[area]];
    out.push(Buffer.from([0]), leb(body.reduce((n, b) => n + b.length, 0)), ...body);
  }
  return Buffer.concat(out);
}

/** {area: module} of the file's bytes, or an error if they are anything else. */
export function algosParts(bytes) {
  const bad = () => new Error("wasm/sagebrush-algos.wasm: not the modules of engine/algos-<area> (node scripts/build-algos.mjs)");
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), parts = {};
  if (!b.subarray(0, 8).equals(MAGIC)) throw bad();
  let i = 8;
  const number = () => {
    let r = 0, scale = 1, x;
    do {
      if (i >= b.length || scale > 2 ** 28) throw bad();
      x = b[i++];
      r += (x & 127) * scale;
      scale *= 128;
    } while (x & 128);
    return r;
  };
  while (i < b.length) {
    if (b[i++] !== 0) throw bad();
    const size = number(), end = i + size, area = b.subarray((i += 1), i + b[i - 1]).toString("latin1");
    i += area.length;
    if (end > b.length || i > end || !AREA.test(area) || Object.hasOwn(parts, area) || !b.subarray(i, i + 8).equals(MAGIC)) throw bad();
    parts[area] = b.subarray(i, end);
    i = end;
  }
  return parts;
}

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** The file beside the command line's bundle: the modules in Brotli's format, one after the other: a fifth smaller than
 * gzip's, for about 0.6 s of the build for each megabyte of modules (four at a time, in zlib's threads). */
export const SIDE_FILE = "sagebrush-algos.bin";
/** The areas stored together, a line for each Brotli stream: a module has its own copy of what Rust and the crates it
 * uses put in it, and a stream has that once, which makes the file a fifth smaller.  A stream is unpacked whole at the
 * first call of one of its modules (4 ms for each megabyte), so it holds one subject.  An area that isn't listed is only
 * stored less well, and one that isn't there is left out. */
export const TOGETHER = [
  // (with the big integers, engine/bigint and dashu, in them: about 120 KB each)
  "airy certify combinatorial cylinder elliptic hypergeo kummer legendre mathieu parabolic polynomials quadrature special spheroidal",
  "bessel expint wigner zeta",
  "bounded cones convex descent evolution interior knapsack linprog mip nonlinear optimize quadprog solvers tours",
  "approx chebyshev cubature denoise interpolate minimax orthogonal polyfit rational roots scattered transforms",
  "boundary delays dynamics implicit ode pde waves",
  "choosek cluster density frames linkage medoids metrics mixtures modes numerals partition records text windows words",
  "eigen eigs krylov leastsq linear mateq matfun sparse spectra",
  "bayes distributions hazards hypothesis multiple multivariate normals power quality resample risks sampler smooth survival tables",
  "audio signal spectrum wavelets",
  "control loops plant",
  "classify ensemble factors kernels manifold neural penalised regress sequence statespace",
  "arima choice errors forecast glm linmod logits mixed repeated season volatility",
  "contour curves hulls mesh polygons shapes triangles",
].map((line) => line.split(" "));
/** Modules in Brotli's format, with a window over all of them: with the usual 4 MB one doesn't see the first any more. */
const brotli = (b) => promisify(brotliCompress)(b, { params: {
  [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length,
  [constants.BROTLI_PARAM_LGWIN]: Math.min(constants.BROTLI_MAX_WINDOW_BITS, Math.max(constants.BROTLI_DEFAULT_WINDOW, Math.ceil(Math.log2(b.length + 16)))),
} });
/** Its bytes, and where each area's module is in it, which the bundle has: [offset, length, SHA-256 of the module] of a
 * module by itself, and [offset, length, SHA-256 of the module, its offset and its length in the unpacked stream] of others. */
export async function algosSide(bytes, together = TOGETHER) {
  const areas = {}, modules = Object.entries(algosParts(bytes));
  const listed = new Set(together.flat());
  const streams = [...modules.filter(([area]) => !listed.has(area)).map((m) => [m]),
    ...together.map((line) => modules.filter(([area]) => line.includes(area))).filter((stream) => stream.length > 0)];
  const packed = await Promise.all(streams.map((s) => brotli(Buffer.concat(s.map(([, module]) => module)))));
  let at = 0;
  for (const [k, stream] of streams.entries()) {
    let from = 0;
    for (const [area, module] of stream) {
      areas[area] = [at, packed[k].length, sha256(module), ...(stream.length > 1 ? [from, module.length] : [])];
      from += module.length;
    }
    at += packed[k].length;
  }
  return { file: SIDE_FILE, areas, blob: Buffer.concat(packed) };
}
