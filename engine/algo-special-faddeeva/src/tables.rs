//! Written by scripts/gen_tables.py; do not edit. Each pair is within 2^-106 (relative) of its constant.
use crate::dd::Dw;

/// The step h of the trapezoidal rule.
pub const H: f64 = 0.35546875;
/// log 2
pub const LN2: Dw = Dw::new(f64::from_bits(0x3fe62e42fefa39ef), f64::from_bits(0x3c7abc9e3b39803f));
/// pi/2
pub const PIO2: Dw = Dw::new(f64::from_bits(0x3ff921fb54442d18), f64::from_bits(0x3c91a62633145c07));
/// pi/2 as three doubles, the rest below 2^-160
pub const PIO2_3: [f64; 3] = [f64::from_bits(0x3ff921fb54442d18), f64::from_bits(0x3c91a62633145c07), f64::from_bits(0xb91f1976b7ed8fbc)];
/// 2 pi/h
pub const TWO_PI_H: Dw = Dw::new(f64::from_bits(0x4031acff8738633b), f64::from_bits(0x3cd155e83a6df794));
/// 4 pi/h
pub const FOUR_PI_H: Dw = Dw::new(f64::from_bits(0x4041acff8738633b), f64::from_bits(0x3ce155e83a6df794));
/// 1/sqrt(pi)
pub const RSQRTPI: Dw = Dw::new(f64::from_bits(0x3fe20dd750429b6d), f64::from_bits(0x3c61ae3a914fed80));
/// 2/sqrt(pi)
pub const TWO_RSQRTPI: Dw = Dw::new(f64::from_bits(0x3ff20dd750429b6d), f64::from_bits(0x3c71ae3a914fed80));
/// sqrt(pi)/2
pub const SQRTPI_2: Dw = Dw::new(f64::from_bits(0x3fec5bf891b4ef6b), f64::from_bits(0xbc8618f13eb7ca89));
/// 1/sqrt(2)
pub const RSQRT2: Dw = Dw::new(f64::from_bits(0x3fe6a09e667f3bcd), f64::from_bits(0xbc8bdd3413b26456));
/// 1/sqrt(2 pi)
pub const RSQRT2PI: Dw = Dw::new(f64::from_bits(0x3fd9884533d43651), f64::from_bits(0xbc7cbc0d30ebfd15));
/// 1/(2 sqrt(pi))
pub const RSQRTPI_2: Dw = Dw::new(f64::from_bits(0x3fd20dd750429b6d), f64::from_bits(0x3c51ae3a914fed80));
/// 1/pi
pub const RPI: Dw = Dw::new(f64::from_bits(0x3fd45f306dc9c883), f64::from_bits(0xbc76b01ec5417056));
/// h/pi: the weight of the node 0
pub const H_PI: Dw = Dw::new(f64::from_bits(0x3fbcf758dc1ae91a), f64::from_bits(0xbc4e84d780f21776));
/// (2h/pi) exp(-t^2), t = (k + 1/2) h
pub const MID: [Dw; 25] = [
    Dw::new(f64::from_bits(0x3fcc10c2dbaaa9ea), f64::from_bits(0x3c6f6017b615a970)),
    Dw::new(f64::from_bits(0x3fc5cc520ce2d590), f64::from_bits(0xbc6f76e47f8c9b2f)),
    Dw::new(f64::from_bits(0x3fba4c995ea60332), f64::from_bits(0xbc4b09730b4c7a43)),
    Dw::new(f64::from_bits(0x3fa8a4e4a6e0fb79), f64::from_bits(0xbc433aa5a45a9375)),
    Dw::new(f64::from_bits(0x3f91efaacb6ebcfb), f64::from_bits(0xbc3f19440698ecdf)),
    Dw::new(f64::from_bits(0x3f74472901b90f16), f64::from_bits(0x3c0ac1bf59e953e1)),
    Dw::new(f64::from_bits(0x3f51ce53265cd64f), f64::from_bits(0xbbfa43753aa1d5f0)),
    Dw::new(f64::from_bits(0x3f28499a135ca2f3), f64::from_bits(0x3bcf584270bbb812)),
    Dw::new(f64::from_bits(0x3ef9bafecfd76dd7), f64::from_bits(0xbb902fdd489f0500)),
    Dw::new(f64::from_bits(0x3ec52bfdd9de2049), f64::from_bits(0x3b59f3d0f907341c)),
    Dw::new(f64::from_bits(0x3e8b0fa9678241b5), f64::from_bits(0xbb273d1f336c6ad5)),
    Dw::new(f64::from_bits(0x3e4add5b47b8ea88), f64::from_bits(0x3addda8e36302d27)),
    Dw::new(f64::from_bits(0x3e04b6c6739b4688), f64::from_bits(0xba7f445d2eabb75a)),
    Dw::new(f64::from_bits(0x3db8cf494ff70edd), f64::from_bits(0xba4daf100f8776d6)),
    Dw::new(f64::from_bits(0x3d67145c45df629c), f64::from_bits(0xb9f6fdb39a45a1eb)),
    Dw::new(f64::from_bits(0x3d10acee2fbe7bb6), f64::from_bits(0x3996c66317df8f0e)),
    Dw::new(f64::from_bits(0x3cb2b73d92f9a4ad), f64::from_bits(0x39201bea4b6f77c3)),
    Dw::new(f64::from_bits(0x3c50509b8e45dd47), f64::from_bits(0x38f9787c1cbeee15)),
    Dw::new(f64::from_bits(0x3be617914522ff13), f64::from_bits(0x385264d74a229637)),
    Dw::new(f64::from_bits(0x3b773c0fee36ecd3), f64::from_bits(0xb80377f3953e144d)),
    Dw::new(f64::from_bits(0x3b02fab79e9367e8), f64::from_bits(0xb7a06b7fa50c35ef)),
    Dw::new(f64::from_bits(0x3a881529b28a58a1), f64::from_bits(0x3710d0e4b0f2c782)),
    Dw::new(f64::from_bits(0x3a07bbf38dbddbfc), f64::from_bits(0x3643a4a3efa8d5d9)),
    Dw::new(f64::from_bits(0x39822ad57cf7284d), f64::from_bits(0x3621f4ed7d5ee8d4)),
    Dw::new(f64::from_bits(0x38f599fce5784502), f64::from_bits(0x3594d65e95da4c84)),
];
/// (2h/pi) exp(-t^2), t = k h, k >= 1
pub const TRAP: [Dw; 24] = [
    Dw::new(f64::from_bits(0x3fc98723d02e5bff), f64::from_bits(0xbc2c5892fa91b8ad)),
    Dw::new(f64::from_bits(0x3fc1794516a536ff), f64::from_bits(0x3c620592d105f45a)),
    Dw::new(f64::from_bits(0x3fb29454dcd3da80), f64::from_bits(0xbc1b709ab3c0adf5)),
    Dw::new(f64::from_bits(0x3f9eafe6572587f2), f64::from_bits(0x3c2b9f2de04ddf9d)),
    Dw::new(f64::from_bits(0x3f83aee8d952c59c), f64::from_bits(0x3c2b071445bf81e8)),
    Dw::new(f64::from_bits(0x3f639c94cb530278), f64::from_bits(0xbc0e81953db1db59)),
    Dw::new(f64::from_bits(0x3f3e5a7ca853bb97), f64::from_bits(0x3bda168ff4a3fb9e)),
    Dw::new(f64::from_bits(0x3f123e74bbead587), f64::from_bits(0x3b9beaf40583fac7)),
    Dw::new(f64::from_bits(0x3ee1089be0e49f7c), f64::from_bits(0x3b8e25f08dfcead0)),
    Dw::new(f64::from_bits(0x3ea8b44a4d49fbe9), f64::from_bits(0x3b44153317270578)),
    Dw::new(f64::from_bits(0x3e6bd3fd40b6ea34), f64::from_bits(0x3b06d258bcdf0a28)),
    Dw::new(f64::from_bits(0x3e2858c6b060dc75), f64::from_bits(0x3ac2c79d4268ccc9)),
    Dw::new(f64::from_bits(0x3de08b52dd2cd232), f64::from_bits(0x3a8160173f2e07e5)),
    Dw::new(f64::from_bits(0x3d9176a0a6d95ec9), f64::from_bits(0xba16ac6e1198c8b7)),
    Dw::new(f64::from_bits(0x3d3ca2643f9adc48), f64::from_bits(0x39b22ef16f041a33)),
    Dw::new(f64::from_bits(0x3ce23bb27ab70e0d), f64::from_bits(0x3983e59b20b67b35)),
    Dw::new(f64::from_bits(0x3c8208f2aa665cd3), f64::from_bits(0x3927bab6c873eea6)),
    Dw::new(f64::from_bits(0x3c1bb5e24ac45501), f64::from_bits(0x389d12b93e2d843a)),
    Dw::new(f64::from_bits(0x3bb088d268ad0015), f64::from_bits(0x38504a8ae446077b)),
    Dw::new(f64::from_bits(0x3b3ea69f249d5a72), f64::from_bits(0x37d4156474149f1a)),
    Dw::new(f64::from_bits(0x3ac610bf9ec0235d), f64::from_bits(0xb753ac7ca31a16c4)),
    Dw::new(f64::from_bits(0x3a48acd22e17bc8f), f64::from_bits(0xb6cb7cee7dc8df03)),
    Dw::new(f64::from_bits(0x39c56e741f0ca9d3), f64::from_bits(0x363e85cf7a6b9c96)),
    Dw::new(f64::from_bits(0x393cea36db0b8ac2), f64::from_bits(0xb5dfa3070fd91808)),
];
/// 1/k!
pub const INVFACT: [Dw; 31] = [
    Dw::new(f64::from_bits(0x3ff0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3ff0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3fe0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3fc5555555555555), f64::from_bits(0x3c65555555555555)),
    Dw::new(f64::from_bits(0x3fa5555555555555), f64::from_bits(0x3c45555555555555)),
    Dw::new(f64::from_bits(0x3f81111111111111), f64::from_bits(0x3c01111111111111)),
    Dw::new(f64::from_bits(0x3f56c16c16c16c17), f64::from_bits(0xbbef49f49f49f49f)),
    Dw::new(f64::from_bits(0x3f2a01a01a01a01a), f64::from_bits(0x3b6a01a01a01a01a)),
    Dw::new(f64::from_bits(0x3efa01a01a01a01a), f64::from_bits(0x3b3a01a01a01a01a)),
    Dw::new(f64::from_bits(0x3ec71de3a556c734), f64::from_bits(0xbb6c154f8ddc6c00)),
    Dw::new(f64::from_bits(0x3e927e4fb7789f5c), f64::from_bits(0x3b3cbbc05b4fa99a)),
    Dw::new(f64::from_bits(0x3e5ae64567f544e4), f64::from_bits(0xbafc062e06d1f209)),
    Dw::new(f64::from_bits(0x3e21eed8eff8d898), f64::from_bits(0xbac2aec959e14c06)),
    Dw::new(f64::from_bits(0x3de6124613a86d09), f64::from_bits(0x3a8f28e0cc748ebe)),
    Dw::new(f64::from_bits(0x3da93974a8c07c9d), f64::from_bits(0x3a305d6f8a2efd1f)),
    Dw::new(f64::from_bits(0x3d6ae7f3e733b81f), f64::from_bits(0x39e1d8656b0ee8cb)),
    Dw::new(f64::from_bits(0x3d2ae7f3e733b81f), f64::from_bits(0x39a1d8656b0ee8cb)),
    Dw::new(f64::from_bits(0x3ce952c77030ad4a), f64::from_bits(0x398ac981465ddc6c)),
    Dw::new(f64::from_bits(0x3ca6827863b97d97), f64::from_bits(0x394eec01221a8b0b)),
    Dw::new(f64::from_bits(0x3c62f49b46814157), f64::from_bits(0x38f2650f61dbdcb4)),
    Dw::new(f64::from_bits(0x3c1e542ba4020225), f64::from_bits(0x387ea72b4afe3c2f)),
    Dw::new(f64::from_bits(0x3bd71b8ef6dcf572), f64::from_bits(0xb87d043ae40c4647)),
    Dw::new(f64::from_bits(0x3b90ce396db7f853), f64::from_bits(0xb83aebcdbd20331c)),
    Dw::new(f64::from_bits(0x3b4761b41316381a), f64::from_bits(0xb7d3423c7d91404f)),
    Dw::new(f64::from_bits(0x3aff2cf01972f578), f64::from_bits(0xb789ada5fcc1ab14)),
    Dw::new(f64::from_bits(0x3ab3f3ccdd165fa9), f64::from_bits(0xb7458ddadf344487)),
    Dw::new(f64::from_bits(0x3a688e85fc6a4e5a), f64::from_bits(0xb7071c37ebd16540)),
    Dw::new(f64::from_bits(0x3a1d1ab1c2dccea3), f64::from_bits(0x36a054d0c78aea14)),
    Dw::new(f64::from_bits(0x39d0a18a2635085d), f64::from_bits(0x366b9e2e28e1aa54)),
    Dw::new(f64::from_bits(0x398259f98b4358ad), f64::from_bits(0x362eaf8c39dd9bc5)),
    Dw::new(f64::from_bits(0x3933932c5047d60e), f64::from_bits(0x35d832b7b530a627)),
];
/// (1/2)_m
pub const POCH: [Dw; 18] = [
    Dw::new(f64::from_bits(0x3ff0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3fe0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3fe8000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3ffe000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x401a400000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x403d880000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x40644d8000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x40907ef800000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x40beee1100000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x40f06e7908000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x4123832fb9800000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x41599c2ea3780000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x41926841857e4000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x41ccc2e660954400), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x42084472617df160), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x4245fe07a85a22bf), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x42854e176b1751a9), f64::from_bits(0x3ef0000000000000)),
    Dw::new(f64::from_bits(0x42c5f88826700c36), f64::from_bits(0x3f64100000000000)),
];
/// C(x) = x sum c_n x^4n (DLMF 7.6.4)
pub const FRES_C: [Dw; 18] = [
    Dw::new(f64::from_bits(0x3ff0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0xbfcf952e0f96d631), f64::from_bits(0x3c6be20e475b865f)),
    Dw::new(f64::from_bits(0x3f9cdca8f1f7bdce), f64::from_bits(0xbc33db070f1c0241)),
    Dw::new(f64::from_bits(0xbf5a4b5e253713aa), f64::from_bits(0x3be5f316db1f0917)),
    Dw::new(f64::from_bits(0x3f0c59b5171fbece), f64::from_bits(0x3b8331cba13e19af)),
    Dw::new(f64::from_bits(0xbeb42260e324cb15), f64::from_bits(0xbb338bf94ec4c943)),
    Dw::new(f64::from_bits(0x3e543ba95e6026e3), f64::from_bits(0xbad5dc5e2adaad7d)),
    Dw::new(f64::from_bits(0xbdee4492b54a02d3), f64::from_bits(0x3a56a734cad33f05)),
    Dw::new(f64::from_bits(0x3d81805fc4cc7452), f64::from_bits(0x3a08ab701700daa5)),
    Dw::new(f64::from_bits(0xbd101c57d7f1bd79), f64::from_bits(0xb9b4d45339ee8f8a)),
    Dw::new(f64::from_bits(0x3c982ad6a93d8480), f64::from_bits(0xb936250c1447b2f4)),
    Dw::new(f64::from_bits(0xbc1e1addf78e08bf), f64::from_bits(0xb8beadc3de259997)),
    Dw::new(f64::from_bits(0x3b9fa310eb5b8d10), f64::from_bits(0xb83b88f2f50f7503)),
    Dw::new(f64::from_bits(0xbb1c6c7ba2b1e876), f64::from_bits(0xb7b6f3bb389c7fa0)),
    Dw::new(f64::from_bits(0x3a961504e4af5029), f64::from_bits(0x37336f689b6cb6b3)),
    Dw::new(f64::from_bits(0xba0df65d043db542), f64::from_bits(0xb693c0c4b71c075e)),
    Dw::new(f64::from_bits(0x3981e788b7efc0d5), f64::from_bits(0x36249efb03023400)),
    Dw::new(f64::from_bits(0xb8f2fda05f5eddc3), f64::from_bits(0x35521d99ea453b1e)),
];
/// S(x) = x^3 sum s_n x^4n (DLMF 7.6.6)
pub const FRES_S: [Dw; 18] = [
    Dw::new(f64::from_bits(0x3fe0c152382d7366), f64::from_bits(0xbc8ee6913347c2a6)),
    Dw::new(f64::from_bits(0xbfb79fb3502b22a8), f64::from_bits(0x3c52aa5d7529ac2e)),
    Dw::new(f64::from_bits(0x3f7dacb4f393e148), f64::from_bits(0x3c1deb99a477f48a)),
    Dw::new(f64::from_bits(0xbf3474740f5841a0), f64::from_bits(0x3bd17e6b2ccf64b4)),
    Dw::new(f64::from_bits(0x3ee1b57c07277f96), f64::from_bits(0xbb85ad8add657db7)),
    Dw::new(f64::from_bits(0xbe85005162b804f4), f64::from_bits(0xbb2c36eb23f55025)),
    Dw::new(f64::from_bits(0x3e221c01f4be8cad), f64::from_bits(0xbacc1108aeb6cb25)),
    Dw::new(f64::from_bits(0xbdb7b8a0a4370fc2), f64::from_bits(0x3a586f1047457895)),
    Dw::new(f64::from_bits(0x3d486544b9936226), f64::from_bits(0xb9e751383833f54c)),
    Dw::new(f64::from_bits(0xbcd437cee019ea13), f64::from_bits(0x395c2340aa968ff1)),
    Dw::new(f64::from_bits(0x3c5b940030de0759), f64::from_bits(0xb8f73e108b4ff688)),
    Dw::new(f64::from_bits(0xbbdf7f257cc18111), f64::from_bits(0xb8629668835f9e37)),
    Dw::new(f64::from_bits(0x3b5e8ec5bfa87f4f), f64::from_bits(0x37f08f3b3287d0e4)),
    Dw::new(f64::from_bits(0xbad97ef52591a3e7), f64::from_bits(0xb76aec30b6419ce4)),
    Dw::new(f64::from_bits(0x3a527d1825d725bf), f64::from_bits(0xb6df2074929422ab)),
    Dw::new(f64::from_bits(0xb9c785346401b401), f64::from_bits(0xb63dbfbe91cc0799)),
    Dw::new(f64::from_bits(0x393a75375250e3d2), f64::from_bits(0xb5d74c3383d62fd6)),
    Dw::new(f64::from_bits(0xb8aa8161241f620c), f64::from_bits(0xb54ae86d59f1cce8)),
];
/// |dE/dz| + the terms left out, 0 <= y <= 9 (contour at height 10)
pub const EPS_LOW: f64 = 3.530546432408442e-33;
/// the same for y >= 9 without the pole term (contour at height 8)
pub const EPS_HIGH: f64 = 2.5358222846144287e-33;
