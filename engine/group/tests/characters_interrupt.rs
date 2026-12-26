// rewritten from public sources: Holt, Eick and O'Brien, chapters 4 and 7
use sagebrush_group::{
    characters::{stabilizing, Classes},
    named, Group,
};
use sagebrush_interrupt::{catch, hooks};
use sagebrush_ledger::{set_total, Total, TotalStatus};

#[test]
fn stop_and_reservations() {
    let g = named::dihedral(24).unwrap();
    let h = Group::new(g.n, vec![g.gens[1].clone()]).unwrap();
    let c = Classes::new(&g, false).unwrap();
    for task in 0..4 {
        hooks::reset();
        hooks::arm_after(3);
        let stopped = catch(|| match task {
            0 => drop(Classes::new(&g, false).unwrap()),
            1 => drop(stabilizing(&g, &h, true).unwrap()),
            2 => drop(c.characters().unwrap()),
            _ => drop(c.orbit(&g.gens[1]).unwrap()),
        });
        hooks::reset();
        sagebrush_interrupt::clear();
        assert!(stopped.is_err(), "Stop ignored on task {task}");
    }
    set_total(Some(Total {
        bytes: 1 << 16,
        status: TotalStatus::Observed,
        joint: false,
        uncertified: false,
    }));
    let err = c.characters().unwrap_err();
    set_total(None);
    assert!(err.contains("character eigenspaces"), "{err}");
}
