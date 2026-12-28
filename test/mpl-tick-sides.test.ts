import test from "node:test";
import { same } from "./mpl-near";

test("ticks and labels on the far side, resets, clear and titles of two lines where Matplotlib 3.11.1 draws them", () => same("mpl_tick_sides_cases"));

test("transforms, clip_on, tight boxes of arrows, and values of 0 or less on log axes as Matplotlib 3.11.1 draws them", () => same("mpl_transforms_log_cases"));
