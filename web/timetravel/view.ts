// The bundle sagebrush-tt.js: what TimeTravel shows, fetched as it's first shown: a text file's panel, and every browser's
// versions of a file (everywhere.ts), read in a worker, which is this same file.
import { serve } from "./worker";

export { panel } from "./panel";
export { everywhere, sliderAt } from "./everywhere";
export { everywhereOn } from "../workspace/tt-on";
export { BOARD, boardText } from "./board-form";
export { SPACE } from "./space-form";

if (typeof document === "undefined") serve();
