import LeanLensChecks.LeanLensAudit
import LeanLensChecks.CaseStudies
import LeanLensChecks.Misformalizations

/-! Runs the `#audit` command the site offers (public/LeanLensAudit.lean) on the case studies,
so a change that breaks it fails the build. -/

#audit Case1.infinitely_many_primes
#audit Case2.cycle_three_colorable
#audit Case3.goldbach
#audit Case5.pow_le_sq
#audit Case6.dropping_queue_safe
#audit Case7.mersenne_31_prime
#audit Mis.VacuousDefinition.claim
