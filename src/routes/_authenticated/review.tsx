import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ReviewModeCard } from "@/components/review-mode-card";
import { WhyThisEmail, type ProofBlocked, type ProofClaim, type ProofFact } from "@/components/why-this-email";
import { Check, Clock, Loader2, MailQuestion, X } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [{ title: "Review before sending — OutshipAi" }],
  }),
  component: ReviewPage,
});

type DraftMeta = {
  facts?: ProofFact[];
  claims?: ProofClaim[];
  blocked?: ProofBlocked[];
  template?: boolean;
  held_at?: string;
};

type QueueRow = {
  id: string;
  created_at: string;
  draft_subject: string | null;
  draft_body: string | null;
  draft_meta: DraftMeta | null;
  campaign_id: string;
  lead_id: string;
  lead: {
    id: string;
    name: string | null;
    company: string | null;
    email: string | null;
    city: string | null;
  } | null;
  campaign: { name: string | null } | null;
};

function relative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "less than an hour ago";
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function ReviewPage() {
  const { user, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const queueRes = await supabase
        .from("send_queue")
        .select(
          "id, created_at, draft_subject, draft_body, draft_meta, campaign_id, lead_id, lead:leads(id, name, company, email, city), campaign:campaigns(name)",
        )
        .eq("user_id", user.id)
        .eq("status", "awaiting_review")
        .order("created_at", { ascending: true });

      if (queueRes.error) throw queueRes.error;
      const queue = ((queueRes.data ?? []) as unknown as QueueRow[]).map((r) => ({
        ...r,
        lead: Array.isArray(r.lead) ? r.lead[0] ?? null : r.lead,
        campaign: Array.isArray(r.campaign) ? r.campaign[0] ?? null : r.campaign,
      }));
      setRows(queue);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load drafts waiting for review.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load]);

  async function decide(id: string, action: "approve" | "skip") {
    setBusy(id);
    try {
      const { data, error } = await supabase.functions.invoke("review-queue", {
        body: { id, action },
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(String(data.error));
      setRows((prev) => prev.filter((r) => r.id !== id));
      if (action === "approve") {
        toast.success("Approved. It will be sent shortly. If today's limit is reached, it waits for tomorrow.");
      } else {
        toast.success("Skipped. Nothing was sent to this contact.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that decision.");
      void load();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2.5 text-3xl font-semibold tracking-tight">
            <MailQuestion className="h-7 w-7 text-muted-foreground" />
            Review before sending
          </h1>
          <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted-foreground">
            A new account is the unknown-sender period. Each email is written in full, then held here until you read
            it. After your first 5 emails are sent, new emails go out on their own. Approving sends exactly the text
            you see — nothing is rewritten after approval.
          </p>
        </div>
        <Badge variant="secondary" className="shrink-0 px-3 py-1 text-sm">
          {rows.length} waiting
        </Badge>
      </div>

      {/* The same card as Settings, so the rule is stated once. */}
      <ReviewModeCard onSaved={() => void load()} />

      {loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48 w-full rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <MailQuestion className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-lg font-semibold">Nothing is waiting for review</p>
          <p className="mx-auto mt-1 max-w-lg text-base leading-relaxed text-muted-foreground">
            When a campaign runs and your account still needs review, each finished email appears here with the facts
            behind every checkable claim. Zero drafts is a normal, healthy state — it is not a silent failure.
          </p>
          <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
            <Button asChild>
              <Link to="/campaigns">Go to campaigns</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/dashboard">Back to dashboard</Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((row) => {
            const meta = row.draft_meta ?? {};
            const stale = meta.held_at ? Date.now() - new Date(meta.held_at).getTime() > 7 * 86_400_000 : false;
            const name = row.lead?.company || row.lead?.name || row.lead?.email || "this contact";
            return (
              <article key={row.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{name}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.campaign?.name ? `${row.campaign.name} · ` : ""}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        held {relative(row.draft_meta?.held_at ?? row.created_at)}
                      </span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === row.id}
                      onClick={() => void decide(row.id, "skip")}
                    >
                      {busy === row.id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <X className="mr-1.5 h-3.5 w-3.5" />}
                      Skip
                    </Button>
                    <Button size="sm" disabled={busy === row.id} onClick={() => void decide(row.id, "approve")}>
                      {busy === row.id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
                      Approve and send
                    </Button>
                  </div>
                </div>

                <div className="mt-3 rounded-lg border border-border bg-muted/20 p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Subject</p>
                  <p className="mt-0.5 text-base font-semibold">{row.draft_subject ?? "(no subject)"}</p>
                  <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Email, exactly as it will send
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed">
                    {row.draft_body ?? "(no body was stored — skip this draft)"}
                  </p>
                </div>

                {meta.template && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    No generated draft survived the fact check, so this is our fixed template. Skip it if that is not
                    worth sending.
                  </p>
                )}

                <div className="mt-3 border-t border-border pt-3">
                  <WhyThisEmail
                    facts={meta.facts ?? []}
                    claims={meta.claims ?? []}
                    blocked={meta.blocked ?? []}
                    template={meta.template === true}
                  />
                </div>

                {stale && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    This draft is over a week old. The business details may have changed — skip it and run the campaign
                    again if you are unsure.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
