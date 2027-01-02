// SPDX-License-Identifier: MIT OR Apache-2.0
//! Written by tools/constants.py; do not edit.
use crate::dd::Dw;
/// pi/2 as the sum of four doubles, error below 2^-210.
pub const HALF_PI: [f64; 4] = [f64::from_bits(0x3ff921fb54442d18), f64::from_bits(0x3c91a62633145c07), f64::from_bits(0xb91f1976b7ed8fbc), f64::from_bits(0x35b4cf98e804177d)];
pub const LN2: Dw = Dw::new(f64::from_bits(0x3fe62e42fefa39ef), f64::from_bits(0x3c7abc9e3b39803f));
/// 1/(2 pi)
pub const INV_2PI: Dw = Dw::new(f64::from_bits(0x3fc45f306dc9c883), f64::from_bits(0xbc66b01ec5417056));
/// (-1)^j/k! for k = 3, 5, ...
pub const SIN: [Dw; 14] = [
    Dw::new(f64::from_bits(0xbfc5555555555555), f64::from_bits(0xbc65555555555555)),
    Dw::new(f64::from_bits(0x3f81111111111111), f64::from_bits(0x3c01111111111111)),
    Dw::new(f64::from_bits(0xbf2a01a01a01a01a), f64::from_bits(0xbb6a01a01a01a01a)),
    Dw::new(f64::from_bits(0x3ec71de3a556c734), f64::from_bits(0xbb6c154f8ddc6c00)),
    Dw::new(f64::from_bits(0xbe5ae64567f544e4), f64::from_bits(0x3afc062e06d1f209)),
    Dw::new(f64::from_bits(0x3de6124613a86d09), f64::from_bits(0x3a8f28e0cc748ebe)),
    Dw::new(f64::from_bits(0xbd6ae7f3e733b81f), f64::from_bits(0xb9e1d8656b0ee8cb)),
    Dw::new(f64::from_bits(0x3ce952c77030ad4a), f64::from_bits(0x398ac981465ddc6c)),
    Dw::new(f64::from_bits(0xbc62f49b46814157), f64::from_bits(0xb8f2650f61dbdcb4)),
    Dw::new(f64::from_bits(0x3bd71b8ef6dcf572), f64::from_bits(0xb87d043ae40c4647)),
    Dw::new(f64::from_bits(0xbb4761b41316381a), f64::from_bits(0x37d3423c7d91404f)),
    Dw::new(f64::from_bits(0x3ab3f3ccdd165fa9), f64::from_bits(0xb7458ddadf344487)),
    Dw::new(f64::from_bits(0xba1d1ab1c2dccea3), f64::from_bits(0xb6a054d0c78aea14)),
    Dw::new(f64::from_bits(0x398259f98b4358ad), f64::from_bits(0x362eaf8c39dd9bc5)),
];
/// (-1)^j/k! for k = 2, 4, ...
pub const COS: [Dw; 15] = [
    Dw::new(f64::from_bits(0xbfe0000000000000), f64::from_bits(0x0000000000000000)),
    Dw::new(f64::from_bits(0x3fa5555555555555), f64::from_bits(0x3c45555555555555)),
    Dw::new(f64::from_bits(0xbf56c16c16c16c17), f64::from_bits(0x3bef49f49f49f49f)),
    Dw::new(f64::from_bits(0x3efa01a01a01a01a), f64::from_bits(0x3b3a01a01a01a01a)),
    Dw::new(f64::from_bits(0xbe927e4fb7789f5c), f64::from_bits(0xbb3cbbc05b4fa99a)),
    Dw::new(f64::from_bits(0x3e21eed8eff8d898), f64::from_bits(0xbac2aec959e14c06)),
    Dw::new(f64::from_bits(0xbda93974a8c07c9d), f64::from_bits(0xba305d6f8a2efd1f)),
    Dw::new(f64::from_bits(0x3d2ae7f3e733b81f), f64::from_bits(0x39a1d8656b0ee8cb)),
    Dw::new(f64::from_bits(0xbca6827863b97d97), f64::from_bits(0xb94eec01221a8b0b)),
    Dw::new(f64::from_bits(0x3c1e542ba4020225), f64::from_bits(0x387ea72b4afe3c2f)),
    Dw::new(f64::from_bits(0xbb90ce396db7f853), f64::from_bits(0x383aebcdbd20331c)),
    Dw::new(f64::from_bits(0x3aff2cf01972f578), f64::from_bits(0xb789ada5fcc1ab14)),
    Dw::new(f64::from_bits(0xba688e85fc6a4e5a), f64::from_bits(0x37071c37ebd16540)),
    Dw::new(f64::from_bits(0x39d0a18a2635085d), f64::from_bits(0x366b9e2e28e1aa54)),
    Dw::new(f64::from_bits(0xb933932c5047d60e), f64::from_bits(0xb5d832b7b530a627)),
];
