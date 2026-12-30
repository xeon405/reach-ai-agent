// Effective plan resolution.
//
// A paid plan is a monthly subscription: `plan_expires_at` marks the end of
// the paid period. When that timestamp has passed the account drops to free
// even if the stored `plan` column has not been cleaned up yet. `null` means
// no expiry (free accounts and grandfathered/permanent plans such as owner).
//
// Referral rewards grant a temporary free upgrade ('starter') that stacks
// ABOVE the plan and never downgrades it.
const ORDER = ["free", "starter", "growth", "agency"];

export function effectivePlan(p: {
  plan?: string | null;
  plan_expires_at?: string | null;
  referral_reward_plan?: string | null;
  referral_reward_until?: string | null;
}): string {
  let base = p.plan ?? "free";
  if (ORDER.indexOf(base) === -1) base = "free";

  if (base !== "free" && p.plan_expires_at) {
    const expiresAt = new Date(p.plan_expires_at).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) base = "free";
  }

  const rp = p.referral_reward_plan ?? null;
  if (rp && ORDER.indexOf(rp) > -1) {
    const until = p.referral_reward_until ? new Date(p.referral_reward_until).getTime() : 0;
    if (until > Date.now() && ORDER.indexOf(rp) > ORDER.indexOf(base)) return rp;
  }
  return base;
}
