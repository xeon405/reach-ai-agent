import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BellRing, RefreshCw, TriangleAlert } from "lucide-react";
import { useOfficeData, type OfficeRoomId } from "@/lib/office-data";
import { RoomsArea } from "@/components/office/office-rooms";
import { BossOffice } from "@/components/office/boss-office";
import { OfficeRoomSheet } from "@/components/office/office-room-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { invokeJson } from "@/lib/invoke";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/office")({
  head: () => ({
    meta: [
      { title: "Office — OutshipAi" },
      {
        name: "description",
        content: "Your virtual office: agents at work, and the Boss brings decisions to you.",
      },
    ],
  }),
  component: OfficePage,
});

function OfficePage() {
  const { data, loading, refreshing, error, refresh, reload } = useOfficeData();
  const [openRoom, setOpenRoom] = useState<OfficeRoomId | null>(null);

  async function approveReview(id: string) {
    await invokeJson<{ ok?: boolean }>("review-queue", { id, action: "approve" });
    void refresh();
  }

  async function skipReview(id: string) {
    await invokeJson<{ ok?: boolean }>("review-queue", { id, action: "skip" });
    void refresh();
  }

  async function markAlertRead(id: number) {
    const { error: err } = await supabase.from("owner_alerts").update({ read: true }).eq("id", id);
    if (err) throw err;
    void refresh();
  }

  const businessName = data?.profile?.company?.trim() || data?.profile?.name?.trim() || null;
  const needsYou = data ? data.reviewTotal + data.alerts.length : 0;

  function jumpToBoss() {
    document.getElementById("boss-office")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {businessName ? `${businessName} · Virtual office` : "Virtual office"}
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Your office</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Every agent reports to the Boss. You only talk to the Boss — and nothing leaves the
            office without your OK when it matters.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {needsYou > 0 && (
            <button
              type="button"
              onClick={jumpToBoss}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70"
            >
              <BellRing className="h-3.5 w-3.5" />
              Boss needs you · {needsYou}
            </button>
          )}
          {data?.profile?.plan && (
            <span className="rounded-full border border-border/70 bg-card px-3 py-1 text-xs font-medium capitalize text-muted-foreground">
              {data.profile.plan} plan
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={loading || refreshing}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {loading && !data ? (
        <OfficeSkeleton />
      ) : error && !data ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <TriangleAlert className="h-5 w-5" />
          </span>
          <p className="mt-3 text-base font-semibold">The office could not open</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">{error}</p>
          <Button className="mt-4" size="sm" onClick={() => void reload()}>
            Try again
          </Button>
        </div>
      ) : data ? (
        <>
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                className="shrink-0 font-semibold underline underline-offset-2"
                onClick={() => void refresh()}
              >
                Retry
              </button>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
            {/* Floor plan */}
            <div className="order-1 min-w-0 space-y-3 xl:order-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Floor plan
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Click a room to see the real people and work inside.
                </p>
              </div>
              <RoomsArea data={data} onOpenRoom={setOpenRoom} />

              <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
                Every number on this floor comes from your live account. Rooms marked “Next build”
                need website and app events we have not connected yet — they stay empty instead of
                showing demo visitors.
              </p>
            </div>

            {/* Boss office */}
            <div className="order-2 min-w-0 xl:order-2">
              <div id="boss-office" className="scroll-mt-4 xl:sticky xl:top-4">
                <BossOffice
                  data={data}
                  onApproveReview={approveReview}
                  onSkipReview={skipReview}
                  onMarkAlertRead={markAlertRead}
                />
              </div>
            </div>
          </div>

          <OfficeRoomSheet room={openRoom} data={data} onClose={() => setOpenRoom(null)} />
        </>
      ) : null}
    </div>
  );
}

function OfficeSkeleton() {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="order-1 space-y-3 xl:order-1">
        <Skeleton className="h-4 w-24" />
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-[196px] w-full rounded-2xl" />
          ))}
        </div>
      </div>
      <div className="order-2 xl:order-2">
        <Skeleton className="h-[560px] w-full rounded-2xl" />
      </div>
    </div>
  );
}
