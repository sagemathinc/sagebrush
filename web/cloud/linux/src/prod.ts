// Production's Linux origin: the Agents page's frame and its own files, and nothing else (no standalone page, and none of
// the files only that page uses).
import { FRAME_ASSETS } from "./assets.ts";
import { linuxOrigin } from "./frame-origin.ts";

export default linuxOrigin(FRAME_ASSETS);
