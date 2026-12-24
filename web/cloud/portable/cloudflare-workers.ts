// "cloudflare:workers" for the compiled server binary: the build resolves the specifier to this module
// (web/cloud/portable/build/compile.ts), where the source tree registers the same exports as a Bun module at run time
// (workers-shim.ts's registerWorkersShim).
export { DurableObject, WorkerEntrypoint, portableEnv as env } from "./workers-shim";
