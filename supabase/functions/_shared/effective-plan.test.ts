// Monthly-plan expiry and referral stacking.
// Run: deno run supabase/functions/_shared/effective-plan.test.ts
import { effectivePlan } from "./effective-plan.ts";

let passed = 0;
const failures: string[] = [];
function eq(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    console.log(`  FAIL ${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const future = new Date(Date.now() + 7 * 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();

eq(effectivePlan({ plan: "growth", plan_expires_at: future }), "growth", "active monthly plan stays active");
eq(effectivePlan({ plan: "growth", plan_expires_at: past }), "free", "expired monthly plan drops to free");
eq(effectivePlan({ plan: "agency", plan_expires_at: null }), "agency", "null expiry keeps permanent plans active");
eq(effectivePlan({ plan: "starter" }), "starter", "missing expiry column keeps legacy paid plan active");
eq(effectivePlan({ plan: "free" }), "free", "free stays free");
eq(effectivePlan({ plan: "bogus" }), "free", "unknown plan resolves to free");
eq(
  effectivePlan({ plan: "growth", plan_expires_at: past, referral_reward_plan: "starter", referral_reward_until: future }),
  "starter",
  "active referral reward still stacks over an expired paid plan",
);
eq(
  effectivePlan({ plan: "growth", plan_expires_at: future, referral_reward_plan: "agency", referral_reward_until: future }),
  "agency",
  "higher active referral reward stacks over paid plan",
);
eq(
  effectivePlan({ plan: "growth", plan_expires_at: future, referral_reward_plan: "starter", referral_reward_until: past }),
  "growth",
  "expired referral reward never downgrades paid plan",
);

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:\n" + failures.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log("NO FAILURES");
