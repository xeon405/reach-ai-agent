import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * One banner, one reason. Uses send_block_reason() so the app can never disagree
 * with the database about why sending stopped — the same function the send path
 * checks, instead of a second copy of the rule in the UI.
 *
 * Nothing renders when sending is possible, so this costs one small read and
 * no visual noise for healthy accounts.
 */

type Reason =
  | "domain_required"
  | "lifetime_limit"
  | "business_identity_required"
  | "business_address_incomplete"
  | "daily_limit"
  | null;

const COPY: Record<
  Exclude<Reason, null>,
  { title: string; body: string; cta?: string; to?: string }
> = {
  domain_required: {
    title: "Sending is paused — confirm your domain",
    body: "Another account already registered your business name and address. Verify the domain your business owns to start sending again.",
    cta: "Verify domain",
    to: "/verify-domain",
  },
  business_identity_required: {
    title: "Add your business name and address",
    body: "We ask for your business name and street address once, to keep one free trial per business. It takes a minute, and it is not printed in your emails.",
    cta: "Open settings",
    to: "/settings",
  },
  business_address_incomplete: {
    title: "Your business address needs a street",
    body: "A country or city on its own is not an address. Add the street name and building number in Settings — for example 12 Market Street, Leeds — and sending resumes.",
    cta: "Open settings",
    to: "/settings",
  },
  lifetime_limit: {
    title: "You've used your free emails",
    body: "Your free allowance is spent. Upgrade and the agent keeps sending from the same Gmail — nothing you've built is lost.",
    cta: "See plans",
    to: "/billing",
  },
  daily_limit: {
    title: "Today's limit reached",
    body: "Sending resumes automatically tomorrow. We cap the daily volume to protect your Gmail reputation.",
  },
};

export function SendGate({ className = "" }: { className?: string }) {
  const [reason, setReason] = useState<Reason>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { data, error } = await supabase.rpc("send_block_reason", { p_user: u.user.id });
      if (!alive || error) return;
      const r = (data as Reason) ?? null;
      setReason(r);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!reason) return null;
  const c = COPY[reason];

  return (
    <div
      role="status"
      className={`flex flex-col gap-4 rounded-2xl border border-amber-300/70 bg-amber-50 p-4 text-base dark:border-amber-500/30 dark:bg-amber-900/15 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div>
          <div className="text-lg font-semibold leading-snug text-amber-950 dark:text-amber-100">{c.title}</div>
          <p className="mt-1 leading-relaxed text-amber-900/90 dark:text-amber-200/85">{c.body}</p>
        </div>
      </div>
      {c.cta && c.to && (
        <Button
          asChild
          className="w-full shrink-0 self-stretch border-amber-600 bg-amber-600 text-white shadow-sm hover:bg-amber-700 hover:shadow-md sm:w-auto sm:self-center [&_svg]:text-white"
        >
          <Link to={c.to}>
            {c.cta} <ArrowRight aria-hidden />
          </Link>
        </Button>
      )}
    </div>
  );
}
