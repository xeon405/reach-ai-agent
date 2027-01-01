import { createFileRoute, Outlet, useNavigate, Link, useRouterState } from "@tanstack/react-router";
import { useLang } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import {
  LayoutDashboard,
  Building2,
  Users,
  Megaphone,
  Mail,
  MailQuestion,
  CalendarDays,
  CreditCard,
  Settings,
  LogOut,
  Ellipsis,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { SupportChat } from "@/components/support-chat";
import { ThemeToggle } from "@/components/theme-provider";
import { NotificationBell } from "@/components/notification-bell";
import { usePushNotifications } from "@/hooks/use-push-notifications";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

const nav = [
  { tKey: "app_office", url: "/office", icon: Building2 },
  { tKey: "app_dash", url: "/dashboard", icon: LayoutDashboard },
  { tKey: "app_agent", url: "/agent", icon: Sparkles },
  { tKey: "app_leads", url: "/leads", icon: Users },
  { tKey: "app_campaigns", url: "/campaigns", icon: Megaphone },
  { tKey: "app_review", url: "/review", icon: MailQuestion },
  { tKey: "app_emails", url: "/emails", icon: Mail },
  { tKey: "app_meetings", url: "/meetings", icon: CalendarDays },
  { tKey: "app_billing", url: "/billing", icon: CreditCard },
  { tKey: "app_settings", url: "/settings", icon: Settings },
] as const;

// Only rendered for accounts in public.admins. The page itself checks again
// server-side — hiding a link is not access control.
const adminNav = { tKey: "app_admin", url: "/admin", icon: ShieldCheck } as const;

const pageTitles: Array<[string, string]> = [
  ["/office", "Office"],
  ["/dashboard", "Dashboard"],
  ["/agent", "Agent"],
  ["/leads", "Contacts"],
  ["/campaigns", "Campaigns"],
  ["/lead-finder", "Lead finder"],
  ["/onboarding", "Get started"],
  ["/campaign-edit", "Edit campaign"],
  ["/campaign-review", "Campaign"],
  ["/lead-edit", "Edit contact"],
  ["/verify-domain", "Verify domain"],
  ["/review", "Review"],
  ["/emails", "Emails"],
  ["/meetings", "Meetings"],
  ["/activity", "Email log"],
  ["/billing", "Billing"],
  ["/settings", "Settings"],
  ["/admin", "Admin"],
];

function isActive(path: string, url: string) {
  return path === url || path.startsWith(url + "/");
}

function AuthenticatedLayout() {
  const { t } = useLang();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const currentTitle =
    pageTitles.find(([p]) => path === p)?.[1] ??
    pageTitles.find(([p]) => path.startsWith(p + "/"))?.[1] ??
    "OutshipAi";
  const { autoSync } = usePushNotifications();
  const [moreOpen, setMoreOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // Ask once per session whether this account is an admin. A failure means "no":
  // a hidden link is better than a visible one that always errors.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    supabase.rpc("is_admin").then(({ data, error }) => {
      if (!cancelled && !error) setIsAdmin(Boolean(data));
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Restore the sidebar collapse preference once mounted (guard for SSR).
  useEffect(() => {
    try {
      if (localStorage.getItem("app-sidebar-collapsed") === "1") setCollapsed(true);
    } catch {
      // localStorage unavailable (e.g., storage blocked) — keep default state.
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem("app-sidebar-collapsed", next ? "1" : "0");
      } catch {
        // localStorage unavailable — the click still toggles for this session.
      }
      return next;
    });
  }

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth" });
  }, [loading, user, navigate]);

  // Keep any existing push subscription registered on this device in sync.
  useEffect(() => {
    if (user) autoSync();
  }, [user, autoSync]);

  // Onboarding guard: redirect to /onboarding if profile is incomplete
  useEffect(() => {
    if (loading || !user) return;
    // The operator console must open before onboarding: an admin account has no
    // business profile, and being pushed into onboarding would lock the page.
    if (path.startsWith("/admin")) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("onboarded")
        .eq("id", user.id)
        .single();
      if (!cancelled && data && !data.onboarded) {
        navigate({ to: "/onboarding" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, user, navigate, path]);

  if (loading || !user) {
    return (
      <div className="flex h-dvh w-full bg-background">
        <div className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-4 lg:flex">
          <Skeleton className="mb-6 h-8 w-32 bg-sidebar-accent" />
          <div className="space-y-2">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-9 w-full bg-sidebar-accent" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-8">
          <Skeleton className="mb-8 h-7 w-40" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-36 w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  async function signOut() {
    await supabase.auth.signOut();
    toast.success("Signed out");
    navigate({ to: "/" });
  }

  const items = isAdmin ? [...nav, adminNav] : nav;
  const desktopItems = items.slice(0, 4);
  const moreItems = nav.slice(4);
  const userInitial = (user.email ?? "?").slice(0, 1).toUpperCase();

  return (
    <div data-app-shell className="flex h-dvh w-full min-w-0 overflow-hidden bg-background">
      {/* Desktop sidebar — theme-aware and collapsible to an icon rail */}
      <aside
        data-collapsible={collapsed ? "icon" : ""}
        className={cn(
          "group hidden shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground lg:flex",
          "border-sidebar-border/70 transition-[width] duration-200",
          collapsed ? "w-[72px]" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex shrink-0 items-center",
            collapsed
              ? "flex-col justify-center gap-2 py-3"
              : "h-16 justify-between px-4",
          )}
        >
          <Link
            to="/office"
            title={collapsed ? "OutshipAi — Office" : undefined}
            className={cn(
              "flex min-w-0 items-center gap-2",
              !collapsed && "overflow-hidden"
            )}
          >
            <Logo className="text-sidebar-foreground" showText={!collapsed} />
          </Link>
          <button
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "transition-colors",
              collapsed
                ? "flex h-8 w-8 items-center justify-center rounded-lg border border-sidebar-border/70 bg-sidebar-accent/40 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                : "rounded-lg p-2 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {!collapsed && (
            <div className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/40">
              Workspace
            </div>
          )}
          {nav.map((item) => (
            <Link
              key={item.tKey}
              to={item.url}
              title={collapsed ? t(item.tKey) : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-3 text-base font-medium transition-all duration-200",
                collapsed && "justify-center px-0",
                isActive(path, item.url)
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
              )}
            >
              <item.icon className="h-[19px] w-[19px] shrink-0" />
              {!collapsed && <span className="truncate">{t(item.tKey)}</span>}
            </Link>
          ))}
          {isAdmin && (
            <Link
              to="/admin"
              title={collapsed ? "Admin" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-3 text-base font-medium transition-all duration-200",
                collapsed && "justify-center px-0",
                isActive(path, "/admin")
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
              )}
            >
              <adminNav.icon className="h-[19px] w-[19px] shrink-0" />
              {!collapsed && <span className="truncate">Admin</span>}
            </Link>
          )}
        </nav>
        <div className="shrink-0 border-t border-sidebar-border/70 p-3">
          {collapsed ? (
            <button
              onClick={signOut}
              aria-label="Sign out"
              title="Sign out"
              className="flex w-full items-center justify-center rounded-xl px-3 py-3 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-destructive"
            >
              <LogOut className="h-[18px] w-[18px] shrink-0" />
            </button>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl bg-sidebar-accent/50 p-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                {userInitial}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-sidebar-foreground">
                  {user.email}
                </div>
                <div className="text-xs text-sidebar-foreground/60">Signed in</div>
              </div>
              <button
                onClick={signOut}
                aria-label="Sign out"
                title="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-destructive"
              >
                <LogOut className="h-[18px] w-[18px] shrink-0" />
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top app bar */}
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border/60 bg-background/80 px-4 backdrop-blur-xl md:px-8">
          <button
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/60 bg-card/70 text-foreground transition-colors hover:bg-accent lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden text-sm text-muted-foreground lg:inline">OutshipAi</span>
            <span className="hidden text-muted-foreground/40 lg:inline">/</span>
            <span className="truncate text-lg font-semibold tracking-tight">{currentTitle}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <NotificationBell />
            <div className="ml-1 hidden h-10 w-10 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground lg:flex">
              {userInitial}
            </div>
          </div>
        </header>

        <main className="app-surface min-h-0 flex-1 overflow-y-auto p-4 pb-10 md:p-8">
          <Outlet />
        </main>

        {/* Mobile slide-over drawer with the full menu */}
        {menuOpen && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
              onClick={() => setMenuOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85%] flex-col border-r border-sidebar-border/70 bg-sidebar text-sidebar-foreground shadow-2xl lg:hidden">
              <div className="flex h-16 shrink-0 items-center justify-between px-4">
                <Link to="/office" onClick={() => setMenuOpen(false)}>
                  <Logo className="text-sidebar-foreground" />
                </Link>
                <button
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mx-4 mb-3 flex items-center gap-2.5 rounded-xl bg-sidebar-accent/50 p-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{user.email}</div>
                  <div className="text-xs text-sidebar-foreground/60">Signed in</div>
                </div>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
                {items.map((item) => (
                  <Link
                    key={item.tKey}
                    to={item.url}
                    onClick={() => setMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-3.5 text-base font-medium transition-colors",
                      isActive(path, item.url)
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                    )}
                  >
                    <item.icon className="h-5 w-5 shrink-0" />
                    {t(item.tKey)}
                  </Link>
                ))}
              </nav>
              <div className="shrink-0 border-t border-sidebar-border/70 p-3">
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    signOut();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-base font-medium text-destructive transition-colors hover:bg-sidebar-accent"
                >
                  <LogOut className="h-5 w-5 shrink-0" />
                  Sign out
                </button>
              </div>
            </div>
          </>
        )}

        {/* Mobile bottom tab bar */}
        <nav className="relative z-30 shrink-0 border-t border-border/60 bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
          {moreOpen && (
            <>
              <div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]" onClick={() => setMoreOpen(false)} />
              <div className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 max-h-[min(70dvh,34rem)] overflow-y-auto rounded-2xl border border-border/60 bg-popover p-2.5 shadow-2xl">
                <div className="truncate px-3 pb-2 pt-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {user.email}
                </div>
                {moreItems.map((item) => (
                  <Link
                    key={item.tKey}
                    to={item.url}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-3.5 text-base font-medium transition-colors",
                      isActive(path, item.url)
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-accent",
                    )}
                  >
                    <item.icon className="h-5 w-5" />
                    {t(item.tKey)}
                  </Link>
                ))}
                {isAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-3.5 text-base font-medium transition-colors",
                      isActive(path, "/admin")
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-accent",
                    )}
                  >
                    <adminNav.icon className="h-5 w-5" />
                    Admin
                  </Link>
                )}
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    signOut();
                  }}
                  className="mt-1.5 flex w-full items-center gap-3 rounded-xl border-t border-border/60 px-3 py-3.5 text-base font-medium text-destructive hover:bg-accent/60"
                >
                  <LogOut className="h-5 w-5" />
                  Sign out
                </button>
              </div>
            </>
          )}
          <div className="mx-auto grid max-w-md grid-cols-5 px-1">
            {desktopItems.map((item) => {
              const active = isActive(path, item.url);
              return (
                <Link
                  key={item.tKey}
                  to={item.url}
                  onClick={() => setMoreOpen(false)}
                  className="flex min-w-0 flex-col items-center gap-1 py-2.5 text-xs font-medium tracking-tight"
                >
                  <span
                    className={cn(
                      "flex h-8 w-14 items-center justify-center rounded-full transition-all duration-200",
                      active
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground",
                    )}
                  >
                    <item.icon className="h-5 w-5" />
                  </span>
                  <span className={`w-full text-center leading-tight ${active ? "text-foreground" : "text-muted-foreground"}`}>
                    {t(item.tKey)}
                  </span>
                </Link>
              );
            })}
            <button
              onClick={() => setMoreOpen((v) => !v)}
              className="flex min-w-0 flex-col items-center gap-1 py-2.5 text-xs font-medium tracking-tight"
            >
              <span
                className={cn(
                  "flex h-8 w-14 items-center justify-center rounded-full transition-all duration-200",
                  moreOpen ||
                    moreItems.some((i) => isActive(path, i.url)) ||
                    (isAdmin && isActive(path, "/admin"))
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground",
                )}
              >
                <Ellipsis className="h-5 w-5" />
              </span>
              <span
                className={`w-full text-center leading-tight ${
                  moreOpen ||
                  moreItems.some((i) => isActive(path, i.url)) ||
                  (isAdmin && isActive(path, "/admin"))
                    ? "text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                More
              </span>
            </button>
          </div>
        </nav>
      </div>

      <SupportChat />
    </div>
  );
}
