// Written by check/fixed.py (exact rationals and 60-digit arithmetic, nothing from src/). Don't edit.
/// The mixed program's only optimum: x, y, z = c - A'y and the objective.
pub const BEST_X: [f64; 7] = [3.5, 0.0, 5.25, -5.0, -12.75, 1.5, 0.5];
pub const BEST_Y: [f64; 6] = [-7.5, 0.0625, 0.0, 3.5, 0.0, 0.0];
pub const BEST_Z: [f64; 7] = [0.0, 17.5, 0.0, 1.0, 0.0, 33.5, 13.5];
pub const BEST: [f64; 1] = [-42.5];
/// Points chosen by hand: x, y, then [primal, dual, primal_residual, dual_residual, gap, norm_b, norm_c, worst], z.
pub const POINT0_X: [f64; 7] = [1.0, 4.0, -2.0, -6.0, 7.0, 1.5, 0.25];
pub const POINT0_Y: [f64; 6] = [2.0, -1.0, 3.0, 0.5, 1.0, -2.0];
pub const POINT0_M: [f64; 8] = [61.0, 14.65625, 7.132671308843553, 24.34549496313435, 46.34375, 26.77685567799177, 11.832159566199232, 1.8972250802789279];
pub const POINT0_Z: [f64; 7] = [-2.25, 40.0, 21.5, -0.375, 10.5, -2.5, 2.8125];
pub const POINT1_X: [f64; 7] = [2.0, 1.0, 0.5, 40.0, 3.0, 1.5, 3.0];
pub const POINT1_Y: [f64; 6] = [-1.0, 0.125, -2.0, -0.5, 0.0, 1.0];
pub const POINT1_M: [f64; 8] = [90.5, -1.9375, 4.857741887955761, 6.519202405202649, 92.4375, 26.77685567799177, 11.832159566199232, 1.0102459016393444];
pub const POINT1_Z: [f64; 7] = [6.0, 2.0, -5.5, 1.25, 3.5, 11.5, 7.125];
pub const POINT2_X: [f64; 7] = [2.0, 1.0, 0.5, 4.0, 3.0, 1.5, 3.0];
pub const POINT2_Y: [f64; 6] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
pub const POINT2_M: [f64; 8] = [54.5, 8.5, 3.1622776601683795, 4.47213595499958, 46.0, 26.77685567799177, 11.832159566199232, 0.8288288288288288];
pub const POINT2_Z: [f64; 7] = [3.0, 5.0, -2.0, 1.0, 4.0, 7.0, 6.0];
/// The best iterate after k iterations (eps = 1e-8): x and y.
pub const STEP0_X: [f64; 7] = [0.12624252265153266, 0.8935789758961437, -0.1114683626024854, -0.6478923960247515, -0.3438081666832521, 1.5, 2.0865995064507232];
pub const STEP0_Y: [f64; 6] = [3.4358302559531477, 0.021606652864868604, -0.7060986878080677, 1.5673482245676689, 0.0, 0.0];
pub const STEP1_X: [f64; 7] = [0.12624252265153266, 0.8935789758961437, -0.1114683626024854, -0.6478923960247515, -0.3438081666832521, 1.5, 2.0865995064507232];
pub const STEP1_Y: [f64; 6] = [3.4358302559531477, 0.021606652864868604, -0.7060986878080677, 1.5673482245676689, 0.0, 0.0];
pub const STEP2_X: [f64; 7] = [3.2612156057789847, 0.0034710906663284577, 5.640563459815326, -2.2646737242861885, -10.534762382464798, 1.5, 0.7318422128883583];
pub const STEP2_Y: [f64; 6] = [-8.577125883091732, 0.06980764349831654, -1.9117995809922195, 3.675383427301477, 0.0, 0.0];
pub const STEP3_X: [f64; 7] = [3.4979250054274478, 0.0001374516098215277, 5.252976855175382, -4.920552192913322, -12.735256556231676, 1.5, 0.5018000913529094];
pub const STEP3_Y: [f64; 6] = [-7.5352894247510465, 0.06269296014623112, -0.00955899790496101, 3.50463104500506, 0.0, 0.0];
pub const STEP4_X: [f64; 7] = [3.499989597986563, 6.907157333780364e-07, 5.250014923724488, -4.999602760964566, -12.749926115930073, 1.5, 0.5000090205819699];
pub const STEP4_Y: [f64; 6] = [-7.500176388559631, 0.06250096480026829, -4.8045477714670656e-05, 3.500023155228728, 0.0, 0.0];
/// The answer for eps = 1e-2, and (eps, iterations until it is met).
pub const LOOSE_X: [f64; 7] = [3.4979250054274478, 0.0001374516098215277, 5.252976855175382, -4.920552192913322, -12.735256556231676, 1.5, 0.5018000913529094];
pub const LOOSE_Y: [f64; 6] = [-7.5352894247510465, 0.06269296014623112, -0.00955899790496101, 3.50463104500506, 0.0, 0.0];
pub const ITERATIONS: [(f64, usize); 4] = [(1e-2, 3), (1e-5, 5), (1e-8, 6), (1e-11, 7)];
/// The program OUTSIDE of check/fixed.py: x and y after two iterations.
pub const OUTSIDE_X: [f64; 4] = [1.4518290429761531, 0.000368051790818202, 0.019194772451375075, 0.8542976762188583];
pub const OUTSIDE_Y: [f64; 2] = [0.33377656628369917, 0.3354013852673533];
/// The answer's x for eps = 1e-5: the floor of the centring target decides how far x_2 is from its bound 0.
pub const FLOOR_X: [f64; 7] = [3.499999940937874, 5.862760134167576e-09, 5.250000082372164, -4.999998013804823, -12.74999959228378, 1.5, 0.5000000473365703];
/// The program SPREAD of check/fixed.py: the factors of x (columns that aren't fixed) and of y, and the unit of the objective.
pub const SPREAD_X: [f64; 4] = [8.0, 8192.0, 4194304.0, 8388608.0];
pub const SPREAD_Y: [f64; 4] = [0.5, 256.0, 256.0, 32768.0];
pub const SPREAD_UNIT: [f64; 1] = [67108864.0];
/// The same if an entry below 2^-6 times the largest of its row or column counts as that much.
pub const NARROW_X: [f64; 4] = [16.0, 16384.0, 1048576.0, 1048576.0];
pub const NARROW_Y: [f64; 4] = [0.5, 16.0, 16.0, 4096.0];
pub const NARROW_UNIT: [f64; 1] = [8388608.0];
/// Certificates' tests on the mixed program, neither passes: the vector, then [value, residual] of it scaled to [1, 2).
pub const FARKAS: [f64; 6] = [-6.0, 1.0, -2.0, 3.0, 0.0, 0.5];
pub const FARKAS_M: [f64; 2] = [-43.796875, 5.875];
pub const RAY: [f64; 7] = [3.0, 0.0, -2.0, 5.0, -4.0, 0.0, 1.0];
pub const RAY_M: [f64; 2] = [-2.0, 23.109375];
/// A row a, a point x, the row's activity as summed and the bound of its error.
pub const SUM_A: [f64; 4] = [0.1, 0.7, -0.3, 1.1];
pub const SUM_X: [f64; 4] = [0.3, 1.7, 0.9, -2.3];
pub const SUM: [f64; 2] = [-1.58, 3.5083047578155002e-16];
/// The ring with y = 1: the bound taken off its Farkas value, that value, and the gap at x = 0.
pub const RING: [f64; 3] = [4.930380657631324e-31, -4.922676937853775e-31, 4.938084377408873e-31];
/// The errors of the best polynomials on 50 points of [0, 1]: exp, degree 5; sin 5t, degree 7 and 9.
pub const FIT_EXP5: [f64; 1] = [1.123838143153699e-06];
pub const FIT_SIN7: [f64; 1] = [0.00015246623974713407];
pub const FIT_SIN9: [f64; 1] = [2.6689869601728984e-06];
