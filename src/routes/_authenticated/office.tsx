import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BellRing, Check, RefreshCw, TriangleAlert } from "lucide-react";
import { useOfficeData, type OfficeRoomId } from "@/lib/office-data";
import { OfficeFloor } from "@/components/office/office-floor";
import { BossOffice } from "@/components/office/boss-office";
import { OfficeRoomSheet } from "@/components/office/office-room-sheet";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  const [bossOpen, setBossOpen] = useState(false);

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

  return (
    <div className="office-page relative -m-4 flex flex-col bg-[var(--of-bg)] md:-m-8 lg:h-[calc(100dvh-4rem)] lg:overflow-hidden">
      {/* Compact floating HUD */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--of-hud-border)] bg-[var(--of-hud-bg)] px-3 py-2.5 md:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--of-hud-border)] bg-[var(--of-hud-chip)] text-base shadow-sm sm:flex"
          >
            🏢
          </span>
          <div className="min-w-0">
            <p className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {businessName ? `${businessName} · Virtual office` : "Virtual office"}
            </p>
            <h1 className="text-lg font-semibold leading-tight tracking-tight">Your office</h1>
          </div>
        </div>

        <p className="hidden min-w-0 flex-1 truncate px-2 text-xs text-muted-foreground xl:block">
          Every agent reports to the Boss. Click a room, a person, or the Boss — rooms marked “Next
          build” stay empty until connected.
        </p>

        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
          {data && (
            <button
              type="button"
              onClick={() => setBossOpen(true)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                needsYou > 0
                  ? "border-amber-300/80 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70"
                  : "border-border/70 bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {needsYou > 0 ? (
                <>
                  <BellRing className="h-3.5 w-3.5" />
                  Boss needs you · {needsYou}
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Boss desk clear
                </>
              )}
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
            className="rounded-full"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </div>
      </header>

      {loading && !data ? (
        <OfficeSkeleton />
      ) : error && !data ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="flex w-full max-w-md flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <TriangleAlert className="h-5 w-5" />
            </span>
            <p className="mt-3 text-base font-semibold">The office could not open</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">{error}</p>
            <Button className="mt-4" size="sm" onClick={() => void reload()}>
              Try again
            </Button>
          </div>
        </div>
      ) : data ? (
        <>
          <div className="office-stage relative flex min-h-0 min-w-0 flex-1 items-stretch p-2 lg:p-4">
            {error && (
              <div className="absolute inset-x-3 top-3 z-10 mx-auto flex max-w-xl items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50/95 px-3 py-2 text-xs text-amber-900 shadow-lg dark:border-amber-900/70 dark:bg-amber-950/90 dark:text-amber-200">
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
            <div className="office-scroll min-h-0 min-w-0 flex-1">
              <div className="office-canvas mx-auto h-full">
                <OfficeFloor
                  data={data}
                  onOpenRoom={setOpenRoom}
                  onOpenBoss={() => setBossOpen(true)}
                />
              </div>
            </div>
          </div>

          <OfficeRoomSheet room={openRoom} data={data} onClose={() => setOpenRoom(null)} />

          <Dialog open={bossOpen} onOpenChange={setBossOpen}>
            <DialogContent className="max-w-2xl gap-0 overflow-hidden border-border/70 bg-background p-0 sm:max-w-2xl">
              <DialogHeader className="sr-only">
                <DialogTitle>Boss office</DialogTitle>
                <DialogDescription>
                  Boss briefing, permission slips, and chat with the Boss agent.
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[88dvh] overflow-y-auto p-3 pt-12">
                <BossOffice
                  data={data}
                  onApproveReview={approveReview}
                  onSkipReview={skipReview}
                  onMarkAlertRead={markAlertRead}
                />
              </div>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

function OfficeSkeleton() {
  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <div className="w-full max-w-5xl space-y-3">
        <Skeleton className="mx-auto aspect-[3/2] w-full rounded-2xl" />
        <Skeleton className="mx-auto h-3 w-64 rounded-full" />
      </div>
    </div>
  );
}
