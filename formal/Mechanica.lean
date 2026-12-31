import Std
namespace Mechanica

-- All lengths in millionths of a millimetre. k can refine the grid by
-- ANY positive integer. No division or rounding in the propositions.
structure Limits where
  holeMin : Int
  pinMax : Int
  offset : Int
  radial : Int
  centerZ : Int
  thickness : Int
  gap : Int
  gLo : Int
  gHi : Int
  aLo : Int
  aHi : Int
  bLo : Int
  bHi : Int
  cLo : Int
  cHi : Int

def radial2 (x : Limits) := x.holeMin - x.pinMax - (x.offset + x.offset) - (x.radial + x.radial)
def layerGap (x : Limits) := 2000000 - x.centerZ - x.centerZ - x.thickness - x.gap
def lowD (x : Limits) := max (x.gLo - x.aHi) (x.aLo - x.gHi)
def highD (x : Limits) := x.gHi + x.aHi
def inner (x : Limits) := lowD x - max (x.bHi - x.cLo) (x.cHi - x.bLo)
def outer (x : Limits) := x.bLo + x.cLo - highD x

theorem radial_bound (x : Limits) (k hole pin off : Int)
    (hk : 0 < k) (h : 0 < radial2 x)
    (hh : k*x.holeMin ≤ hole) (hp : pin ≤ k*x.pinMax) (ho : off ≤ k*x.offset) :
    k*x.radial + k*x.radial < hole - pin - (off + off) := by
  have t := Int.mul_pos hk h
  simp only [radial2, Int.mul_sub, Int.mul_add] at t
  omega

-- z1,z2 are offsets from nominal board centres, t1,t2 actual thicknesses.
-- The premise on sep covers all six pairs of plates, nearest spacing 6 mm.
theorem plate_bound (x : Limits) (k sep z1 z2 t1 t2 : Int)
    (hk : 0 < k) (h : 0 < layerGap x)
    (hs : k*6000000 ≤ sep) (hz1 : z1 ≤ k*x.centerZ) (hz2 : -(k*x.centerZ) ≤ z2)
    (ht1 : t1 ≤ k*(4000000+x.thickness)) (ht2 : t2 ≤ k*(4000000+x.thickness)) :
    k*x.gap + k*x.gap < (sep+z2-z1) + (sep+z2-z1) - t1 - t2 := by
  have t := Int.mul_pos hk h
  simp only [layerGap, Int.mul_sub, Int.mul_add] at t ht1 ht2
  omega

-- SUPPLIED: d is a metric distance satisfying the three (non-strict)
-- triangle inequalities for sides g,a,d. No trigonometry is imported.
theorem distance_bounds (x : Limits) (k g a d : Int) (_hk : 0 < k)
    (hg : k*x.gLo ≤ g ∧ g ≤ k*x.gHi) (ha : k*x.aLo ≤ a ∧ a ≤ k*x.aHi)
    (metric : g-a ≤ d ∧ a-g ≤ d ∧ d ≤ g+a) :
    k*lowD x ≤ d ∧ d ≤ k*highD x := by
  unfold lowD highD
  rcases Int.le_total (x.gLo-x.aHi) (x.aLo-x.gHi) with h | h
  · rw [Int.max_eq_right h, Int.mul_sub, Int.mul_add]
    omega
  · rw [Int.max_eq_left h, Int.mul_sub, Int.mul_add]
    omega

theorem strict_closure (x : Limits) (k g a b c d : Int) (hk : 0 < k)
    (hg : k*x.gLo ≤ g ∧ g ≤ k*x.gHi) (ha : k*x.aLo ≤ a ∧ a ≤ k*x.aHi)
    (hb : k*x.bLo ≤ b ∧ b ≤ k*x.bHi) (hc : k*x.cLo ≤ c ∧ c ≤ k*x.cHi)
    (metric : g-a ≤ d ∧ a-g ≤ d ∧ d ≤ g+a)
    (hi : 0 < inner x) (ho : 0 < outer x) :
    b-c < d ∧ c-b < d ∧ d < b+c := by
  have hd := distance_bounds x k g a d hk hg ha metric
  have top := Int.mul_pos hk ho
  simp only [outer, Int.mul_sub, Int.mul_add] at top
  have h1 : x.bHi - x.cLo < lowD x := by unfold inner at hi; omega
  have h2 : x.cHi - x.bLo < lowD x := by unfold inner at hi; omega
  have u := Int.mul_pos hk (Int.sub_pos_of_lt h1)
  have v := Int.mul_pos hk (Int.sub_pos_of_lt h2)
  simp only [Int.mul_sub] at u v
  omega

