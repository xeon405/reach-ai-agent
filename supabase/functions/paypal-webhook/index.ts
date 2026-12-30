// ============================================================
// PAYPAL WEBHOOK — the durable settlement record.
//
// Security model:
//   * Every delivery is verified with PayPal's own
//     /v1/notifications/verify-webhook-signature endpoint against
//     PAYPAL_WEBHOOK_ID. We never trust an unverified body.
//   * The plan/user comes from OUR OWN payments row (matched by
//     subscription/order id). We never trust plan/amount/user from
//     the event payload: a forged body must not grant a plan.
//   * The paid amount must equal the amount we stored.
//   * Idempotent: the unique index on provider_payment_id plus the
//     status guards mean a redelivery cannot double-apply a change.
//
// Plans are MONTHLY subscriptions via PayPal Subscriptions:
//   PAYMENT.SALE.COMPLETED          -> settle payment + grant/extend month
//   PAYMENT.SALE.DENIED             -> record failed charge, keep paid term
//   PAYMENT.SALE.REFUNDED/REVERSED  -> cancel sub, drop to free if current
//   BILLING.SUBSCRIPTION.ACTIVATED  -> link subscription id to profile
//   BILLING.SUBSCRIPTION.CANCELLED  -> stop renewals, keep term till expiry
//   BILLING.SUBSCRIPTION.EXPIRED    -> cleanup after paid term ends
//   BILLING.SUBSCRIPTION.SUSPENDED / PAYMENT.FAILED -> log only
//
// Legacy Orders v2 capture events remain handled for any in-flight
// one-time order created before monthly billing shipped (a captured
// order now grants one month, not permanent access).
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { insertAudit } from "../_shared/audit.ts";
import {
  addUtcMonths,
  centsFromValue,
  monthlyPeriodEnd,
  paypalBillingPlanId,
  paypalPlan,
} from "../_shared/paypal-plans.ts";
import { paypalConfigured, paypalRequest } from "../_shared/paypal-api.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface PayPalEvent {
  id?: string;
  event_type?: string;
  resource?: Record<string, any>;
}

interface PayPalSubscriptionInfo {
  id?: string;
  status?: string;
  plan_id?: string;
  custom_id?: string;
  billing_info?: {
    next_billing_time?: string;
    last_payment?: { amount?: { value?: string; currency_code?: string } };
  };
}

function linksOf(resource: Record<string, any> | undefined): Array<Record<string, any>> {
  return Array.isArray(resource?.links) ? resource!.links : [];
}

