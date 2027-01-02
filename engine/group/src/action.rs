//! A group together with its action on something else: the image, the kernel
//! and preimages.
//!
//! Own construction, from the definition of a stabilizer chain.  Let G act on
//! n points, and let every generator g also act on m further things by a
//! permutation g'.  Join them to the permutation (g, g') of n + m points.
//! When g -> g' is a homomorphism on G, the joined permutations generate a
//! copy of G, and the elements that act trivially on the m new points are
//! the pointwise stabilizer of these points.  An element of the image is
//! known by what it does to a base B of the image, so fixing B is enough: a
//! chain of the joined group whose base starts with B has the kernel below
//! these levels, and dividing a wanted image by the transversals of these
//! levels, one after another, gives a preimage.

use crate::{Group, Perm};
use sagebrush_interrupt::check;

pub struct Action {
    n: usize,
    joined: Group,
    levels: usize,
    pub image: Group,
}

impl Action {
    /// G and its action on m things, `act(g)` for each generator g.  The
    /// caller answers for g -> act(g) being a homomorphism.
    pub fn new(g: &Group, m: usize, act: impl Fn(&Perm) -> Perm) -> Result<Action, String> {
        let n = g.n;
        let images: Vec<Perm> = g.gens.iter().map(act).collect();
        let joined = g
            .gens
            .iter()
            .zip(&images)
            .map(|(x, y)| Perm(x.0.iter().copied().chain(y.0.iter().map(|&i| i + n as u32)).collect()))
            .collect();
        let image = Group::new(m, images)?;
        let base: Vec<u32> = image.chain.base().iter().map(|&b| b + n as u32).collect();
        Ok(Action { n, levels: base.len(), joined: Group::with_base(n + m, joined, &base)?, image })
    }

    /// The action on classes of points that G permutes: `class[x]` is the
    /// number of x's class, from 0 to m - 1.
    pub fn on_classes(g: &Group, m: usize, class: &[u32]) -> Result<Action, String> {
        let mut member = vec![0; m];
        for (x, &c) in class.iter().enumerate() {
            member[c as usize] = x as u32;
        }
        Action::new(g, m, |p| Perm(member.iter().map(|&x| class[p.image(x) as usize]).collect()))
    }

    fn restricted(&self, p: &Perm) -> Perm {
        Perm(p.0[..self.n].to_vec())
    }

    /// Generators of the kernel.
    pub fn kernel(&self) -> Vec<Perm> {
        self.joined.chain.levels.get(self.levels).map_or(vec![], |l| l.gens.iter().map(|p| self.restricted(p)).collect())
    }

    /// An element of G with this image; None if there is none.
    pub fn preimage(&self, y: &Perm) -> Option<Perm> {
        let n = self.n as u32;
        // `left`: what is still wanted on the new points; g so far is
        // t_k ... t_1 t_0, each t_i from the transversal of level i
        let (mut left, mut g) = (y.clone(), Perm::identity(self.joined.n));
        for l in &self.joined.chain.levels[..self.levels] {
            check();
            let (t, back) = l.trans[(left.image(l.base - n) + n) as usize].as_ref()?;
            left = Perm(left.0.iter().map(|&i| back.image(i + n) - n).collect());
            g = t.mul(&g);
        }
        left.is_identity().then(|| self.restricted(&g))
    }

    /// The whole preimage of a subgroup of the image.
    pub fn preimage_group(&self, h: &Group) -> Result<Group, String> {
        let mut gens = self.kernel();
        for y in &h.gens {
            gens.push(self.preimage(y).ok_or("not in the image of the action")?);
        }
        Group::new(self.n, gens)
    }
}
