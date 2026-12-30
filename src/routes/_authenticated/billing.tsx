import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, Loader2, XCircle } from "lucide-react";
import { effectivePlan, planSummary, type PlanId } from "@/lib/plan-limits";

/**
 * Paid checkout is gated twice: the server's PAYPAL_CHECKOUT_ENABLED secret
 * and the presence of a PayPal client id. Both are read from the
 * `paypal-config` function at runtime, so switching sandbox -> live never
 * needs a frontend rebuild or a Vercel environment variable.
 */
interface PayPalConfig {
  enabled: boolean;
  clientId: string;
  env: "sandbox" | "live";
}

const SHARED_FEATURES = [
  "AI emails written from each business's public page",
  "Sends from your own connected Gmail",
  "Follow-ups on day 3, 7 and 14, then a 6-month re-touch",
  "Reply detection and draft answers",
  "A/B subject testing",
  "Arabic and English writing",
  "CSV import & export",
];

const PLANS = [
  {
    id: "starter",
    name: "Starter",
    price: 37,
    badge: null,
    features: [
      "50 emails per day",
      "250 leads",
      "1 campaign at a time",
      ...SHARED_FEATURES,
      "Email support",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    price: 79,
    badge: null,
    features: [
      "Everything in Starter",
      "200 emails per day",
      "1,000 leads",
      "5 campaigns at a time",
    ],
  },
  {
    id: "agency",
    name: "Agency",
    price: 149,
    badge: null,
    features: [
      "Everything in Growth",
      "500 emails per day",
      "5,000 leads",
      "Unlimited campaigns",
    ],
  },
];

/**
 * supabase-js collapses a non-2xx edge-function response into a generic
 * message. Our functions return a helpful `error` string, so pull it out of
 * the response body before falling back.
 */
async function invokeJson<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    let message = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        const parsed = await ctx.json();
        if (parsed?.error) message = String(parsed.error);
      }
    } catch {
      // Keep the generic message when the body is not JSON.
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

function BillingPage() {
  const [plan, setPlan] = useState<PlanId>("free");
  const [planExpiresAt, setPlanExpiresAt] = useState<string | null>(null);
  const [subscriptionId, setSubscriptionId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [paypalConfig, setPaypalConfig] = useState<PayPalConfig | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const returnedCheckout = useRef<string | null>(null);
  const [payments, setPayments] = useState<
    Array<{
      id: string;
      plan: string;
      amount_cents: number;
      currency: string;
      status: string;
      created_at: string;
    }>
  >([]);

  const loadProfile = useCallback(async (uid: string) => {
    const { data: p } = await supabase
      .from("profiles")
      .select("plan, plan_expires_at, paypal_subscription_id, referral_reward_plan, referral_reward_until")
      .eq("id", uid)
      .single();
    if (!p) return;
    setPlan(effectivePlan(p));
    setPlanExpiresAt(p.plan_expires_at ?? null);
    setSubscriptionId(p.paypal_subscription_id ?? null);
  }, []);

  const loadPayments = useCallback(async (uid: string) => {
    const { data: rows } = await supabase
      .from("payments")
      .select("id, plan, amount_cents, currency, status, created_at")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(24);
    setPayments(rows ?? []);
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      setUserId(data.user.id);
      await loadProfile(data.user.id);
      await loadPayments(data.user.id);
    });
  }, [loadProfile, loadPayments]);

  // The server owns the environment and the public client id. If this call
  // fails we stay closed rather than guess.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const cfg = await invokeJson<{ enabled?: boolean; client_id?: string; env?: string }>(
          "paypal-config",
          {},
        );
        if (cancelled) return;
        setPaypalConfig({
          enabled: Boolean(cfg.enabled),
          clientId: String(cfg.client_id ?? ""),
          env: cfg.env === "live" ? "live" : "sandbox",
        });
      } catch (e) {
        if (!cancelled) console.error("[billing] paypal config failed:", e);
      } finally {
        if (!cancelled) setConfigLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const checkoutReady = Boolean(paypalConfig?.enabled && paypalConfig.clientId);

  /**
   * Ask the server for an order, then hand the whole page to PayPal's own
   * hosted checkout. No SDK, no iframe and no popup: the PayPal Smart Button
   * iframe fails to hydrate on some browsers and left customers staring at a
   * blank window, so the redirect is the reliable path.
   */
  const startCheckout = useCallback(
    async (planId: string) => {
      if (!userId) {
        toast.error("Please sign in first.");
        return;
      }
      setPaying(planId);
      try {
        const data = await invokeJson<{ approve_url?: string }>("paypal-create-order", {
          plan: planId,
          idempotency_key: `${userId}:${planId}:${Math.floor(Date.now() / 60000)}`,
        });
        if (!data?.approve_url) throw new Error("Could not start checkout");
        window.location.assign(data.approve_url);
      } catch (e) {
        setPaying(null);
        toast.error(e instanceof Error ? e.message : "Checkout failed");
      }
    },
    [userId],
  );

  /** Confirm the subscription server-side. The webhook is the durable record; this is the UX. */
  const completeCheckout = useCallback(
    async (subscriptionId: string) => {
      setPaying("return");
      try {
        const data = await invokeJson<{
          ok?: boolean;
          plan?: string;
          plan_expires_at?: string | null;
        }>("paypal-capture-order", { subscription_id: subscriptionId });
        if (!data?.ok) throw new Error("Subscription could not be confirmed");
        if (data.plan) setPlan(data.plan as PlanId);
        setPlanExpiresAt(data.plan_expires_at ?? null);
        const name = PLANS.find((p) => p.id === data.plan)?.name ?? "paid";
        toast.success(`You're on the ${name} plan. Welcome aboard!`);
        if (userId) {
          await loadProfile(userId);
          await loadPayments(userId);
        }
      } catch (e) {
        toast.error(
          e instanceof Error
            ? e.message
            : "Subscription could not be confirmed. Contact support if you were charged.",
        );
      } finally {
        setPaying(null);
      }
    },
    [userId, loadProfile, loadPayments],
  );

  const cancelSubscription = useCallback(async () => {
    if (!userId || canceling) return;
    const ok = window.confirm(
      "Cancel your monthly subscription? Future renewals stop and your plan stays active until the end of the paid month.",
    );
    if (!ok) return;
    setCanceling(true);
    try {
      const data = await invokeJson<{ ok?: boolean }>("paypal-cancel-subscription", {});
      if (!data?.ok) throw new Error("Subscription could not be canceled");
      toast.success("Subscription canceled. Your plan stays active until the end of the paid month.");
      await loadProfile(userId);
      await loadPayments(userId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel the subscription. Please try again.");
    } finally {
      setCanceling(false);
    }
  }, [userId, canceling, loadProfile, loadPayments]);

  // PayPal Subscriptions returns the buyer to
  // /billing?paypal=return&subscription_id=<id>&ba_token=...&token=<id>.
  // Confirm the subscription (idempotent), then strip the params so a refresh
  // cannot re-post them. A canceled checkout returns with paypal=cancel.
  useEffect(() => {
    if (!userId) return;
    const params = new URLSearchParams(window.location.search);
    const paypal = params.get("paypal");
    if (paypal === "cancel") {
      params.delete("paypal");
      const qs = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
      toast("Checkout canceled. No charge was made.");
      return;
    }
    const checkoutId = params.get("subscription_id") || params.get("token");
    if (!checkoutId || returnedCheckout.current === checkoutId) return;
    returnedCheckout.current = checkoutId;
    params.delete("subscription_id");
    params.delete("token");
    params.delete("ba_token");
    params.delete("PayerID");
    params.delete("paypal");
    const qs = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    void completeCheckout(checkoutId);
  }, [userId, completeCheckout]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Simple monthly pricing. No hidden fees. Cancel anytime.
        </p>
      </div>

      {/* Current Plan */}
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="text-sm text-muted-foreground">Current plan</div>
        <div className="mt-1 flex items-center gap-3">
          <h2 className="text-2xl font-bold capitalize">{plan}</h2>
          <Badge className="bg-success/15 text-success" variant="secondary">
            Active
          </Badge>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Your plan includes {planSummary(plan)}.
        </p>
        {plan !== "free" && planExpiresAt && new Date(planExpiresAt).getTime() > Date.now() && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              {subscriptionId ? (
                <>
                  Renews monthly · next renewal{" "}
                  <strong className="text-foreground">
                    {new Date(planExpiresAt).toLocaleDateString()}
                  </strong>
                </>
              ) : (
                <>
                  Canceled · active until{" "}
                  <strong className="text-foreground">
                    {new Date(planExpiresAt).toLocaleDateString()}
                  </strong>
                </>
              )}
            </p>
            {subscriptionId && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void cancelSubscription()}
                disabled={canceling}
              >
                {canceling ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <XCircle className="mr-1.5 h-3.5 w-3.5" />
                )}
                Cancel subscription
              </Button>
            )}
          </div>
        )}
        {plan !== "free" && !planExpiresAt && !subscriptionId && (
          <p className="mt-1 text-sm text-muted-foreground">
            Active plan — no monthly renewal on this account.
          </p>
        )}
        {plan === "free" && (
          <p className="mt-1 text-sm text-muted-foreground">
            Upgrade anytime for higher sending power. Cancel anytime.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 rounded-2xl border border-border bg-card/60 px-6 py-4 text-sm text-muted-foreground">
        <span>Monthly USD price · cancel anytime</span>
        <span>Exact email caps — hard stop, never overage</span>
        <span>Prices never change based on your activity</span>
        <span>14-day money-back guarantee on your first purchase</span>
        <Link
          to="/honesty"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-primary underline underline-offset-4"
        >
          Our Honesty Charter →
        </Link>
      </div>

      {checkoutReady && paypalConfig?.env === "sandbox" && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-center text-sm text-amber-700 dark:text-amber-300">
          Test mode — PayPal sandbox is active. No real money moves.
        </div>
      )}

      {/* Pricing */}
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((p) => {
          const isCurrent = p.id === plan;
          return (
            <div
              key={p.id}
              className="rounded-lg border border-border bg-card p-4 relative flex flex-col"
            >
              {p.badge && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-xs font-bold px-3 py-1 rounded-full whitespace-nowrap">
                  {p.badge}
                </div>
              )}
              <div>
                <h3 className="text-lg font-semibold">{p.name}</h3>
                <div className="mt-2 flex items-end gap-1">
                  <span className="text-4xl font-bold">${p.price}</span>
                  <span className="text-base text-muted-foreground mb-1">USD / month</span>
                </div>
                <p className="mt-1 text-sm text-primary font-medium">
                  {planSummary(p.id as PlanId)}
                </p>
              </div>

              <ul className="mt-5 space-y-2 flex-1">
                {p.features.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Check className="h-4 w-4 text-primary shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>

              {isCurrent ? (
                <Button className="mt-6 w-full" variant="outline" disabled>
                  <Check className="mr-2 h-4 w-4" /> Current plan
                </Button>
              ) : subscriptionId ? (
                <div className="mt-6 space-y-2">
                  <Button className="mt-0 w-full" variant="outline" disabled>
                    Cancel current plan to switch
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">
                    One monthly subscription per account.
                  </p>
                </div>
              ) : !configLoaded ? (
                <Button className="mt-6 w-full" disabled>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading checkout…
                </Button>
              ) : checkoutReady ? (
                <div className="mt-6 space-y-2">
                  <Button
                    className="w-full"
                    onClick={() => void startCheckout(p.id)}
                    disabled={paying !== null}
                  >
                    {paying === p.id ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening PayPal…
                      </>
                    ) : (
                      <>
                        Subscribe — ${p.price}/month
                      </>
                    )}
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">
                    Billed monthly · cancel anytime · card or PayPal
                  </p>
                  <p className="text-center text-xs text-muted-foreground">
                    Charged in USD. Your bank may add a conversion fee.
                  </p>
                </div>
              ) : (
                <div className="mt-6 rounded-lg border border-dashed border-border px-3 py-2.5 text-center text-xs text-muted-foreground">
                  Paid checkout is temporarily closed. Start free — no card needed.
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Guarantee */}
      <div className="rounded-lg border border-border bg-card p-4 text-center">
        <p className="text-sm text-muted-foreground">
          <strong>14-day money-back guarantee</strong> on your first purchase — no forms, no reason
          needed. Paid plans are monthly subscriptions billed in USD; cancel anytime from Billing and
          your plan stays active until the end of the paid month.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Daily limits count first emails and follow-ups together. A new Gmail mailbox starts at
          15 emails a day and rises by 5 a day up to your plan's limit while bounce and
          unsubscribe rates stay low.
        </p>
      </div>

      {/* Invoice History — real payment rows (RLS scopes these to the owner) */}
      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="mb-4 text-lg font-semibold">Invoice history</h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">
                    No invoices yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="px-4 py-3">{new Date(p.created_at).toLocaleDateString()}</td>
                    <td className="px-4 py-3 capitalize">{p.plan}</td>
                    <td className="px-4 py-3">
                      {p.currency === "INR"
                        ? `₹${(p.amount_cents / 100).toLocaleString("en-IN")}`
                        : `$${(p.amount_cents / 100).toFixed(2)}`}
                    </td>
                    <td className="px-4 py-3 capitalize">
                      <span
                        className={
                          p.status === "paid"
                            ? "text-success"
                            : p.status === "failed"
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }
                      >
                        {p.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/billing")({
  head: () => ({
    meta: [{ title: "Billing — OutshipAi" }],
  }),
  component: BillingPage,
});
