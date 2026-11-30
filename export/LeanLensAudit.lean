/-
Lean Lens audit: the checks Lean Lens shows on its pages, run inside Lean.

Copy this file into your project (for example as `MyProject/LeanLensAudit.lean`), import it,
and write

    #audit MyProject.mainTheorem

The infoview then shows, straight from the compiled environment:

* the statement, its instance arguments (`[Fintype α]`, `[NeZero n]`, …) and its hypotheses:
  the assumptions a reader can miss;
* the axioms the proof rests on, separating the standard three (`propext`, `Classical.choice`,
  `Quot.sound`) from `sorryAx` and from any axiom the project declares itself;
* for `sorry` and for each non-standard axiom, the shortest chain of declarations from the
  theorem down to the one that uses it (`main → lemma₃ → helper`);
* the definitions, structures and classes of the project the theorem relies on, nearest first,
  with their bodies or fields, so a reader can check that nothing is defined vacuously.

"The project" is every module with the same root as the theorem's module (`MyProject.*`),
together with the file the command is written in.
-/
import Lean

open Lean Meta Elab Command

namespace LeanLensAudit

def standardAxioms : List Name := [``propext, ``Classical.choice, ``Quot.sound]

/-- The name a person wrote: `private theorem foo` is stored as `_private.<module>.0.foo`. -/
def userName (n : Name) : Name := (privateToUserName? n).getD n

/-- Auxiliary constants Lean generates (`foo._proof_1`, `foo.match_1`). A `private` declaration
is *not* one: its stored name starts with `_private` but it was written by a person. -/
def isAux (n : Name) : Bool := (userName n).isInternal

/-- Constants `ci` refers to, looking through the auxiliary constants Lean generates for it
(`foo._proof_1`, `foo.match_1`, …), which belong to `foo` as far as a reader is concerned.
The same walk as `LeanLensExport.usedThroughAux`, so the audit and the report agree. -/
def usedThroughAux (env : Environment) (ci : ConstantInfo) : NameSet := Id.run do
  let mut out : NameSet := {}
  let mut seen : NameSet := {}
  let mut todo : Array Name := ci.getUsedConstantsAsSet.toArray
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

/-- Constructors, recursors and other declarations Lean generates rather than a person writes. -/
def isGenerated (env : Environment) (n : Name) (ci : ConstantInfo) : Bool :=
  isAux n || isAuxRecursor env n || isNoConfusion env n || n.hasMacroScopes ||
    (env.isProjectionFn n) ||
    (match ci with | .ctorInfo _ | .recInfo _ | .quotInfo _ => true | _ => false)

/-- In the project: a module with root `root`, or the file being checked (no module yet). -/
def inProject (env : Environment) (root : Name) (n : Name) : Bool :=
  match env.getModuleIdxFor? n with
  | some idx => (env.header.moduleNames[idx.toNat]?.map (·.getRoot == root)).getD false
  | none => true

/-- The project's declarations that `ci` uses directly, in a stable order. -/
def projectUses (env : Environment) (root : Name) (ci : ConstantInfo) : Array Name :=
  ((usedThroughAux env ci).toArray.filter fun c =>
    inProject env root c && (match env.find? c with | some cc => !isGenerated env c cc | none => false)
  ).qsort (·.toString < ·.toString)

/-- Breadth-first search through the project from `start`. Returns the shortest chain
`start → … → d` to the first declaration `d` whose own code mentions `target`
(`sorryAx`, or an axiom), so the last step is where the `sorry` or axiom is really used. -/
def blamePath (env : Environment) (root start target : Name) : Option (Array Name) := Id.run do
  let mut prev : Std.HashMap Name Name := {}
  let mut seen : NameSet := NameSet.empty.insert start
  let mut queue : Array Name := #[start]
  let mut i := 0
  for _ in [0:100000] do
    if h : i < queue.size then
      let cur := queue[i]
      i := i + 1
      let some ci := env.find? cur | continue
      if (usedThroughAux env ci).contains target then
        let mut chain := #[cur]
        let mut n := cur
        for _ in [0:100000] do
          match prev.get? n with
          | some p => chain := chain.push p; n := p
          | none => break
        return some chain.reverse
      for u in projectUses env root ci do
        unless seen.contains u do
          seen := seen.insert u
          prev := prev.insert u cur
          queue := queue.push u
    else break
  return none

/-- Every definition, structure, class and inductive type of the project that `start` relies
on (through statements and proofs), nearest first. -/
def localDefinitions (env : Environment) (root start : Name) : Array Name := Id.run do
  let mut seen : NameSet := NameSet.empty.insert start
  let mut queue : Array Name := #[start]
  let mut out : Array Name := #[]
  let mut i := 0
  for _ in [0:100000] do
    if h : i < queue.size then
      let cur := queue[i]
      i := i + 1
      let some ci := env.find? cur | continue
      if cur != start then
        match ci with
        | .defnInfo _ | .inductInfo _ | .opaqueInfo _ => out := out.push cur
        | _ => pure ()
      for u in projectUses env root ci do
        unless seen.contains u do
          seen := seen.insert u
          queue := queue.push u
    else break
  return out

/-- Instance arguments and hypotheses of a statement, printed as Lean prints them. -/
def assumptions (type : Expr) : MetaM (Array Format × Array Format) :=
  forallTelescope type fun xs _ => do
    let mut insts := #[]
    let mut hyps := #[]
    for x in xs do
      let d ← x.fvarId!.getDecl
      if d.binderInfo.isInstImplicit then
        insts := insts.push f!"[{← ppExpr d.type}]"
      else if ← isProp d.type then
        hyps := hyps.push f!"({d.userName.eraseMacroScopes} : {← ppExpr d.type})"
    return (insts, hyps)

