// The numeric code few programs use, together, loaded at the first call of one of them (special-load.ts): SciPy's hyp2f1,
// hyp1f1 and hyperu, the generalized Schur form, the general eigenproblem where WebAssembly doesn't do it, and the
// ODE solvers' cores.
export { hyp2f1Array } from "./hyp2f1";
export { hyp1f1, hyperu, status as confluent } from "./hyp1f1";
export { generalizedSchur, reorderSchur } from "./scipy_qz";
export { geev } from "./geev";
export { bindOdeint, odeintDrive } from "./odeint";
export { bindRkOde, rkOde, odeItems, odeSameItems } from "./rkode";
