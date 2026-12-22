module
public import Aeneas
@[expose] public section
open Aeneas Aeneas.Std
/- Instantiate the pinned backend's own discriminant generator for Rust Option:
    None has logical discriminant 0; Some has logical discriminant 1.
    This is not the physical niche layout or an address operation. -/
attribute [discriminant isize [0, 1]] Option
