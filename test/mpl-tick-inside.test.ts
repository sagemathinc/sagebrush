import test from "node:test";
import { same } from "./mpl-near";

test("x tick labels that reach into the plot area: over bars, margins, titles, anchors and colorbars where Matplotlib 3.11.1 draws them", () => same("mpl_tick_inside_cases"));