-- The two local worst instances are attained at the indicated endpoints.
theorem radial_failure (x : Limits) (h : radial2 x ≤ 0) :
    x.holeMin-x.pinMax-(x.offset+x.offset) ≤ x.radial+x.radial := by
  unfold radial2 at h
  omega

theorem plate_failure (x : Limits) (h : layerGap x ≤ 0) :
    6000000-x.centerZ-x.centerZ-(4000000+x.thickness) ≤ x.gap := by
  unfold layerGap at h
  omega

structure Link where
  g : Int
  a : Int
  b : Int
  c : Int
  startAngle : Int
  endAngle : Int
  radial : Int
  gap : Int

structure Offer where
  name : String
  process : String
  price : Nat
  faces : List String
structure Machine where
  offer : Offer
  ab : Int
  bc : Int
  cd : Int
  hole : Int
  thickness : Int
structure Pin where
  offer : Offer
  diameter : Int
structure Install where
  offer : Offer
  ad : Int
  mountAngle : Int
  zeroAngle : Int
  offset : Int
  centerZ : Int
structure Policy where
  budget : Nat
  processes : List String
  faces : List String
  maxFaces : Nat
structure Job where
  link : Link
  policy : Policy
  machines : List Machine
  pins : List Pin
  installs : List Install

def limits (l : Link) (m : Machine) (p : Pin) (i : Install) : Limits :=
  ⟨6000000-m.hole,5000000+p.diameter,i.offset,l.radial,i.centerZ,m.thickness,l.gap,
   l.g-i.ad,l.g+i.ad,l.a-m.ab,l.a+m.ab,l.b-m.bc,l.b+m.bc,l.c-m.cd,l.c+m.cd⟩

-- For nominal AD along +X, angle 180 with zero mounting and zero driver
-- errors is an admissible witness. SUPPLIED: here d = g + a.
def straight (l : Link) : Bool := decide (l.startAngle ≤ 180000000 ∧ 180000000 ≤ l.endAngle)
theorem straight_failure (x : Limits) (d : Int) (aligned : d = x.gHi+x.aHi)
    (h : outer x ≤ 0) : x.bLo+x.cLo ≤ d := by
  unfold outer highD at h
  omega

def certified (x : Limits) : Bool :=
  decide (0 < radial2 x ∧ 0 < layerGap x ∧ 0 < inner x ∧ 0 < outer x)

theorem certified_iff (x : Limits) : certified x = true ↔
    0 < radial2 x ∧ 0 < layerGap x ∧ 0 < inner x ∧ 0 < outer x := by
  simp [certified]

def price (m : Machine) (p : Pin) (i : Install) := m.offer.price + p.offer.price + i.offer.price
def allowed (s : Policy) (m : Machine) (p : Pin) (i : Install) : Bool :=
  decide (price m p i ≤ s.budget ∧ m.offer.faces.length ≤ s.maxFaces) &&
  [m.offer,p.offer,i.offer].all (fun o => s.processes.contains o.process) &&
  m.offer.faces.all (fun f => s.faces.contains f)

structure Row where
  machine : String
  pin : String
  install : String
  cost : Nat
  permitted : Bool
  radialMargin2 : Int
  gapMargin : Int
  innerMargin : Int
  outerMargin : Int
  ok : Bool
  ruledOut : Bool
  deriving DecidableEq

def row (j : Job) (m : Machine) (p : Pin) (i : Install) : Row :=
  let x := limits j.link m p i
  let permit := allowed j.policy m p i
  ⟨m.offer.name,p.offer.name,i.offer.name,price m p i,permit,radial2 x,layerGap x,inner x,outer x,
    permit && certified x,
    !permit || decide (radial2 x ≤ 0 ∨ layerGap x ≤ 0) || (straight j.link && decide (outer x ≤ 0))⟩

def rows (j : Job) : List Row :=
  j.machines.bind fun m => j.pins.bind fun p => j.installs.map fun i => row j m p i

theorem complete (j : Job) (m : Machine) (p : Pin) (i : Install)
    (hm : m ∈ j.machines) (hp : p ∈ j.pins) (hi : i ∈ j.installs) :
    row j m p i ∈ rows j := by
  simp only [rows,List.mem_bind,List.mem_map]
  exact ⟨m,hm,p,hp,i,hi,rfl⟩

