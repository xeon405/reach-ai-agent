import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth/google/callback")({
  component: GoogleCallbackPage,
});

function GoogleCallbackPage() {
  const navigate = useNavigate();

  useEffect(() => {
    let finished = false;

    async function finish(userId: string) {
      if (finished) return;
      finished = true;
      // Credit referral if this Google signup came via an invite link (server-side, best-effort)
      const ref = localStorage.getItem("referral_code");
      if (ref) {
        try {
          const { data: rd, error: rErr } = await supabase.functions.invoke("referral-claim", {
            body: { ref },
          });
          if (!rd?.error && !rErr && rd?.ok) localStorage.removeItem("referral_code");
        } catch {
          // Best-effort — never blocks sign-in
        }
      }
      const { data: p } = await supabase
        .from("profiles")
        .select("onboarded")
        .eq("id", userId)
        .maybeSingle();
      navigate({ to: p?.onboarded ? "/dashboard" : "/onboarding" });
    }

    // supabase-js exchanges the ?code= in the URL automatically
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") {
        supabase.auth.getUser().then(({ data }) => {
          if (!data.user) {
            if (!finished) {
              finished = true;
              navigate({ to: "/auth" });
            }
            return;
          }
          void finish(data.user.id);
        });
      }
    });

    // Fallback if the session was already established before mount
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) void finish(data.session.user.id);
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Signing you in...</p>
      </div>
    </div>
  );
}
