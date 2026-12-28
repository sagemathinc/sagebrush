// Loads special-chunk.ts when Python imports NumPy (numpy.ts asks for it as it makes _numpy), before any call can need
// it. The worker build substitutes web/special-load.ts.
import { late } from "../late";

export const special: () => typeof import("./special-chunk") = late(() => require("./special-chunk") as typeof import("./special-chunk"));
