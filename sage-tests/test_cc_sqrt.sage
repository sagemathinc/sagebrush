# CC's sqrt, the principal root: each value is computed to 400 bits, rounded
# once and printed in hex, the operands written in hex; one line counts CC's
# own values that differ from these.  Not the power z^(1/2).
H = ComplexField(400)
off = [0, 0]
def same(a, b):
    return a == b or (a != a and b != b)
def once(v, w, C=CC):
    # w, the value to 400 bits, rounded once to C; and v, C's own value, counted when it differs
    if w in RealField(400):
        w = C(w)
    else:
        w = C(w.real(), w.imag())
    off[1] += 1
    if not (same(C(v).real(), w.real()) and same(C(v).imag(), w.imag())):
        off[0] += 1
    return w
def h(v):
    return float(v.real()).hex() + "," + float(v.imag()).hex()

rows = [
    (float.fromhex('-0x1.cf4b4d1d066f8p-19'), float.fromhex('-0x1.7c7573ab7009ap-15')),
    (float.fromhex('0x1.546dbe3f2c19cp-39'), float.fromhex('-0x1.e4ceb9701780cp+28')),
    (float.fromhex('-0x1.56698100d8188p-5'), float.fromhex('-0x1.ba8dbfcce6ba6p-23')),
    (float.fromhex('0x1.70ce885f51b48p-20'), float.fromhex('-0x1.c82a0db6d0066p+18')),
    (float.fromhex('0x1.3be1a8642cc72p-37'), float.fromhex('0x1.7bcf28a073678p+9')),
    (float.fromhex('0x1.ff9cd3603a1fep-6'), float.fromhex('0x1.589e48b6d67d8p-52')),
    (float.fromhex('-0x1.9f104b0b5137ap+18'), float.fromhex('0x1.449bd28d856d8p+54')),
    (float.fromhex('-0x1.1256414c966e2p+3'), float.fromhex('0x1.a641c4cfa3986p+20')),
    (float.fromhex('-0x1.f4f0987b6ef6ap-13'), float.fromhex('0x1.d33da91d35176p+54')),
    (float.fromhex('0x1.f1c3e24e67266p-51'), float.fromhex('-0x1.ce8b17bc8dc4cp-38')),
    (float.fromhex('-0x1.bcfbea0cba7f0p-30'), float.fromhex('0x1.d75966f88b70ep+12')),
    (float.fromhex('0x1.7c642e827d42cp-28'), float.fromhex('-0x1.1b4578256094bp-9')),
    (float.fromhex('0x1.e595497d709b1p-41'), float.fromhex('-0x1.d9cb59d327514p+22')),
    (float.fromhex('0x1.1b906ea4190f7p-39'), float.fromhex('-0x1.6cbf6b68f3ea4p-5')),
    (float.fromhex('0x1.a4aa56ddc68e6p+27'), float.fromhex('-0x1.c10f9aa1dc397p+43')),
    (float.fromhex('0x1.c265d73dc735ap+2'), float.fromhex('-0x1.ae527a3482f98p+13')),
    (float.fromhex('-0x1.7ce1dd6b03530p-4'), float.fromhex('0x1.c770833a0cfa4p+51')),
    (float.fromhex('0x1.f0200e5cfd304p+0'), float.fromhex('-0x1.8fecdcda9f2b6p-25')),
    (float.fromhex('-0x1.a1d33f8b142eep-21'), float.fromhex('-0x1.409ff8fe31f32p+14')),
    (float.fromhex('-0x1.266274904263cp+55'), float.fromhex('0x1.b11736289df66p+34')),
    (float.fromhex('-0x1.90ed56557abb6p+14'), float.fromhex('0x1.81c2088f4bc56p-25')),
    (float.fromhex('0x1.d20a98f63bba1p-2'), float.fromhex('-0x1.773181ceaa4a2p+59')),
    (float.fromhex('-0x1.30ad563aa45b0p-49'), float.fromhex('-0x1.89816d1e22a64p-25')),
    (float.fromhex('0x1.2b8e91e0fd646p-15'), float.fromhex('0x1.36e408b3b6c10p+1')),
    (float.fromhex('0x1.00d4a59a6a6a2p+4'), float.fromhex('0x1.d1ba66c8ccdf9p+14')),
    (float.fromhex('-0x1.50023e7d407f0p-40'), float.fromhex('-0x1.56c76f6965d5ep-33')),
    (float.fromhex('0x1.f2c991d3b3c45p+14'), float.fromhex('0x1.3625411e126e0p+16')),
    (float.fromhex('0x1.1365c5652fa2fp+59'), float.fromhex('0x1.567116e507a71p+57')),
    (float.fromhex('-0x1.496cf620e0542p-51'), float.fromhex('-0x1.37e70e94596a2p-52')),
    (float.fromhex('0x1.06c142597493cp-35'), float.fromhex('-0x1.a706a7ef29eb2p-2')),
    (float.fromhex('-0x1.05548ffa25691p+46'), float.fromhex('-0x1.9070d4a54211bp-31')),
    (float.fromhex('-0x1.b1c0e8ff08ea6p+16'), float.fromhex('-0x1.4ce9ab6034622p-43')),
    (float.fromhex('0x1.9da530a1935fep+33'), float.fromhex('-0x1.001fabfa03156p-59')),
    (float.fromhex('-0x1.9a64543037c26p+21'), float.fromhex('-0x1.173d49003008ep-30')),
    (float.fromhex('-0x1.e4d9f52b01de1p+23'), float.fromhex('0x1.9be1152ed0a21p+34')),
    (float.fromhex('0x1.8f666b3a7f01dp-32'), float.fromhex('-0x1.d07471fac9486p-6')),
    (float.fromhex('-0x1.3d57268823698p+52'), float.fromhex('-0x1.248ef2f3eb802p+21')),
    (float.fromhex('-0x1.4001f8d32a353p-15'), float.fromhex('0x1.10fa363c6d0f7p-11')),
    (float.fromhex('-0x1.7c4ef208558c4p+19'), float.fromhex('-0x1.a2b1b4eb3b46cp+49')),
    (float.fromhex('0x1.d03d03d8f1c62p-57'), float.fromhex('0x1.325d0f48fb31fp-14')),
    (float.fromhex('-0x1.880cccfd7e6aep+38'), float.fromhex('-0x1.37cb9f63c1b78p-17')),
    (float.fromhex('-0x1.8be22ed73b190p-25'), float.fromhex('-0x1.6245139ffb1efp-80')),
    (float.fromhex('-0x1.c19ccb49ee226p-17'), float.fromhex('-0x1.5d49e70e34bc4p-32')),
    (float.fromhex('-0x1.40e70e8cbbe16p+17'), float.fromhex('-0x1.124cd5a3f6ceap-26')),
    (float.fromhex('-0x1.615791afe9a36p-3'), float.fromhex('0x1.ec43d3dff48acp-16')),
    (float.fromhex('-0x1.e81b41dfe9012p-7'), float.fromhex('-0x1.c5edfe1da840ep-75')),
    (float.fromhex('-0x1.8ae353ffe942cp-18'), float.fromhex('-0x1.8df63563c3fccp-89')),
    (float.fromhex('-0x1.c75affe071270p+53'), float.fromhex('-0x1.36090c429def0p+28')),
    (float.fromhex('-0x1.344db37c25474p-34'), float.fromhex('0x1.19742819f6708p-90')),
    (float.fromhex('-0x1.6f232dc7fe140p-8'), float.fromhex('-0x1.da1182d8dd422p-51')),
    ]