def Cheapest (j : Job) (w : Row) : Prop :=
  w ∈ rows j ∧ w.ok = true ∧
  ∀ m ∈ j.machines, ∀ p ∈ j.pins, ∀ i ∈ j.installs,
    allowed j.policy m p i = true → certified (limits j.link m p i) = true →
    w.cost ≤ price m p i

theorem minimum_of_scan (j : Job) (w : Row) (hw : w ∈ rows j) (ok : w.ok = true)
    (scan : (rows j).all (fun r => !r.ok || decide (w.cost ≤ r.cost)) = true) :
    Cheapest j w := by
  refine ⟨hw,ok,?_⟩
  intro m hm p hp i hi allowed' cert
  have t := List.all_eq_true.mp scan (row j m p i) (complete j m p i hm hp hi)
  simp [row,allowed',cert] at t
  exact t

theorem none_of_scan (j : Job) (scan : (rows j).all (fun r => !r.ok) = true) :
    ∀ m ∈ j.machines, ∀ p ∈ j.pins, ∀ i ∈ j.installs,
      ¬ (allowed j.policy m p i = true ∧ certified (limits j.link m p i) = true) := by
  intro m hm p hp i hi h
  have t := List.all_eq_true.mp scan (row j m p i) (complete j m p i hm hp hi)
  simp [row,h.1,h.2] at t
end Mechanica

namespace Mechanica

-- Individual certificate instances use this proposition, not just Bool flags.
def Robust (x : Limits) : Prop :=
  (∀ k hole pin off : Int, 0 < k → k*x.holeMin ≤ hole → pin ≤ k*x.pinMax →
    off ≤ k*x.offset → k*x.radial+k*x.radial < hole-pin-(off+off)) ∧
  (∀ k sep z1 z2 t1 t2 : Int, 0 < k → k*6000000 ≤ sep →
    z1 ≤ k*x.centerZ → -(k*x.centerZ) ≤ z2 →
    t1 ≤ k*(4000000+x.thickness) → t2 ≤ k*(4000000+x.thickness) →
    k*x.gap+k*x.gap < (sep+z2-z1)+(sep+z2-z1)-t1-t2) ∧
  (∀ k g a b c d : Int, 0 < k →
    (k*x.gLo ≤ g ∧ g ≤ k*x.gHi) → (k*x.aLo ≤ a ∧ a ≤ k*x.aHi) →
    (k*x.bLo ≤ b ∧ b ≤ k*x.bHi) → (k*x.cLo ≤ c ∧ c ≤ k*x.cHi) →
    (g-a ≤ d ∧ a-g ≤ d ∧ d ≤ g+a) → b-c < d ∧ c-b < d ∧ d < b+c)

theorem robust_of_certified (x : Limits) (h : certified x = true) : Robust x := by
  obtain ⟨r,l,i,o⟩ := (certified_iff x).mp h
  exact ⟨fun k a b c hk => radial_bound x k a b c hk r,
         fun k a b c d e hk => plate_bound x k a b c d e hk l,
         fun k g a b c d hk hg ha hb hc metric =>
           strict_closure x k g a b c d hk hg ha hb hc metric i o⟩

theorem row_sound (j : Job) (m : Machine) (p : Pin) (i : Install)
    (h : (row j m p i).ok = true) :
    allowed j.policy m p i = true ∧ Robust (limits j.link m p i) := by
  change (allowed j.policy m p i && certified (limits j.link m p i)) = true at h
  have both := (Bool.and_eq_true_iff _ _).mp h
  exact ⟨both.1, robust_of_certified _ both.2⟩

theorem selected_sound (j : Job) (w : Row) (h : Cheapest j w) :
    ∃ m ∈ j.machines, ∃ p ∈ j.pins, ∃ i ∈ j.installs,
      row j m p i = w ∧ allowed j.policy m p i = true ∧ Robust (limits j.link m p i) := by
  have hw := h.1
  simp only [rows,List.mem_bind,List.mem_map] at hw
  obtain ⟨m,hm,p,hp,i,hi,eq⟩ := hw
  exact ⟨m,hm,p,hp,i,hi,eq,row_sound j m p i (eq.symm ▸ h.2.1)⟩

end Mechanica
