-- ============================================================
-- MONTHLY PLANS — paid access is a recurring monthly period.
--
-- plans: Starter $37/month, Growth $79/month, Agency $149/month (USD),
-- billed through PayPal Subscriptions. `profiles.plan_expires_at` is the end
-- of the paid period; `effective_plan()` / effectivePlan() drop an expired
-- plan to free even before the stored `plan` column is cleaned up. NULL means
-- no expiry (free accounts, grandfathered accounts, and the owner account).
-- `paypal_subscription_id` lets the Billing page and webhook cancel/expire
-- the right subscription without exposing anything sensitive.
-- ============================================================

alter table public.profiles
  add column if not exists plan_expires_at timestamptz,
  add column if not exists paypal_subscription_id text;

comment on column public.profiles.plan_expires_at is
  'End of the paid monthly period. NULL = no expiry (free, owner/grandfathered, or canceled-and-expired).';
comment on column public.profiles.paypal_subscription_id is
  'Active PayPal subscription id (null when none or canceled). Protected from client writes.';

create index if not exists profiles_paypal_subscription_idx
  on public.profiles (paypal_subscription_id)
  where paypal_subscription_id is not null;

-- Effective plan: paid plan only while plan_expires_at is null or in the
-- future, then referral reward stacking. Mirrors effective-plan.ts.
create or replace function public.effective_plan(p_user uuid)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_plan    text;
  v_expires timestamptz;
  v_rp      text;
  v_until   timestamptz;
  v_order   text[] := array['free', 'starter', 'growth', 'agency'];
begin
  select plan, plan_expires_at, referral_reward_plan, referral_reward_until
    into v_plan, v_expires, v_rp, v_until
    from public.profiles where id = p_user;

  if v_plan is null or not (v_plan = any (v_order)) then
    v_plan := 'free';
  end if;

  if v_plan <> 'free' and v_expires is not null and v_expires <= now() then
    v_plan := 'free';
  end if;

  if v_rp is not null and (v_rp = any (v_order))
     and v_until is not null and v_until > now()
     and array_position(v_order, v_rp) > array_position(v_order, v_plan) then
    return v_rp;
  end if;

  return v_plan;
end; $$;

-- The own-profile update RLS policy lets a user write any profile column;
-- keep the new billing columns server-only alongside plan/domain flags.
create or replace function public.guard_protected_profile_cols()
returns trigger
language plpgsql as $fn$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;

  if new.plan is distinct from old.plan then
    new.plan := old.plan;
  end if;
  if new.plan_expires_at is distinct from old.plan_expires_at then
    new.plan_expires_at := old.plan_expires_at;
  end if;
  if new.paypal_subscription_id is distinct from old.paypal_subscription_id then
    new.paypal_subscription_id := old.paypal_subscription_id;
  end if;
  if new.domain_required is distinct from old.domain_required then
    new.domain_required := old.domain_required;
  end if;
  if new.domain_verified is distinct from old.domain_verified then
    new.domain_verified := old.domain_verified;
  end if;

  return new;
end $fn$;
