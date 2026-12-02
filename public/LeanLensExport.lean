/-
Lean Lens export: facts about a built Lean project, straight from Lean.

Run it from the root of your project, after `lake build`:

    lake env lean --run path/to/LeanLensExport.lean <RootModule> > .lean-lens/report.json

`<RootModule>` is the library root, e.g. `LeanProject` or `Mathlib`. For every declaration in
modules under that root it records:

* its kind, its type as Lean prints it, and its line;
* the axioms its proof depends on (what `#print axioms` shows); a proof containing `sorry`
  depends on `sorryAx`;
* `sorryHere`: whether `sorry` is written in this declaration itself (following the auxiliary
  constants Lean generates for it), as opposed to coming from something it uses;
* `uses`: the declarations of this project that its statement or proof refers to, which is the
  exact dependency graph, so Lean Lens can show the path from a theorem to the `sorry` under it;
* `private`: whether it was declared `private` (its name is given as written);
* `instances`: its instance arguments (`[Fintype α]`, `[DecidableEq α]`, …), the assumptions
  Lean fills in silently; and `universes`, its universe parameters;
* `statementUses`: the declarations of this project its statement (not its proof) refers to: the
  definitions a reader must check to know what the theorem says;
* `contradiction`: for a theorem, the tactic that derived `False` from its hypotheses, when one of
  a few bounded tactics could and the kernel accepted the proof: the theorem is then vacuous;
* `unusedHypotheses`: for a theorem with a complete proof, the hypotheses the proof never uses;
* `triviality`: for a predicate, `{"verdict": "always" | "never", "tactic": …}` when a bounded
  tactic proved, with a proof the kernel accepted, that it holds for every input or for none.

It also records the git blob SHA of each source file, so Lean Lens can tell whether a file it
shows is the same file this report checked.
-/
import Lean

open Lean Meta Elab

namespace LeanLensExport

def kindOf : ConstantInfo → String
  | .thmInfo _ => "theorem"
  | .defnInfo _ => "def"
  | .axiomInfo _ => "axiom"
  | .inductInfo _ => "inductive"
  | .ctorInfo _ => "constructor"
  | .recInfo _ => "recursor"
  | .opaqueInfo _ => "opaque"
  | .quotInfo _ => "quot"

/-- Lines of `git <args>` in the current directory; empty if git is missing. -/
def git (args : Array String) : IO (Array String) := do
  try
    let out ← IO.Process.output { cmd := "git", args }
    if out.exitCode != 0 then return #[]
    return (out.stdout.splitOn "\n").toArray.filter (· ≠ "")
  catch _ => return #[]

/-- Map `path → blob sha` for tracked `.lean` files (from `git ls-files -s`). -/
def blobShas : IO (Std.HashMap String String) := do
  let mut m : Std.HashMap String String := {}
  for line in ← git #["ls-files", "-s", "--", "*.lean"] do
    -- "<mode> <sha> <stage>\t<path>"
    match line.splitOn "\t" with
    | [info, path] =>
      match info.splitOn " " with
      | [_, sha, _] => m := m.insert path sha
      | _ => pure ()
    | _ => pure ()
  return m

def moduleToPath (mod : Name) : String :=
  (mod.toString.replace "." "/") ++ ".lean"

/-- The name a person wrote: `private theorem foo` is stored as `_private.<module>.0.foo`. -/
def userName (n : Name) : Name := (privateToUserName? n).getD n

/-- Auxiliary constants Lean generates (`foo._proof_1`, `foo.match_1`). A `private` declaration
is *not* one: its stored name starts with `_private` but it was written by a person. -/
def isAux (n : Name) : Bool := (userName n).isInternal

def skip (env : Environment) (n : Name) (ci : ConstantInfo) : Bool :=
  isAux n || isAuxRecursor env n || isNoConfusion env n ||
    (match ci with | .ctorInfo _ | .recInfo _ | .quotInfo _ => true | _ => false) ||
    n.hasMacroScopes

