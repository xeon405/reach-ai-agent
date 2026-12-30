import { createFileRoute } from "@tanstack/react-router";
import { EnOnlyNotice } from "@/components/EnOnlyNotice";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — OutshipAi" },
      {
        name: "description",
        content:
          "How OutshipAi collects, uses, and protects your data: account data, Gmail OAuth tokens, email data, and usage telemetry. We never sell your data.",
      },
    ],
  }),
  component: Privacy,
});

function Privacy() {
  return (
    <div className="min-h-screen bg-background">
      <EnOnlyNotice />
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-4xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="mt-2 text-base text-muted-foreground">Last updated: December 16, 2026</p>

        <div className="mt-8 space-y-8 text-base leading-relaxed">
          <section>
            <h2 className="text-xl font-semibold">1. What we collect</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li><strong>Account data:</strong> your name, email address, business name, business street address, and the offer details you enter.</li>
              <li><strong>Gmail access:</strong> OAuth tokens allowing the Service to send emails on your behalf via your Google account. Tokens are encrypted at rest in our database (Supabase).</li>
              <li><strong>Email data:</strong> the contact details you import or find through the Service, the emails sent to them, and the replies you receive.</li>
              <li><strong>Usage data:</strong> plan, sending counters, and product telemetry needed to operate the Service.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold">2. How we use it</h2>
            <p className="mt-2">
              Data is used only to operate the Service: drafting and sending emails, scheduling
              follow-ups, detecting replies and preparing draft answers, finding business leads
              from public listings, billing, and support. We do not sell your personal data or your
              contacts' data.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">3. Third parties</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li><strong>Supabase</strong> — database, authentication, and serverless functions.</li>
              <li><strong>Google</strong> — Gmail API for sending emails from your account and reading replies.</li>
              <li><strong>Groq</strong> — AI model provider used to draft emails, generate subject lines, and classify or draft replies. The relevant email and reply text is sent to Groq for that purpose.</li>
              <li><strong>PayPal</strong> — payment processor for monthly plan subscriptions and billing. We never see or store your full card details.</li>
            </ul>
            <p className="mt-2">
              Use of Gmail API data is limited to the practices described here and complies with
              Google's API Services User Data Policy, including the Limited Use requirements.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">4. Data retention &amp; deletion</h2>
            <p className="mt-2">
              Deleting your account removes your profile, contacts, campaigns, email records, and
              stored Gmail tokens. Payment records are retained as required by law.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">5. Your rights</h2>
            <p className="mt-2">
              Depending on your location you may have rights to access, correct, export, or delete
              your personal data. Contact outshipai@gmail.com to exercise them.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">6. Contact</h2>
            <p className="mt-2">Privacy questions? Email outshipai@gmail.com.</p>
          </section>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