for a, b in rows:
    v = sqrt(CC(a, b))
    print(h(once(v, sqrt(H(a, b)))), "|", CC(a, b).sqrt() == v)
print("values that differ from the exact one rounded once: %s of %s" % tuple(off))

# on the axes, tiny and huge parts, infinities and NaN: CC's own values
rows = [
    (float.fromhex('-0x1.0000000000000p+0'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x1.0000000000000p+2'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x1.0000000000000p+2'), float.fromhex('-0x0.0p+0')),
    (float.fromhex('-0x1.56e1fc2f8f359p-997'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x0.012688b70e62bp-1022'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x0.00000000007e8p-1022'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x0.0000000004000p-1022'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x1.0000000000000p+2'), float.fromhex('0x1.56e1fc2f8f359p-997')),
    (float.fromhex('-0x1.0000000000000p+2'), float.fromhex('-0x1.56e1fc2f8f359p-997')),
    (float.fromhex('0x1.0000000000000p+1023'), float.fromhex('0x1.0000000000000p+1023')),
    (float.fromhex('0x0.0p+0'), float.fromhex('0x0.0p+0')),
    (float.fromhex('-0x0.0p+0'), float.fromhex('0x0.0p+0')),
    (float.fromhex('0x0.0p+0'), float.fromhex('-0x0.0p+0')),
    (float.fromhex('0x1.0000000000000p+2'), float.fromhex('0x0.0p+0')),
    (float.fromhex('0x0.0p+0'), float.fromhex('0x1.0000000000000p+1')),
    (float.fromhex('0x0.0p+0'), float.fromhex('-0x1.0000000000000p+1')),
    (float.fromhex('-0x1.8000000000000p+1'), float.fromhex('0x1.0000000000000p+2')),
    (float.fromhex('-0x1.8000000000000p+1'), float.fromhex('-0x1.0000000000000p+2')),
    (float.fromhex('-0x1.0000000000000p+2'), float.fromhex('0x1.8000000000000p+1')),
    (float.fromhex('-0x1.0000000000000p+2'), float.fromhex('-0x1.8000000000000p+1')),
    (float.fromhex('0x0.0000000000001p-1022'), float.fromhex('0x0.0p+0')),
    (float.fromhex('inf'), float.fromhex('-0x1.0000000000000p+1')),
    (float.fromhex('inf'), float.fromhex('0x1.0000000000000p+1')),
    (float.fromhex('-inf'), float.fromhex('0x1.0000000000000p+0')),
    (float.fromhex('0x1.0000000000000p+0'), float.fromhex('inf')),
    (float.fromhex('nan'), float.fromhex('0x1.0000000000000p+0')),
    (float.fromhex('0x1.0000000000000p+0'), float.fromhex('nan')),
    (float.fromhex('-inf'), float.fromhex('0x0.0p+0')),
    (float.fromhex('inf'), float.fromhex('0x0.0p+0')),
    ]
for a, b in rows:
    v = sqrt(CC(a, b))
    print(float(v.real()).hex(), float(v.imag()).hex(), "|", v)

# NaN on the real line: NaN with an imaginary part +0.0, either sign of 0
for b in (0.0, -0.0):
    v = sqrt(CC(float("nan"), b))
    print(float(v.real()).hex(), float(v.imag()).hex(), "|", v)

# the method, and both roots with all=True: [r, -r], or [0] for 0
for a, b in [(-4.0, 0.0), (0.0, 0.0), (-0.0, 0.0), (3.0, 4.0), (0.0, -2.0), (float("nan"), 0.0), (float("nan"), -0.0), (float("inf"), 0.0), (-3.0, -4.0), (2.0^1023, 2.0^1023)]:
    z = CC(a, b)
    print(h(z.sqrt()), "|", [h(t) for t in z.sqrt(all=True)], "|", z.sqrt(all=True))