/-- Is `n` declared in a module under `root`? -/
def inProject (env : Environment) (root : Name) (n : Name) : Bool :=
  match env.getModuleIdxFor? n with
  | some idx => (env.header.moduleNames[idx.toNat]?.map root.isPrefixOf).getD false
  | none => false

/-- Constants `ci` refers to, looking through the auxiliary constants Lean generates for it
(`foo._proof_1`, `foo.match_1`, …), which belong to `foo` as far as a reader is concerned. -/
def usedThroughAux (env : Environment) (ci : ConstantInfo) : NameSet := Id.run do
  let mut out : NameSet := {}
  let mut seen : NameSet := {}
  let mut todo : Array Name := ci.getUsedConstantsAsSet.toArray
  -- Aux constants are few; the bound only guards against a pathological environment.
  for _ in [0:100000] do
    if todo.isEmpty then break
    let c := todo.back!
    todo := todo.pop
    if seen.contains c then continue
    seen := seen.insert c
    if isAux c then
      match env.find? c with
      -- An axiom Lean generates itself (`native_decide` makes one per use) is still an axiom: keep it.
      | some (.axiomInfo _) => out := out.insert c
      | some aux => todo := todo ++ aux.getUsedConstantsAsSet.toArray
      | none => pure ()
    else
      out := out.insert c
  return out

/-- Instance arguments of a statement, as Lean prints them: `[Fintype α]`, `[DecidableEq α]`. -/
def instanceArgs (type : Expr) : MetaM (Array String) :=
  forallTelescope type fun xs _ => do
    let mut out := #[]
    for x in xs do
      let d ← x.fvarId!.getDecl
      if d.binderInfo.isInstImplicit then
        out := out.push s!"[{← ppExpr d.type}]"
    return out

/-! ### Vacuity, decided by Lean

A few bounded tactics try to show that a theorem's hypotheses contradict each other, or that a
predicate holds for every input or for none. A result is kept only when the kernel accepts the
proof the tactic built, so every flag is itself a theorem. No flag means only that these tactics
found nothing, not that the statement is meaningful. The same code is in LeanLensExport.lean and
LeanLensAudit.lean, so the report and `#audit` agree. -/

/-- Tactics that try to derive `False` from a theorem's hypotheses, in order. Those from Mathlib
(`linarith`, `norm_num`) are skipped when Mathlib is not loaded. -/
def contradictionTactics : List String :=
  ["contradiction", "omega", "simp_all", "linarith", "norm_num at *"]

/-- Tactics that try to prove a predicate true for every input (or false for every input). -/
def trivialityTactics : List String :=
  ["trivial", "simp", "(intros; simp_all)", "(intros; exfalso; omega)", "(intros; exfalso; linarith)",
   "(intros; omega)", "(intros; linarith)"]

/-- Thousands of heartbeats one tactic may use (Lean allows 200000 for a whole declaration). -/
def vacuityBudget : Nat := 20000

