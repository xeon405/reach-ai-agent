import { createFileRoute } from "@tanstack/react-router";
import { EnOnlyNotice } from "@/components/EnOnlyNotice";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service — OutshipAi" },
      {
        name: "description",
        content:
          "The terms for using OutshipAi: your account, acceptable use, sending limits, billing, and liability — in plain English.",
      },
    ],
  }),
  component: Terms,
});

function Terms() {
  return (
    <div className="min-h-screen bg-background">
      <EnOnlyNotice />
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-4xl font-bold tracking-tight">Terms of Service</h1>
        <p className="mt-2 text-base text-muted-foreground">Last updated: December 16, 2026</p>

        <div className="mt-8 space-y-8 text-base leading-relaxed">
          <section>
            <h2 className="text-xl font-semibold">1. Acceptance</h2>
            <p className="mt-2">
              By creating an account or using OutshipAi ("the Service"), you agree to these Terms.
              If you do not agree, do not use the Service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">2. The Service</h2>
            <p className="mt-2">
              OutshipAi drafts personal emails with artificial intelligence, sends them through
              your own connected Gmail account, and schedules follow-ups. Leads can be imported by
              you or collected with the built-in finder from public business listings.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">3. Your responsibilities</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>You are solely responsible for the emails sent from your account.</li>
              <li>You must comply with all applicable anti-spam laws, including the US CAN-SPAM Act: honor opt-out requests promptly, include accurate sender information, and only email recipients where you have a lawful basis.</li>
              <li>You must not use the Service to send unlawful, harassing, deceptive, or unsolicited bulk messages in violation of any law or provider terms.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold">4. AI-generated content</h2>
            <p className="mt-2">
              Emails are generated with AI, and you should review content before it is sent to real
              people. Initial emails and scheduled follow-ups include a short notice that AI helped
              write or send them, a plain-text reply opt-out, and a postal address in the footer.
              Automated AI replies sent when Autopilot replies is on include a working opt-out
              line. Every email carries a working unsubscribe path.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">5. Free trial</h2>
            <p className="mt-2">
              The free plan allows a total of 100 sent emails per account, no more than 15 in any
              single day, with no card and no expiry. One free trial is offered per person or
              business. To keep that meaningful, we ask for your business name and street address
              before your first send; both are compared against existing accounts, and your
              address is not printed in the emails you send. A country or city on its own is not
              accepted, because it cannot be checked as a business identity. A later account
              claiming an identical business name and address must confirm it controls that
              business's domain before it can send. Creating further accounts to obtain additional
              free allowances is not permitted and may result in those accounts being suspended.
              If you are the genuine business and believe a check has treated you unfairly,
              contact support and we will resolve it.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">6. Payments &amp; billing</h2>
            <p className="mt-2">
              Paid plans are monthly subscriptions billed in USD: Starter $37/month, Growth
              $79/month, Agency $149/month. Your subscription renews each month until you cancel.
              You can cancel anytime from Billing; cancellation stops future charges and your plan
              stays active until the end of the paid month. Payments are processed by PayPal. You can
              pay by card or with a PayPal account; a PayPal account is not required to pay by card,
              though PayPal may ask for a sign-in based on its own risk checks. We never see or store
              your full card details.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">7. Account termination</h2>
            <p className="mt-2">
              We may suspend or terminate accounts that violate these Terms or abuse the Service.
              You may delete your account at any time from Settings.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">8. Disclaimer</h2>
            <p className="mt-2">
              The Service is provided "as is" without warranties of any kind. We are not liable for
              lost profits, whether emails reach the inbox, or damages arising from your use of the Service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">9. Refund Policy (Right of Return)</h2>
            <p className="mt-2">Every paid plan includes a <strong>14-day money-back guarantee on your first payment</strong> — no forms and no reason needed. To request a refund, email support within 14 days of your payment and it will be processed in full on an account in good standing (not suspended for spam or abuse). Separately, if you report a genuine flaw at any time — a feature that does not work as described, or a limitation we failed to disclose — we will confirm it and fix it as soon as reasonably possible, and we will say publicly that we got it wrong. Reporting a flaw is separate from the 14-day refund window and does not affect any statutory right you may have.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">10. Honest Pricing &amp; Exact Limits</h2>
            <p className="mt-2">The price displayed for each plan is the complete monthly price — there are no hidden fees and no overage charges. Each plan states its exact daily email caps; the free plan also has a 100-email lifetime cap. The sending agent hard-stops at those limits. You can cancel your subscription anytime from Billing. We do not use artificial scarcity, fake discounts, or invented urgency in any of our marketing.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">11. Contact</h2>
            <p className="mt-2">
              For questions, support, refunds, or any concern about these Terms, contact our team
              at{" "}
              <a href="mailto:outshipai@gmail.com" className="text-primary underline underline-offset-4">
                outshipai@gmail.com
              </a>
              . We usually respond within 24 hours.
            </p>
          </section>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
