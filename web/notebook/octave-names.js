import { lex, octaveName } from "../../src/matlab.ts";
import { setOctaveNames } from "./fallback-kernel.js";

setOctaveNames({ lex, octaveName });
