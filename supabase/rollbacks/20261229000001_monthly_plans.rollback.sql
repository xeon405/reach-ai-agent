-- Rollback for 20261229000001_monthly_plans.sql
-- Restores effective_plan() and guard_protected_profile_cols() to their
-- pre-monthly definitions, then drops the two profile columns.

create or replace function public.effective_plan(p_user uuid)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_plan  text;
  v_rp    text;
  v_until timestamptz;
  v_order text[] := array['free', 'starter', 'growth', 'agency'];
begin
  select plan, referral_reward_plan, referral_reward_until
    into v_plan, v_rp, v_until
    from public.profiles where id = p_user;

  if v_plan is null or not (v_plan = any (v_order)) then
    v_plan := 'free';
  end if;

  if v_rp is not null and (v_rp = any (v_order))
     and v_until is not null and v_until > now()
     and array_position(v_order, v_rp) > array_position(v_order, v_plan) then
    return v_rp;
  end if;

  return v_plan;
end; $$;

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
  if new.domain_required is distinct from old.domain_required then
    new.domain_required := old.domain_required;
  end if;
  if new.domain_verified is distinct from old.domain_verified then
    new.domain_verified := old.domain_verified;
  end if;

  return new;
end $fn$;

drop index if exists public.profiles_paypal_subscription_idx;
alter table public.profiles
  drop column if exists paypal_subscription_id,
  drop column if exists plan_expires_at;