/** The capture id a refund/reversal points back to, via its `up` link. */
function captureIdFromLinks(resource: Record<string, any> | undefined): string | null {
  for (const link of linksOf(resource)) {
    const match = String(link?.href ?? "").match(/\/v2\/payments\/captures\/([^/?#]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

/** Sale id a subscription refund/reversal points back to. */
function saleIdFromResource(resource: Record<string, any> | undefined): string | null {
  if (typeof resource?.sale_id === "string" && resource.sale_id) return resource.sale_id;
  for (const link of linksOf(resource)) {
    const href = String(link?.href ?? "");
    const sale = href.match(/\/v1\/payments\/sale\/([^/?#]+)/);
    if (sale) return decodeURIComponent(sale[1]);
    const capture = href.match(/\/v2\/payments\/captures\/([^/?#]+)/);
    if (capture) return decodeURIComponent(capture[1]);
  }
  return null;
}

async function getSubscription(id: string): Promise<PayPalSubscriptionInfo | null> {
  try {
    const res = await paypalRequest(`/v1/billing/subscriptions/${encodeURIComponent(id)}`, {
      method: "GET",
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.error("[paypal-webhook] subscription lookup failed:", id, e instanceof Error ? e.message : e);
    return null;
  }
}

async function cancelPayPalSubscription(id: string): Promise<boolean> {
  try {
    const res = await paypalRequest(`/v1/billing/subscriptions/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason: "Payment refunded or reversed" }),
    });
    return res.ok || res.status === 422;
  } catch (e) {
    console.error("[paypal-webhook] subscription cancel failed:", id, e instanceof Error ? e.message : e);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (!paypalConfigured()) return json({ error: "Webhook not configured" }, 500);

  const webhookId = Deno.env.get("PAYPAL_WEBHOOK_ID") ?? "";
  if (!webhookId) return json({ error: "Webhook id not configured" }, 500);

  const rawBody = await req.text();
  let evt: PayPalEvent;
  try {
    evt = JSON.parse(rawBody);
  } catch {
    return json({ error: "Bad payload" }, 400);
  }

  // ---- 1. verify the delivery with PayPal --------------------------------
  let verified = false;
  try {
    const res = await paypalRequest("/v1/notifications/verify-webhook-signature", {
      method: "POST",
      body: JSON.stringify({
        auth_algo: req.headers.get("paypal-auth-algo") ?? "",
        cert_url: req.headers.get("paypal-cert-url") ?? "",
        transmission_id: req.headers.get("paypal-transmission-id") ?? "",
        transmission_sig: req.headers.get("paypal-transmission-sig") ?? "",
        transmission_time: req.headers.get("paypal-transmission-time") ?? "",
        webhook_id: webhookId,
        webhook_event: evt,
      }),
    });
    if (res.ok) {
      const body = await res.json();
      verified = body?.verification_status === "SUCCESS";
    } else {
      console.error("[paypal-webhook] verify failed:", res.status, (await res.text()).slice(0, 200));
    }
  } catch (e) {
    console.error("[paypal-webhook] verify threw:", e instanceof Error ? e.message : e);
  }
  if (!verified) {
    console.error("[paypal-webhook] signature verification failed", evt?.id, evt?.event_type);
    return json({ error: "Invalid signature" }, 401);
  }

  const event = evt.event_type ?? "";
  const resource = evt.resource ?? {};
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const audit = (userId: string | null, ev: string, payload: Record<string, unknown>) =>
    insertAudit(supabase as any, { user_id: userId, event: ev, payload });

  // ======================================================================
  // SUBSCRIPTION BILLING (monthly plans)
  // ======================================================================

  // ---- PAYMENT.SALE.COMPLETED -> settle payment + grant/extend month ----
  if (event === "PAYMENT.SALE.COMPLETED") {
    const saleId = typeof resource?.id === "string" ? resource.id : null;
    const subId = typeof resource?.billing_agreement_id === "string"
      ? resource.billing_agreement_id
      : null;
    if (!saleId || !subId) return json({ ok: true, ignored: true, reason: "missing_ids" });

    // Duplicate sale delivery?
    const { data: existingSale } = await supabase
      .from("payments")
      .select("id, status")
      .eq("provider", "paypal")
      .eq("provider_payment_id", saleId)
      .maybeSingle();
    if (existingSale?.status === "paid") return json({ ok: true, duplicate: true });
    if (existingSale?.status === "refunded") {
      return json({ ok: true, ignored: true, reason: "already_refunded" });
    }

    // Trust anchor: the subscription row we created server-side.
    const { data: subRow } = await supabase
      .from("payments")
      .select("*")
      .eq("provider", "paypal")
      .eq("provider_order_id", subId)
      .maybeSingle();
    if (!subRow) {
      console.error("[paypal-webhook] no subscription row for sale", saleId, subId);
      return json({ ok: true, ignored: true, reason: "no_attributable_subscription" });
    }
    if (subRow.status === "refunded") {
      return json({ ok: true, ignored: true, reason: "already_refunded" });
    }

    const plan = paypalPlan(subRow.plan);
    if (!plan) {
      console.error("[paypal-webhook] subscription row has unknown plan", subRow.id, subRow.plan);
      return json({ ok: true, ignored: true, reason: "unknown_plan" });
    }

    const rawAmount = resource?.amount?.total ?? resource?.amount?.value;
    const rawCurrency = resource?.amount?.currency ?? resource?.amount?.currency_code;
    const saleCents = centsFromValue(rawAmount);
    if (
      saleCents !== null &&
      (saleCents !== Number(subRow.amount_cents) || (rawCurrency && rawCurrency !== subRow.currency))
    ) {
      console.error(
        "[paypal-webhook] sale amount mismatch",
        subRow.id,
        rawAmount,
        rawCurrency,
        subRow.amount_cents,
        subRow.currency,
      );
      return json({ ok: true, ignored: true, reason: "amount_mismatch" });
    }

    const userId = String(subRow.user_id);
    const sub = await getSubscription(subId);
    if (sub?.plan_id && sub.plan_id !== paypalBillingPlanId(plan)) {
      console.error("[paypal-webhook] subscription plan mismatch", subId, sub.plan_id);
      return json({ ok: true, ignored: true, reason: "plan_mismatch" });
    }
    if (sub?.custom_id && sub.custom_id !== userId) {
      console.error("[paypal-webhook] subscription owner mismatch", subId);
      return json({ ok: true, ignored: true, reason: "owner_mismatch" });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("plan, plan_expires_at, paypal_subscription_id")
      .eq("id", userId)
      .maybeSingle();

    // PayPal's next_billing_time is authoritative; if the lookup failed,
    // extend from the existing paid expiry for renewals (never shorten it).
    let periodEnd = monthlyPeriodEnd(sub?.billing_info?.next_billing_time, new Date());
    if (!sub?.billing_info?.next_billing_time) {
      const existingMs = profile?.plan_expires_at
        ? new Date(profile.plan_expires_at).getTime()
        : NaN;
      if (Number.isFinite(existingMs) && existingMs > Date.now()) {
        periodEnd = addUtcMonths(new Date(existingMs), 1).toISOString();
      }
    }

    const subStatus = String(sub?.status ?? "").toUpperCase();
    const subStillActive = !subStatus || subStatus === "ACTIVE" || subStatus === "APPROVED" ||
      subStatus === "APPROVAL_PENDING";
    const paidAt = new Date().toISOString();
    const initialSettlement = subRow.provider_payment_id === null;
    const alreadyGrantedByReturn = initialSettlement && subRow.status === "paid";

    // Grant first (idempotent on periodEnd), then record the sale — a retry
    // after a transient payment-update failure can safely re-apply the same
    // period without double-extending.
    if (!alreadyGrantedByReturn) {
      const profilePatch: Record<string, unknown> = {
        plan: plan.id,
        plan_expires_at: periodEnd,
      };
      if (subStillActive) profilePatch.paypal_subscription_id = subId;
      const { error: profErr } = await supabase.from("profiles").update(profilePatch).eq("id", userId);
      if (profErr) {
        console.error("[paypal-webhook] profile grant failed:", profErr.message);
        return json({ error: "db" }, 500);
      }
    } else if (subStillActive && profile?.paypal_subscription_id !== subId) {
      await supabase.from("profiles").update({ paypal_subscription_id: subId }).eq("id", userId);
    }

    let recordedPaymentId: string | null = subRow.id;
    let renewal = false;
    if (initialSettlement) {
      const { error: payErr } = await supabase
        .from("payments")
        .update({
          status: "paid",
          provider_payment_id: saleId,
          method: "paypal",
          paid_at: subRow.paid_at ?? paidAt,
          failure_reason: null,
        })
        .eq("id", subRow.id)
        .is("provider_payment_id", null);
      if (payErr) {
        if (String(payErr.message ?? "").includes("duplicate key")) {
          return json({ ok: true, duplicate: true });
        }
        console.error("[paypal-webhook] initial payment update failed:", payErr.message);
        return json({ error: "db" }, 500);
      }
    } else {
      renewal = true;
      const { data: inserted, error: insErr } = await supabase.from("payments").insert({
        user_id: userId,
        provider: "paypal",
        provider_order_id: saleId,
        provider_payment_id: saleId,
        plan: plan.id,
        amount_cents: subRow.amount_cents,
        currency: subRow.currency,
        status: "paid",
        source: "subscription_renewal",
        method: "paypal",
        paid_at: paidAt,
        notes: {
          email: subRow.notes?.email ?? null,
          paypal_env: subRow.notes?.paypal_env ?? null,
          paypal_subscription_id: subId,
          sale_id: saleId,
        },
      }).select("id").maybeSingle();
      if (insErr) {
        if (String(insErr.message ?? "").includes("duplicate key")) {
          return json({ ok: true, duplicate: true });
        }
        console.error("[paypal-webhook] renewal payment insert failed:", insErr.message);
        return json({ error: "db" }, 500);
      }
      recordedPaymentId = inserted?.id ?? null;
    }

    if (alreadyGrantedByReturn) {
      await audit(userId, "billing.subscription_sale_recorded", {
        plan: plan.id,
        provider: "paypal",
        subscription_id: subId,
        sale_id: saleId,
      });
      return json({ ok: true, linked: true, subscription_id: subId, sale_id: saleId });
    }

    await supabase.from("billing_events").insert({
      user_id: userId,
      payment_id: recordedPaymentId,
      event: "payment.captured",
      plan: plan.id,
      amount_cents: subRow.amount_cents,
      currency: subRow.currency,
      payload: {
        provider: "paypal",
        paypal_sale_id: saleId,
        paypal_subscription_id: subId,
        renewal,
        next_billing_time: sub?.billing_info?.next_billing_time ?? null,
        payer_email: resource?.payer?.email_address ?? subRow.notes?.email ?? null,
        payer_id: resource?.payer?.payer_id ?? null,
      },
    });
    await audit(userId, "billing.plan_granted", {
      plan: plan.id,
      provider: "paypal",
      subscription_id: subId,
      sale_id: saleId,
      renewal,
      period_end: periodEnd,
    });
    return json({ ok: true, plan: plan.id, subscription_id: subId, renewal });
  }

  // ---- PAYMENT.SALE.DENIED -> record failed charge, never grant ---------
  if (event === "PAYMENT.SALE.DENIED") {
    const saleId = typeof resource?.id === "string" ? resource.id : null;
    const subId = typeof resource?.billing_agreement_id === "string"
      ? resource.billing_agreement_id
      : null;
    if (!subId) return json({ ok: true, ignored: true, reason: "missing_ids" });
    const { data: subRow } = await supabase
      .from("payments")
      .select("*")
      .eq("provider", "paypal")
      .eq("provider_order_id", subId)
      .maybeSingle();
    if (!subRow) return json({ ok: true, ignored: true, reason: "no_attributable_subscription" });
    const userId = String(subRow.user_id);
    if (subRow.status === "created") {
      await supabase.from("payments").update({
        status: "failed",
        failure_reason: String(resource?.reason_code ?? resource?.state ?? "sale_denied").slice(0, 200),
      }).eq("id", subRow.id).eq("status", "created");
    }
    await supabase.from("billing_events").insert({
      user_id: userId,
      payment_id: subRow.id,
      event: "payment.failed",
      plan: subRow.plan,
      amount_cents: subRow.amount_cents,
      currency: subRow.currency,
      payload: {
        provider: "paypal",
        paypal_sale_id: saleId,
        paypal_subscription_id: subId,
        reason: resource?.reason_code ?? null,
      },
    });
    await audit(userId, "billing.payment_failed", {
      provider: "paypal",
      subscription_id: subId,
      sale_id: saleId,
    });
    return json({ ok: true });
  }

  // ---- PAYMENT.SALE.REFUNDED / REVERSED -> refund handling --------------
  if (event === "PAYMENT.SALE.REFUNDED" || event === "PAYMENT.SALE.REVERSED") {
    const saleId = event === "PAYMENT.SALE.REVERSED"
      ? (saleIdFromResource(resource) ?? (typeof resource?.id === "string" ? resource.id : null))
      : saleIdFromResource(resource);
    if (!saleId) return json({ ok: true, ignored: true, reason: "no_sale_id" });
    const { data: target } = await supabase
      .from("payments")
      .select("*")
      .eq("provider", "paypal")
      .eq("provider_payment_id", saleId)
      .maybeSingle();
    if (!target) {
      console.error("[paypal-webhook] refund for unknown sale", saleId, event);
      return json({ ok: true, ignored: true, reason: "no_attributable_payment" });
    }
    if (target.status === "refunded") return json({ ok: true, duplicate: true });
    const userId = String(target.user_id);

    // Is this the most recent paid charge? Refunding an older month should
    // not cancel a still-active later subscription.
    const { data: latestPaid } = await supabase
      .from("payments")
      .select("id")
      .eq("user_id", userId)
      .eq("status", "paid")
      .order("paid_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const isLatest = !latestPaid || latestPaid.id === target.id;

    const { data: profile } = await supabase
      .from("profiles")
      .select("plan, plan_expires_at, paypal_subscription_id")
      .eq("id", userId)
      .maybeSingle();
    const subId = typeof target.notes?.paypal_subscription_id === "string"
      ? target.notes.paypal_subscription_id
      : (typeof target.source === "string" && target.source === "subscription" ? target.provider_order_id : null);

    if (isLatest) {
      const activeSub = profile?.paypal_subscription_id ?? subId;
      if (activeSub) {
        const canceled = await cancelPayPalSubscription(String(activeSub));
        if (!canceled) {
          // Let PayPal retry; do not keep an auto-renewing subscription alive
          // after its payment was refunded.
          return json({ error: "cancel_failed" }, 500);
        }
      }
      const { error: profErr } = await supabase.from("profiles").update({
        plan: "free",
        plan_expires_at: null,
        paypal_subscription_id: null,
      }).eq("id", userId);
      if (profErr) {
        console.error("[paypal-webhook] refund profile update failed:", profErr.message);
        return json({ error: "db" }, 500);
      }
    }

    await supabase.from("payments").update({ status: "refunded" }).eq("id", target.id);
    await supabase.from("billing_events").insert({
      user_id: userId,
      payment_id: target.id,
      event: "refund.processed",
      plan: isLatest ? "free" : (target.plan ?? null),
      amount_cents: target.amount_cents,
      currency: target.currency,
      payload: {
        provider: "paypal",
        paypal_sale_id: saleId,
        paypal_refund_id: resource?.id ?? null,
        kind: event,
        active_plan_downgraded: isLatest,
      },
    });
    await audit(userId, isLatest ? "billing.plan_revoked" : "billing.payment_refunded", {
      reason: "refund",
      provider: "paypal",
      plan_before: target.plan,
      sale_id: saleId,
      refund_id: resource?.id ?? null,
      active_plan_downgraded: isLatest,
    });
    return json({ ok: true, downgraded: isLatest });
  }

  // ---- BILLING.SUBSCRIPTION.* lifecycle ---------------------------------
  if (event.startsWith("BILLING.SUBSCRIPTION.")) {
    const subId = typeof resource?.id === "string" ? resource.id : null;
    if (!subId) return json({ ok: true, ignored: true, reason: "missing_subscription_id" });

    const { data: subRow } = await supabase
      .from("payments")
      .select("id, user_id, plan")
      .eq("provider", "paypal")
      .eq("provider_order_id", subId)
      .maybeSingle();
    let userId: string | null = subRow?.user_id ? String(subRow.user_id) : null;
    let profile: Record<string, any> | null = null;
    if (userId) {
      const { data } = await supabase
        .from("profiles")
        .select("plan, plan_expires_at, paypal_subscription_id")
        .eq("id", userId)
        .maybeSingle();
      profile = data ?? null;
    } else {
      const { data } = await supabase
        .from("profiles")
        .select("id, plan, plan_expires_at, paypal_subscription_id")
        .eq("paypal_subscription_id", subId)
        .maybeSingle();
      if (data) {
        userId = String(data.id);
        profile = data;
      }
    }
    if (!userId) {
      console.error("[paypal-webhook] lifecycle event with no attributable user", event, subId);
      return json({ ok: true, ignored: true, reason: "no_attributable_subscription" });
    }

    if (event === "BILLING.SUBSCRIPTION.ACTIVATED") {
      if (profile && (!profile.paypal_subscription_id || profile.paypal_subscription_id === subId)) {
        await supabase.from("profiles").update({ paypal_subscription_id: subId }).eq("id", userId);
      }
      await supabase.from("billing_events").insert({
        user_id: userId,
        payment_id: subRow?.id ?? null,
        event: "subscription.activated",
        plan: subRow?.plan ?? null,
        amount_cents: null,
        currency: null,
        payload: { provider: "paypal", paypal_subscription_id: subId },
      });
      await audit(userId, "billing.subscription_activated", {
        provider: "paypal",
        subscription_id: subId,
      });
      return json({ ok: true, activated: true });
    }

    if (event === "BILLING.SUBSCRIPTION.CANCELLED") {
      if (profile?.paypal_subscription_id === subId) {
        await supabase.from("profiles").update({ paypal_subscription_id: null }).eq("id", userId);
      }
      await supabase.from("billing_events").insert({
        user_id: userId,
        payment_id: subRow?.id ?? null,
        event: "subscription.cancelled",
        plan: subRow?.plan ?? null,
        amount_cents: null,
        currency: null,
        payload: {
          provider: "paypal",
          paypal_subscription_id: subId,
          canceled_by: "paypal",
          access_until: profile?.plan_expires_at ?? null,
        },
      });
      await audit(userId, "billing.subscription_cancelled", {
        provider: "paypal",
        subscription_id: subId,
        access_until: profile?.plan_expires_at ?? null,
      });
      return json({ ok: true, cancelled: true });
    }

    if (event === "BILLING.SUBSCRIPTION.EXPIRED") {
      const now = Date.now();
      const expiryMs = profile?.plan_expires_at
        ? new Date(profile.plan_expires_at).getTime()
        : NaN;
      const sameSub = profile?.paypal_subscription_id === subId ||
        profile?.paypal_subscription_id === null;
      const patch: Record<string, unknown> = {};
      if (profile?.paypal_subscription_id === subId) patch.paypal_subscription_id = null;
      if (
        sameSub &&
        (!Number.isFinite(expiryMs) || expiryMs <= now + 5 * 60 * 1000)
      ) {
        patch.plan = "free";
        patch.plan_expires_at = null;
        patch.paypal_subscription_id = null;
      }
      if (Object.keys(patch).length) {
        await supabase.from("profiles").update(patch).eq("id", userId);
      }
      await supabase.from("billing_events").insert({
        user_id: userId,
        payment_id: subRow?.id ?? null,
        event: "subscription.expired",
        plan: patch.plan === "free" ? "free" : (profile?.plan ?? null),
        amount_cents: null,
        currency: null,
        payload: { provider: "paypal", paypal_subscription_id: subId },
      });
      await audit(userId, "billing.subscription_expired", {
        provider: "paypal",
        subscription_id: subId,
        downgraded: patch.plan === "free",
      });
      return json({ ok: true, expired: true });
    }

    if (
      event === "BILLING.SUBSCRIPTION.SUSPENDED" ||
      event === "BILLING.SUBSCRIPTION.PAYMENT.FAILED"
    ) {
      await supabase.from("billing_events").insert({
        user_id: userId,
        payment_id: subRow?.id ?? null,
        event: event === "BILLING.SUBSCRIPTION.PAYMENT.FAILED"
          ? "subscription.payment_failed"
          : "subscription.suspended",
        plan: subRow?.plan ?? null,
        amount_cents: null,
        currency: null,
        payload: { provider: "paypal", paypal_subscription_id: subId },
      });
      await audit(userId, "billing.subscription_issue", {
        provider: "paypal",
        subscription_id: subId,
        event,
      });
      return json({ ok: true, recorded: true });
    }

    return json({ ok: true, ignored: event });
  }

  // ======================================================================
  // LEGACY ORDERS v2 CAPTURES (in-flight one-time orders created pre-monthly)
  // ======================================================================

  const orderId = resource?.supplementary_data?.related_ids?.order_id ?? null;
  let payment: Record<string, any> | null = null;

  if (orderId) {
    const { data } = await supabase
      .from("payments")
      .select("*")
      .eq("provider", "paypal")
      .eq("provider_order_id", orderId)
      .maybeSingle();
    payment = data ?? null;
  }

  if (!payment) {
    const captureId = event === "PAYMENT.CAPTURE.REVERSED"
      ? resource?.id
      : captureIdFromLinks(resource) ?? resource?.id;
    if (captureId) {
      const { data } = await supabase
        .from("payments")
        .select("*")
        .eq("provider", "paypal")
        .eq("provider_payment_id", captureId)
        .maybeSingle();
      payment = data ?? null;
    }
  }

  if (!payment) {
    console.error("[paypal-webhook] no payments row for event", event, orderId, resource?.id);
    return json({ ok: true, ignored: true, reason: "no_attributable_payment" });
  }

  const userId: string = payment.user_id;

  // ---- capture completed -> grant one month -----------------------------
  if (event === "PAYMENT.CAPTURE.COMPLETED") {
    const captureId = resource?.id ?? null;

    if (payment.status === "paid") {
      return json({ ok: true, duplicate: true, order_id: orderId });
    }
    if (payment.status === "refunded") {
      return json({ ok: true, ignored: true, reason: "already_refunded" });
    }

    const plan = paypalPlan(payment.plan);
    if (!plan) {
      console.error("[paypal-webhook] stored row has unknown plan", payment.id, payment.plan);
      return json({ ok: true, ignored: true, reason: "unknown_plan" });
    }

    const rawValue = resource?.amount?.value ?? resource?.amount?.total;
    const rawCurrency = String(resource?.amount?.currency_code ?? resource?.amount?.currency ?? "");
    const capturedCents = centsFromValue(rawValue);
    if (
      capturedCents === null ||
      capturedCents !== Number(payment.amount_cents) ||
      (rawCurrency && rawCurrency !== payment.currency)
    ) {
      console.error(
        "[paypal-webhook] amount mismatch",
        payment.id,
        rawValue,
        rawCurrency,
        payment.amount_cents,
        payment.currency,
      );
      return json({ ok: true, ignored: true, reason: "amount_mismatch" });
    }

    const periodEnd = addUtcMonths(new Date(), 1).toISOString();
    const { error: profErr } = await supabase.from("profiles").update({
      plan: plan.id,
      plan_expires_at: periodEnd,
    }).eq("id", userId);
    if (profErr) {
      console.error("[paypal-webhook] legacy plan grant failed:", profErr.message);
      return json({ error: "db" }, 500);
    }

    const { error: payErr } = await supabase.from("payments").update({
      status: "paid",
      provider_payment_id: captureId,
      method: "paypal",
      paid_at: new Date().toISOString(),
    }).eq("id", payment.id);

    if (payErr) {
      if (String(payErr.message ?? "").includes("duplicate key")) {
        return json({ ok: true, duplicate: true });
      }
      console.error("[paypal-webhook] payments update failed:", payErr.message);
      return json({ error: "db" }, 500);
    }

    await supabase.from("billing_events").insert({
      user_id: userId,
      payment_id: payment.id,
      event: "payment.captured",
      plan: plan.id,
      amount_cents: payment.amount_cents,
      currency: payment.currency,
      payload: {
        provider: "paypal",
        paypal_capture_id: captureId,
        paypal_order_id: orderId,
        legacy_one_time_month: true,
        payer_country: resource?.payer?.address?.country_code ?? null,
        payer_email: resource?.payer?.email_address ?? null,
        payer_id: resource?.payer?.payer_id ?? null,
      },
    });
    await audit(userId, "billing.plan_granted", {
      plan: plan.id,
      provider: "paypal",
      capture_id: captureId,
      period_end: periodEnd,
    });
    return json({ ok: true, plan: plan.id, order_id: orderId });
  }

  // ---- capture denied -> record, never grant ----------------------------
  if (event === "PAYMENT.CAPTURE.DENIED") {
    await supabase.from("payments").update({
      status: "failed",
      failure_reason: String(resource?.status_details?.reason ?? "capture_denied").slice(0, 200),
    }).eq("id", payment.id);
    await supabase.from("billing_events").insert({
      user_id: userId,
      payment_id: payment.id,
      event: "payment.failed",
      plan: payment.plan,
      amount_cents: payment.amount_cents,
      payload: { provider: "paypal", reason: resource?.status_details?.reason ?? null },
    });
    await audit(userId, "billing.payment_failed", {
      provider: "paypal",
      reason: resource?.status_details?.reason ?? null,
    });
    return json({ ok: true });
  }

  // ---- capture refund / reversal -> drop to free (if no active sub) -----
  if (event === "PAYMENT.CAPTURE.REFUNDED" || event === "PAYMENT.CAPTURE.REVERSED") {
    if (payment.status !== "refunded") {
      const { data: prof } = await supabase
        .from("profiles")
        .select("paypal_subscription_id")
        .eq("id", userId)
        .maybeSingle();
      const hasActiveSub = Boolean(prof?.paypal_subscription_id);
      await supabase.from("payments").update({ status: "refunded" }).eq("id", payment.id);
      if (!hasActiveSub) {
        await supabase.from("profiles").update({ plan: "free", plan_expires_at: null }).eq("id", userId);
      }
      await supabase.from("billing_events").insert({
        user_id: userId,
        payment_id: payment.id,
        event: "refund.processed",
        plan: hasActiveSub ? null : "free",
        amount_cents: payment.amount_cents,
        currency: payment.currency,
        payload: {
          provider: "paypal",
          paypal_refund_id: resource?.id ?? null,
          kind: event,
          active_plan_downgraded: !hasActiveSub,
        },
      });
      await audit(userId, "billing.plan_revoked", {
        reason: "refund",
        provider: "paypal",
        plan_before: payment.plan,
        refund_id: resource?.id ?? null,
        downgraded: !hasActiveSub,
      });
    }
    return json({ ok: true, downgraded: true });
  }

  return json({ ok: true, ignored: event });
});