/--
Does the tactic `tac`, run on `goalType` in the current local context with a bounded budget, prove
it, with a proof the kernel accepts as `stmt` once the variables `xs` are abstracted? The proof is
checked in the same state the tactic ran in, so auxiliary lemmas it created (as `omega` does) are
there; then everything, the environment included, is put back as it was.
-/
def provesBy (xs : Array Expr) (goalType stmt : Expr) (lvls : List Name) (tac : String) : MetaM Bool := do
  let debug := (← IO.getEnv "LEAN_LENS_DEBUG").isSome
  let stx ← match Parser.runParserCategory (← getEnv) `tactic tac with
    | .ok stx => pure stx
    | .error e => do
      if debug then IO.eprintln s!"[vacuity] cannot parse {tac}: {e}"
      return false
  let s ← saveState
  let attempt : MetaM Bool := do
    let goal ← mkFreshExprMVar goalType
    let rest ← Elab.Term.TermElabM.run' (Elab.Tactic.run goal.mvarId! (Elab.Tactic.evalTactic stx))
    unless rest.isEmpty do return false
    let pf ← instantiateMVars goal
    if pf.hasMVar || pf.hasSorry then return false
    let decl := Declaration.thmDecl
      { name := `_leanLens.vacuityCheck, levelParams := lvls, type := ← mkForallFVars xs stmt,
        value := ← mkLambdaFVars xs pf }
    withOptions (fun o => o.setBool `Elab.async false) (addDecl decl)
    return true
  let ok ← tryCatchRuntimeEx
    (withTheReader Core.Context (fun c => { c with maxHeartbeats := vacuityBudget * 1000 }) <|
      withCurrHeartbeats attempt)
    (fun e => do
      if debug then IO.eprintln s!"[vacuity] {tac} failed: {(← e.toMessageData.toString).take 300}"
      pure false)
  s.restore
  return ok

/-- For a theorem: the first tactic that derives `False` from its hypotheses, with a proof the
kernel accepts. Then no values satisfy them, and the theorem says nothing. -/
def contradictionBy (ci : ConstantInfo) : MetaM (Option String) := do
  unless ci matches .thmInfo _ do return none
  forallTelescope ci.type fun xs _ => do
    let mut hasHyp := false
    for x in xs do
      if ← isProp (← inferType x) then hasHyp := true
    unless hasHyp do return none
    let f := mkConst ``False
    for tac in contradictionTactics do
      if ← provesBy xs f f ci.levelParams tac then return some tac
    return none

/-- For a definition of a predicate `D : … → Prop`: `("always", tac)` when a tactic proves that
it holds for every input, `("never", tac)` when it holds for none, each checked by the kernel. -/
def trivialityOf (ci : ConstantInfo) : MetaM (Option (String × String)) := do
  let .defnInfo d := ci | return none
  forallTelescope d.type fun xs body => do
    unless body.isProp do return none
    let app := mkAppN (mkConst ci.name (d.levelParams.map mkLevelParam)) xs
    let unfolded := d.value.beta xs
    for (verdict, stmt, goalType) in [("always", app, unfolded), ("never", mkNot app, mkNot unfolded)] do
      for tac in trivialityTactics do
        if ← provesBy xs goalType stmt d.levelParams tac then return some (verdict, tac)
    return none

/-- The hypotheses (binders of the statement whose type is a proposition) that a complete proof
never uses: the theorem holds without them, or they narrow it on purpose. Named as written, or as
`[type]` when anonymous. Empty for a proof that depends on `sorry`, where it would mean nothing. -/
def unusedHypotheses (ci : ConstantInfo) (axioms : Array Name) : MetaM (Array String) := do
  let .thmInfo t := ci | return #[]
  if axioms.contains ``sorryAx then return #[]
  lambdaTelescope t.value fun xs body => do
    -- Tactics such as `subst` revert and re-introduce hypotheses, leaving `(fun h => …) h`; beta
    -- reduction removes those that the inner proof ignores. A hypothesis only passed along can
    -- still count as used, so no flag does not mean every hypothesis matters.
    let body ← Core.betaReduce body
    let mut out := #[]
    for h : i in [0:xs.size] do
      let x := xs[i]
      let d ← x.fvarId!.getDecl
      unless ← isProp d.type do continue
      if body.containsFVar x.fvarId! then continue
      -- Used in the type of a later binder counts as used.
      let mut later := false
      for j in [i+1:xs.size] do
        if (← inferType xs[j]!).containsFVar x.fvarId! then later := true
      if later then continue
      let n := d.userName
      let shown ← ppExpr d.type
      out := out.push <|
        if n.hasMacroScopes || n.isInaccessibleUserName || n.isAnonymous then s!"[{shown}]"
        else n.eraseMacroScopes.toString
    return out

/-- `none` for declarations with no source position: those were generated by Lean
(`below`, `brecOn`, equation lemmas, ...), not written by a person. -/
def declJson (env : Environment) (root : Name) (n : Name) (ci : ConstantInfo) : MetaM (Option Json) := do
  let some ranges ← findDeclarationRanges? n | return none
  let line := ranges.selectionRange.pos.line
  let axioms ← collectAxioms n
  let fmt ← ppExpr ci.type
  let used := usedThroughAux env ci
  -- Only declarations a reader would open: not constructors, recursors or generated helpers.
  let uses := used.toArray.filter fun c =>
    c != n && inProject env root c && (match env.find? c with | some cc => !skip env c cc | none => false)
  let insts ← try instanceArgs ci.type catch _ => pure #[]
  let statementUses := ci.type.getUsedConstants.filter fun c =>
    c != n && inProject env root c && (match env.find? c with | some cc => !skip env c cc | none => false)
  let contradiction ← contradictionBy ci
  let unused ← try unusedHypotheses ci axioms catch _ => pure #[]
  let triviality ← trivialityOf ci
  return some <| Json.mkObj [
    ("name", toJson (userName n).toString),
    ("private", toJson (isPrivateName n)),
    ("kind", toJson (kindOf ci)),
    ("line", toJson line),
    ("type", toJson (toString fmt)),
    ("axioms", toJson (axioms.map (·.toString))),
    ("sorry", toJson (axioms.contains ``sorryAx)),
    ("sorryHere", toJson (used.contains ``sorryAx)),
    ("uses", toJson (uses.map (userName · |>.toString))),
    ("instances", toJson insts),
    ("universes", toJson (ci.levelParams.map (·.toString))),
    ("statementUses", toJson (statementUses.map (userName · |>.toString))),
    ("unusedHypotheses", toJson unused),
    ("contradiction", toJson contradiction),
    ("triviality", match triviality with
      | some (verdict, tactic) => Json.mkObj [("verdict", toJson verdict), ("tactic", toJson tactic)]
      | none => Json.null)
  ]

end LeanLensExport

-- `unsafe` only because loading a project's extensions runs their initialization code.
open LeanLensExport in
unsafe def main (args : List String) : IO UInt32 := do
  let some rootStr := args.head?
    | IO.eprintln "usage: lake env lean --run LeanLensExport.lean <RootModule>"; return 1
  let root := rootStr.toName
  initSearchPath (← findSysroot)
  -- Load the environment's extensions (parsers, tactics, simp sets), so the vacuity checks can
  -- parse and run tactics the way they would inside the project.
  enableInitializersExecution
  let env ← importModules #[{ module := root }] {} (trustLevel := 1024) (loadExts := true)
  let shas ← blobShas
  let commit := (← git #["rev-parse", "HEAD"])[0]?.getD ""
  let dirty := !(← git #["status", "--porcelain", "--", "*.lean"]).isEmpty
  let commitDate := (← git #["log", "-1", "--format=%cI"])[0]?.getD ""
  let ctx : Core.Context := { fileName := "<lean-lens>", fileMap := default, maxHeartbeats := 0 }
  let st : Core.State := { env }
  let mut files : Array Json := #[]
  for h : idx in [0:env.header.moduleNames.size] do
    let mod := env.header.moduleNames[idx]
    unless root.isPrefixOf mod do continue
    let some data := env.header.moduleData[idx]? | continue
    let path := moduleToPath mod
    let mut decls : Array Json := #[]
    for n in data.constNames do
      let some ci := env.find? n | continue
      if skip env n ci then continue
      let (j, _) ← ((declJson env root n ci).run' {} {}).toIO ctx st
      if let some j := j then decls := decls.push j
    files := files.push <| Json.mkObj [
      ("path", toJson path),
      ("module", toJson mod.toString),
      ("blobSha", toJson (shas.getD path "")),
      ("decls", Json.arr decls)
    ]
  let report := Json.mkObj [
    ("tool", toJson "lean-lens-export"),
    ("version", toJson (2 : Nat)),
    ("leanVersion", toJson Lean.versionString),
    ("commit", toJson commit),
    ("dirty", toJson dirty),
    ("generatedAt", toJson commitDate),
    ("root", toJson rootStr),
    ("files", Json.arr files)
  ]
  IO.println report.pretty
  return 0
