import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Activity, Flame, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { EnOnlyNotice } from "@/components/EnOnlyNotice";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/stats")({
  head: () => ({
    meta: [
      { title: "Live Stats — OutshipAi" },
      {
        name: "description",
        content: "Live numbers from the OutshipAi platform: accounts using the service, cold emails sent, and replies detected. No marketing math.",
      },
    ],
  }),
  component: StatsPage,
});

function StatCard({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-8 text-center shadow-card">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
        {icon}
      </div>
      <div className="text-4xl font-bold tracking-tight md:text-5xl">{value}</div>
      <div className="mt-1.5 text-base font-medium text-muted-foreground">{label}</div>
    </div>
  );
}

function StatsPage() {
  const [stats, setStats] = useState<{ emails_sent: number; agents: number; replies_detected?: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    supabase.rpc("public_stats").then(({ data, error }) => {
      if (error) {
        setFailed(true);
        return;
      }
      if (data) setStats(Array.isArray(data) ? data[0] as { emails_sent: number; agents: number; replies_detected?: number } : data as { emails_sent: number; agents: number; replies_detected?: number });
    });
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <EnOnlyNotice />
      <SiteHeader />

      <main className="mx-auto max-w-5xl px-6 py-14">
        <div className="text-center">
          <h1 className="flex items-center justify-center gap-2 text-4xl font-bold tracking-tight md:text-5xl">
            <Activity className="h-9 w-9 text-primary" /> Live stats
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">Real numbers, updated the moment they change. No marketing math.</p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-3">
          <StatCard icon={<Users className="h-5 w-5" />} value={String(stats?.agents ?? "—")} label="Accounts using OutshipAi" />
          <StatCard icon={<Flame className="h-5 w-5" />} value={String(stats?.emails_sent ?? "—")} label="Emails sent" />
          <StatCard icon={<Activity className="h-5 w-5" />} value={String(stats?.replies_detected ?? "—")} label="Replies detected" />
        </div>
        {failed && (
          <p className="mt-4 text-center text-sm text-destructive">
            Live stats could not be loaded right now. Refresh the page to try again.
          </p>
        )}

        <section className="mt-16 rounded-2xl border border-primary/30 bg-primary/5 p-8 text-center">
          <h2 className="text-3xl font-bold tracking-tight">See your own numbers on the dashboard</h2>
          <p className="mx-auto mt-3 max-w-xl text-base leading-relaxed text-muted-foreground">
            Free to start, no credit card, delete your data anytime. The totals above count emails sent by every account on OutshipAi, including free ones.
          </p>
          <Button asChild size="lg" className="mt-6 h-12 bg-gradient-primary px-7 text-base shadow-glow">
            <Link to="/auth" search={{ mode: "signup" }}>Start free</Link>
          </Button>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
