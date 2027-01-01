import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useLang } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Logo } from "@/components/Logo";
import { SupportChat } from "@/components/support-chat";
import { ArrowLeft, Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — OutshipAi" },
      { name: "description", content: "Log in or create your OutshipAi account." },
    ],
  }),
  component: AuthPage,
});

const schema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(6, "Min 6 characters").max(72),
});

/** signin/signup live in the tabs; reset asks for an email; recovery sets the
 *  new password once the emailed link has been opened. */
type Mode = "signin" | "signup" | "reset" | "recovery";

/**
 * A recovery link returns to /auth?mode=recovery with Supabase's tokens in the
 * hash (#access_token=…&type=recovery), or with an #error=… block when the link
 * was already used or has expired. Both must open the "choose a new password"
 * screen — otherwise the client sees a valid session and bounces the user to
 * the dashboard without ever letting them set a password.
 */
function initialMode(): Mode {
  if (typeof window === "undefined") return "signin";
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const recovery =
    query.get("mode") === "recovery" ||
    query.get("type") === "recovery" ||
    hash.get("type") === "recovery" ||
    Boolean(hash.get("error"));
  if (recovery) return "recovery";
  // Every "Start free" CTA sends visitors here with ?mode=signup. Opening the
  // Sign in tab would make a new visitor solve a login they don't have yet.
  if (query.get("mode") === "signup") return "signup";
  return "signin";
}

