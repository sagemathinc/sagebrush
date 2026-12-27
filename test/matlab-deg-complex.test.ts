import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// sind, cosd, tand, secd, cscd and cotd of complex angles (lib/_matlab_extremes.py, complex_deg).
const run = (code: string) => {
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").map((s) => s.trim()).filter((s) => s !== "");
};
const parts = "p = @(w) sprintf('%.4g%+.4gi ', [real(w(:)).'; imag(w(:)).']);";

test("degree functions of complex angles: the values, against 40-digit references", () => {
  assert.deepEqual(run([
    "z = [complex(25, 4) complex(-70, 12) complex(200, -33) complex(89.5, 0.25) complex(12.5, -150) complex(1000, 7)];",
    "R = [complex(0.4236485751828735731, 0.06332362906171016368) complex(-0.96037783354072503032, 0.072157373501047922118) complex(-0.40033469474466484476, 0.57164758490014315968) complex(0.99997144201117632464, 3.8076815005899212215e-5) complex(1.4913928224879405577, -6.6560184098665514996) complex(-0.99216664469459002631, 0.021267943545880486661);" +
    "complex(0.90851730134368642478, -0.029528293173641877298) complex(0.34954894505788558489, 0.19825075434128248843) complex(-1.0999105340352257029, -0.20806270539381390942) complex(0.0087266185689659551526, -0.0043631708327494307924) complex(6.7272382866969103468, 1.4756037559205624211) complex(0.17494574881864539729, 0.12061650157240780778);" +
    "complex(0.46355261893622399221, 0.084766186159767466608) complex(-1.9902045351275741376, 1.3351976324981963296) complex(0.2564803530261386695, -0.56823856276578348933) complex(91.670338335153116068, 45.83807807181569278) complex(0.0044548837497747607637, -0.99039037553272946685) complex(-3.7872331437377988106, 2.7326800405889814739);" +
    "complex(1.0995330053489502737, 0.035736614908731558335) complex(2.1645529105407437476, -1.2276513872907202759) complex(-0.87775631581976025854, 0.16603928055490139322) complex(91.67470166520547769, 45.835896372175985495) complex(0.14182569584584780917, -0.031109129862402507416) complex(3.8743936648849203732, -2.6712041460187410095);" +
    "complex(2.3088626042442705829, -0.34511047049434007925) complex(-1.0354117747775571134, -0.077795000624448393406) complex(-0.82196008037388738566, -1.1736966618138013342) complex(1.0000285573544376325, -3.8078989838367412788e-5) complex(0.032054466344260985484, 0.14305762699724545037) complex(-1.0074322900956062581, -0.021595175756634944427);" +
    "complex(2.0874510992313102298, -0.3817156051947508707) complex(-0.34650417601623067864, -0.23246432580255027329) complex(0.65988004819101173281, 1.4619805601392876574) complex(0.0087267016329676678123, -0.0043636277341851845211) complex(0.0045416615405318104829, 1.0096824364714959208) complex(-0.17364126182425205395, -0.12529094259602584853)];",
    "fs = {@sind, @cosd, @tand, @secd, @cscd, @cotd};",
    "for k = 1:6, w = fs{k}(z); disp(all(abs(w - R(k,:)) <= 2e-15*abs(R(k,:)))), end",
  ].join("\n")), Array(6).fill("1"));
});

test("degree functions of complex angles: exact zeros at the quarter turns, and a zero imaginary part is the real function", () => {
  assert.deepEqual(run([
    parts,
    "z = [90-4i 180+4i 270-4i 360+4i];",
    "disp(nnz([imag(sind(z(1))) real(sind(z(2))) imag(cosd(z(2))) real(cosd(z(1))) real(tand(z)) real(cotd(z)) imag(secd(z(2))) real(secd(z(1))) imag(cscd(z(1))) real(cscd(z(2)))]))",
    "disp(1./imag(cosd(180+4i)))",
    "disp(isreal(sind(90+4i)))",
    "disp(p(tand(complex([90 0 -90 45], [0 0 0 1e-170]))))",
    "disp(p(secd(complex([90 60], [0 5]))))",
    "disp(p(cotd(complex([0 0], [0 1e-170]))))",
  ].join("\n")), [
    "0", "Inf", "1", "Inf+0i 0+0i -Inf+0i 1+3.491e-172i",
    "Inf+0i 1.948+0.2937i", "Inf+0i 0-5.73e+171i",
  ]);
});

test("degree functions of complex angles: far from the real axis, Inf and NaN", () => {
  assert.deepEqual(run([
    parts,
    "z = complex([25 25 25 25], [30000 -45000 Inf -Inf]);",
    "disp(p(tand(z))), disp(p(cotd(z))), disp(p(sind(z))), disp(p(secd(z)))",
    // (cosh passes the largest double, its product with a small sine doesn't)
    "disp(p(sind(complex(1e-5, 40736))))",
    "disp(p(cosd(complex([NaN Inf 10], [1 1 NaN]))))",
  ].join("\n")), [
    "0+1i 0-1i 0+1i 0-1i", "0-1i 0+1i 0-1i 0+1i", "5.26e+226+1.128e+227i Inf-Infi Inf+Infi Inf-Infi",
    "7.282e-228+3.396e-228i 0+0i 0+0i 0+0i", "5.181e+301+Infi", "NaN+NaNi NaN+NaNi NaN+NaNi",
  ]);
});

test("degree functions of complex angles: at the ends of the double range", () => {
  assert.deepEqual(run([
    // (sin(x pi/180) cosh(y pi/180) to 40 digits: 5.01349881910986069e305 and, for the least double, 1.52707332203076732e296)
    "a = real(sind(complex([1e-310 -1e-310 5e-324], [81500 81500 82000]))); disp(all(abs(a./[5.01349881910986069e305 -5.01349881910986069e305 1.52707332203076732e296] - 1) < 1e-12))",
    "disp(abs(imag(cosd(complex(1e-310, 81500)))/-5.01349881910986069e305 - 1) < 1e-12)",
    // (the poles: tan and sec next to 90 are i/y, cot and csc next to 0 are -i/y)
    "z = [tand(complex(90, 1e-310)) tand(complex(-90, -1e-310)) tand(complex(270, 5e-324)) secd(complex(90, 5e-324)) cotd(complex(0, 1e-310)) cotd(complex(180, -5e-324)) cscd(complex(0, 5e-324))];",
    "disp(nnz(real(z))), disp(sprintf('%g ', imag(z)))",
    "disp(sprintf('%.6g ', imag(tand(complex(90, 1e-300)))))",
  ].join("\n")), ["1", "1", "0", "Inf -Inf Inf Inf -Inf Inf -Inf", "5.72958e+301"]);
});

test("degree functions of complex angles: classes, sizes and errors", () => {
  assert.deepEqual(run([
    "a = cosd(single([20+3i; 50])); disp(class(a)); disp(mat2str(size(a)))",
    "disp(mat2str(size(tand(complex(zeros(0, 3), 0))))); disp(mat2str(size(cscd(complex(ones(2, 3), 1)))))",
    "S = sind(sparse([0 20+3i])); disp(abs(full(S(2)) - sind(20+3i)) < 1e-15)",
    "try, secd({1i}), catch, disp('refused'), end",
    "try, tand(1i, 2), catch, disp('refused'), end",
  ].join("\n")), ["single", "[2 1]", "[0 3]", "[2 3]", "1", "refused", "refused"]);
});
