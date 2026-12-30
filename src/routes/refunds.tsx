import { createFileRoute, Link } from "@tanstack/react-router";
import { EnOnlyNotice } from "@/components/EnOnlyNotice";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { Undo2, ShieldCheck, Clock } from "lucide-react";

export const Route = createFileRoute("/refunds")({
  head: () => ({
    meta: [
      { title: "Return & Refund Policy — 14-Day Money-Back | OutshipAi" },
      {
        name: "description",
        content:
          "If you're not happy, you get your money back. 14-day money-back guarantee on your first payment — and if you ever find a genuine flaw, tell us and we'll fix it.",
      },
    ],
  }),
  component: RefundsPage,
});

function RefundsPage() {
  return (
    <div className="min-h-screen bg-background">
        <EnOnlyNotice />
      <SiteHeader />

      <section className="mx-auto max-w-2xl px-4 pb-10 pt-8 text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-primary shadow-glow">
          <Undo2 className="h-8 w-8 text-primary-foreground" />
        </div>
        <h1 className="font-display text-4xl font-black tracking-tight sm:text-5xl">Return &amp; Refund Policy</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">
          Short version: if you're not happy, you get your money back. Here are the exact terms.
        </p>
      </section>

      <section className="mx-auto max-w-2xl space-y-4 px-4 pb-20">
        <div className="rounded-2xl border border-success/30 bg-success/5 p-6">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 text-success" />
            <h2 className="text-xl font-semibold">14-day money-back guarantee</h2>
          </div>
          <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">
            Every paid plan includes a full refund within <strong>14 calendar days of your first payment</strong> —
            no forms, no phone calls, no arguing. One email is enough, and we process it in full. It
            covers your first purchase, on an account in good standing (not suspended for spam or abuse).
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-card">
          <h2 className="text-xl font-semibold">Found a real flaw? Tell us and we will fix it</h2>
          <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">
            If you find something genuinely broken or misdescribed — a feature that doesn't work as
            described, a limit we didn't list — tell us{" "}
            <strong>at any time, with no time limit</strong>. We confirm it and fix it as soon as we
            can, and we will say publicly when we got something wrong.
          </p>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground">
            This is separate from the 14-day money-back guarantee above. It does not replace it, and
            it does not take away any right you already have under consumer law.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-card">
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold">Timelines &amp; process</h2>
          </div>
          <ul className="mt-3 space-y-2.5 text-base text-muted-foreground">
            <li>• <strong>Request:</strong> email <a href="mailto:outshipai@gmail.com?subject=Refund%20request" className="text-primary underline underline-offset-4">outshipai@gmail.com</a> with the subject "Refund request"</li>
            <li>• <strong>Response:</strong> a person confirms, usually within 24 hours</li>
            <li>• <strong>Processing:</strong> refunds are issued to your original payment method within 5–10 business days </li>
            <li>• <strong>Your data:</strong> a processed refund sets your account back to the free plan immediately; you can export or delete your data anytime</li>
          </ul>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-card">
          <h2 className="text-xl font-semibold">Cancel anytime</h2>
          <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">
            Every paid plan is a <strong>monthly subscription billed in USD</strong>. You can cancel
            anytime from Billing — future renewals stop, and your plan stays active until the end of
            the paid month. A processed refund sets your account back to the free plan and is issued
            to your original payment method.
          </p>
        </div>

        <p className="pt-2 text-center text-sm text-muted-foreground">
          This policy is part of our{" "}
          <Link to="/terms" className="underline hover:text-foreground">Terms of Service</Link> and our{" "}
          <Link to="/honesty" className="underline hover:text-foreground">Honesty Charter</Link>.
        </p>
      </section>
      <SiteFooter />
    </div>
  );
}