function AuthPage() {
  const { t } = useLang();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [resetSent, setResetSent] = useState(false);

  // A signed-in visitor belongs in the app — except on a recovery link, where
  // the session exists only so updateUser() can set the new password.
  useEffect(() => {
    if (mode === "recovery") return;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard" });
    });
  }, [navigate, mode]);

  // The client parses the recovery hash itself and emits this event once the
  // session is usable. It is the reliable signal that the link was accepted.
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("recovery");
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Welcome back!");
    navigate({ to: "/dashboard" });
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${window.location.origin}/onboarding` },
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    await creditReferral();
    if (data.session) {
      // Email confirmation is off in this project: the session is live, so
      // continue straight into onboarding instead of telling them to check mail.
      toast.success("Account created!");
      navigate({ to: "/onboarding" });
      return;
    }
    toast.success(t("auth_check_email"));
  }

  /** Always report the same thing, whether or not the address has an account —
   *  Supabase deliberately does not reveal that, and neither should we. */
  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    const parsed = z.string().email().safeParse(email.trim());
    if (!parsed.success) return toast.error("Enter a valid email");
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth?mode=recovery`,
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    setResetSent(true);
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) return toast.error(t("auth_pass_min"));
    if (password !== confirm) return toast.error(t("auth_pass_mismatch"));
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      toast.error(/session/i.test(error.message) ? t("auth_reset_bad") : error.message);
      if (/session/i.test(error.message)) setMode("reset");
      return;
    }
    // The tokens in the hash are single-use; strip them so a refresh cannot
    // replay the link.
    try {
      window.history.replaceState(null, "", "/auth");
    } catch {
      // Non-fatal — navigation below replaces the document anyway.
    }
    setPassword("");
    setConfirm("");
    toast.success(t("auth_reset_done"));
    navigate({ to: "/dashboard" });
  }

  // Attribute signup to the referral link (?ref=CODE) if present — credits the referrer
  async function creditReferral() {
    const ref = new URLSearchParams(window.location.search).get("ref")
      ?? localStorage.getItem("referral_code");
    if (!ref) return;
    localStorage.setItem("referral_code", ref);
    try {
      const { data, error } = await supabase.functions.invoke("referral-claim", { body: { ref } });
      if (data?.error) throw new Error(data.error);
      if (error) throw error;
      if (data?.ok) localStorage.removeItem("referral_code");
    } catch {
      // Best-effort — never blocks signup.
    }
  }

  async function handleGoogle() {
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/google/callback`,
      },
    });
    if (error) {
      toast.error(error.message ?? "Google sign-in failed");
      setLoading(false);
    }
  }

  return (
    <div className="hero-surface flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Link to="/" aria-label="OutshipAi home"><Logo /></Link>
        </div>
        <div className="rounded-3xl border border-border/70 bg-card/90 p-6 shadow-[var(--shadow-lift)] backdrop-blur sm:p-8">
          {mode === "recovery" ? (
            <form onSubmit={handleSavePassword} className="space-y-5">
              <div className="space-y-2">
                <h1 className="text-2xl font-semibold tracking-tight">{t("auth_reset_title")}</h1>
                <p className="text-base leading-relaxed text-muted-foreground">{t("auth_recovery_help")}</p>
              </div>
              <Field id="newpass" label={t("auth_new_pass")} value={password} onChange={setPassword} type="password" />
              <Field id="newpass2" label={t("auth_confirm_pass")} value={confirm} onChange={setConfirm} type="password" />
              <Button type="submit" size="lg" className="w-full bg-gradient-primary shadow-glow" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("auth_save_pass")}
              </Button>
              <BackToSignIn label={t("auth_back_signin")} onClick={() => setMode("signin")} />
            </form>
          ) : mode === "reset" ? (
            resetSent ? (
              <div className="space-y-5 text-center">
                <h1 className="text-2xl font-semibold tracking-tight">{t("auth_reset_sent_title")}</h1>
                <p className="text-base leading-relaxed text-muted-foreground">{t("auth_reset_sent")}</p>
                <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => { setResetSent(false); setMode("signin"); }}>
                  {t("auth_back_signin")}
                </Button>
              </div>
            ) : (
              <form onSubmit={handleReset} className="space-y-5">
                <div className="space-y-2">
                  <h1 className="text-2xl font-semibold tracking-tight">{t("auth_reset_title")}</h1>
                  <p className="text-base leading-relaxed text-muted-foreground">{t("auth_reset_help")}</p>
                </div>
                <Field id="resetemail" label={t("auth_email")} value={email} onChange={setEmail} type="email" />
                <Button type="submit" size="lg" className="w-full bg-gradient-primary shadow-glow" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("auth_reset_send")}
                </Button>
                <BackToSignIn label={t("auth_back_signin")} onClick={() => setMode("signin")} />
              </form>
            )
          ) : (
            <>
              <div className="mb-5 space-y-1.5 text-center">
                <h1 className="text-2xl font-semibold tracking-tight">Welcome to OutshipAi</h1>
                <p className="text-base leading-relaxed text-muted-foreground">
                  Sign in, or switch to <strong className="font-semibold text-foreground">Sign up</strong> for a free
                  account — no card needed.
                </p>
              </div>
              <Tabs
                value={mode === "signup" ? "signup" : "signin"}
                onValueChange={(value) => setMode(value === "signup" ? "signup" : "signin")}
              >
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="signin" className="text-base">{t("auth_signin")}</TabsTrigger>
                  <TabsTrigger value="signup" className="text-base">{t("auth_signup")}</TabsTrigger>
                </TabsList>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="mt-6 w-full"
                  onClick={handleGoogle}
                  disabled={loading}
                >
                  <GoogleIcon /> {t("auth_google")}
                </Button>

                <div className="my-5 flex items-center gap-3 text-sm text-muted-foreground">
                  <div className="h-px flex-1 bg-border" /> {t("auth_or")} <div className="h-px flex-1 bg-border" />
                </div>

                <TabsContent value="signin">
                  <form onSubmit={handleSignIn} className="space-y-4">
                    <Field id="email" label={t("auth_email")} value={email} onChange={setEmail} type="email" />
                    <Field id="password" label={t("auth_pass")} value={password} onChange={setPassword} type="password" />
                    <div className="-mt-1 text-right">
                      <button
                        type="button"
                        onClick={() => { setMode("reset"); setResetSent(false); }}
                        className="rounded-lg px-1 py-1.5 text-sm font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {t("auth_forgot")}
                      </button>
                    </div>
                    <Button type="submit" size="lg" className="w-full bg-gradient-primary shadow-glow" disabled={loading}>
                      {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("auth_signin")}
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="signup">
                  <form onSubmit={handleSignUp} className="space-y-4">
                    <Field id="email2" label={t("auth_email")} value={email} onChange={setEmail} type="email" />
                    <Field id="password2" label={t("auth_pass")} value={password} onChange={setPassword} type="password" />
                    <p className="rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground">
                      100 emails free · Connect your own Gmail after signup · Review before anything sends
                    </p>
                    <Button type="submit" size="lg" className="w-full bg-gradient-primary shadow-glow" disabled={loading}>
                      {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("auth_create")}
                    </Button>
                    <p className="text-center text-sm text-muted-foreground">
                      Takes about 3 minutes. No credit card needed.
                    </p>
                  </form>
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
        <p className="mt-5 text-center text-sm leading-relaxed text-muted-foreground">
          By continuing you agree to our{" "}
          <Link to="/terms" className="underline hover:text-foreground">Terms</Link> &amp;{" "}
          <Link to="/privacy" className="underline hover:text-foreground">Privacy Policy</Link>.
          {" "}Questions?{" "}
          <a href="mailto:outshipai@gmail.com" className="font-medium text-primary underline underline-offset-2">
            outshipai@gmail.com
          </a>
        </p>
      </div>

      {/* On phones the chat pill would sit over the primary Sign in button; the
          card already shows the support email. Keep the widget on desktop. */}
      <div className="hidden lg:block">
        <SupportChat />
      </div>
    </div>
  );
}

function BackToSignIn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-10 w-full items-center justify-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" /> {label}
    </button>
  );
}

function Field({
  id, label, value, onChange, type,
}: { id: string; label: string; value: string; onChange: (v: string) => void; type: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} required />
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="mr-2 h-4 w-4" viewBox="0 0 48 48">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.8 32.4 29.3 35.5 24 35.5c-6.4 0-11.5-5.1-11.5-11.5S17.6 12.5 24 12.5c2.9 0 5.6 1.1 7.6 2.9l5.7-5.7C33.6 6.3 29 4.5 24 4.5 13.2 4.5 4.5 13.2 4.5 24S13.2 43.5 24 43.5 43.5 34.8 43.5 24c0-1.2-.1-2.4-.4-3.5z"/>
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 12.5 24 12.5c2.9 0 5.6 1.1 7.6 2.9l5.7-5.7C33.6 6.3 29 4.5 24 4.5 16.3 4.5 9.7 8.9 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 43.5c5 0 9.5-1.7 13-4.6l-6-5c-1.9 1.3-4.3 2.1-7 2.1-5.3 0-9.8-3-11.3-7.4l-6.5 5C9.5 39 16.2 43.5 24 43.5z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.7 2-2 3.7-3.7 5l6 5c-.4.4 6.4-4.7 6.4-14 0-1.2-.1-2.4-.4-3.5z"/>
    </svg>
  );
}