/-- One definition as a reader needs it: a short body in full, a structure by its fields,
an inductive type by its constructors, anything longer by its type alone. -/
def describe (env : Environment) (n : Name) : MetaM MessageData := do
  let some ci := env.find? n | return m!"{.ofConstName n}"
  let head := m!"{.ofConstName n} : {← ppExpr ci.type}"
  if isStructure env n then
    let fields := getStructureFieldsFlattened env n (includeSubobjectFields := false)
    let mut lines : Array MessageData := #[]
    for f in fields do
      if let some proj := env.find? (n ++ f) then
        let ty ← forallTelescope proj.type fun _ body => ppExpr body
        lines := lines.push m!"      {f} : {ty}"
    return m!"{head}\n    structure with fields\n{MessageData.joinSep lines.toList "\n"}"
  match ci with
  | .inductInfo info =>
    let ctors ← info.ctors.mapM fun c => do
      let some cc := env.find? c | return m!"      {c}"
      return m!"      {.ofConstName c} : {← ppExpr cc.type}"
    return m!"{head}\n    inductive with constructors\n{MessageData.joinSep ctors "\n"}"
  | .defnInfo info =>
    let body ← ppExpr info.value
    let text := body.pretty
    if text.length ≤ 240 then return m!"{head}\n    := {body}"
    return m!"{head}\n    (body of {text.length} characters; open it to read)"
  | _ => return head

def kindOf : ConstantInfo → String
  | .thmInfo _ => "theorem"
  | .defnInfo _ => "definition"
  | .axiomInfo _ => "axiom"
  | .inductInfo _ => "inductive type"
  | .ctorInfo _ => "constructor"
  | .recInfo _ => "recursor"
  | .opaqueInfo _ => "opaque definition"
  | .quotInfo _ => "quotient primitive"

def chainMsg (chain : Array Name) : MessageData :=
  MessageData.joinSep (chain.toList.map MessageData.ofConstName) " → "

/-- `#audit foo`: what Lean has really checked about `foo`, and what a reader should look at. -/
elab "#audit " id:ident : command => do
  let n ← liftCoreM <| realizeGlobalConstNoOverloadWithInfo id
  let env ← getEnv
  let some ci := env.find? n | throwError "unknown declaration {n}"
  let root := match env.getModuleIdxFor? n with
    | some idx => (env.header.moduleNames[idx.toNat]?.map (·.getRoot)).getD .anonymous
    | none => env.mainModule.getRoot
  let axioms ← collectAxioms n
  let usesSorry := axioms.contains ``sorryAx
  let custom := axioms.filter fun a => a != ``sorryAx && !standardAxioms.contains a
  let mut out : Array MessageData := #[]
  out := out.push m!"Lean Lens audit of {.ofConstName n} ({kindOf ci})"
  let (insts, hyps, stmt) ← liftTermElabM do
    let (i, h) ← assumptions ci.type
    return (i, h, ← ppExpr ci.type)
  out := out.push m!"\nStatement:\n  {stmt}"
  out := out.push <| if insts.isEmpty then m!"\nAssumptions filled in silently: none"
    else m!"\nAssumptions filled in silently (instance arguments):\n  {MessageData.joinSep (insts.toList.map toMessageData) ", "}"
  unless hyps.isEmpty do
    out := out.push m!"\nHypotheses:\n  {MessageData.joinSep (hyps.toList.map toMessageData) "\n  "}"
  -- Axioms, with the path to each one that is not standard.
  let std := axioms.filter standardAxioms.contains
  out := out.push <|
    if axioms.isEmpty then m!"\nAxioms: none at all"
    else if std.isEmpty then m!"\nAxioms: none of the standard three"
    else m!"\nAxioms: {MessageData.joinSep (std.toList.map MessageData.ofConstName) ", "}{if usesSorry || !custom.isEmpty then m!"" else m!" (only Lean's usual foundations)"}"
  if usesSorry then
    match blamePath env root n ``sorryAx with
    | some chain =>
      out := out.push m!"\n✗ Depends on sorry. Shortest path to it:\n  {chainMsg chain}\n  sorry is written in {.ofConstName chain.back!}"
    | none =>
      out := out.push m!"\n✗ Depends on sorry, through a declaration outside this project."
  else
    out := out.push m!"\n✓ No sorry anywhere under it."
  for ax in custom do
    let native := (ax.toString.splitOn "native_decide").length > 1
    match blamePath env root n ax with
    | some chain =>
      if native then
        out := out.push m!"\n⚠ Proved by native_decide in {.ofConstName chain.back!}: Lean ran compiled code instead of checking a proof, and records this as an extra axiom. Path:\n  {chainMsg chain}"
      else
        out := out.push m!"\n⚠ Rests on the axiom {.ofConstName ax}. Shortest path to it:\n  {chainMsg chain} → {.ofConstName ax}"
    | none =>
      out := out.push m!"\n⚠ Rests on the axiom {.ofConstName ax}, through a declaration outside this project."
  -- Definitions to read first.
  let defs := localDefinitions env root n
  if defs.isEmpty then
    out := out.push m!"\nDefinitions of this project it relies on: none"
  else
    let shown ← liftTermElabM <| (defs.extract 0 12).mapM fun d => (describe env d : MetaM _)
    out := out.push m!"\nDefinitions of this project it relies on, nearest first (check none is vacuous):\n  {MessageData.joinSep (shown.toList.map (m!"• " ++ ·)) "\n  "}"
    if defs.size > 12 then
      out := out.push m!"  … and {defs.size - 12} more"
  logInfoAt id (MessageData.joinSep out.toList "\n")

end LeanLensAudit
