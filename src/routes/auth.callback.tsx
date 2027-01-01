import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invokeJson } from "@/lib/invoke";
import { consumeGmailReturnTo, consumeGmailState } from "@/lib/gmail-oauth";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth/callback")({
  component: GmailCallbackPage,
});

function GmailCallbackPage() {
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const error = params.get("error");
    const state = params.get("state");

    // Email confirmation / magic-link flow (token hash or implicit hash tokens)
    const tokenHash = params.get("token_hash");
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const type = params.get("type") ?? hashParams.get("type");

    async function confirmEmail() {
      try {
        if (tokenHash && type) {
          const { error: otpError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as "signup" | "recovery" | "email_change" | "magiclink" | "invite",
          });
          if (otpError) throw otpError;
        } else {
          // Implicit/PKCE tokens are auto-detected by the client on load
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) throw new Error("no session from link");
        }
        // A recovery link authenticates the user only so they can choose a new
        // password — send them to the recovery form, never straight past it.
        if (type === "recovery") {
          toast.success("Link verified — choose a new password.");
          window.location.replace("/auth?mode=recovery");
          return;
        }
        toast.success("Email confirmed! Welcome to OutshipAi.");
        const redirectTo = params.get("redirect_to") || params.get("next");
        const safeRedirect =
          redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
            ? redirectTo
            : type === "signup"
              ? "/onboarding"
              : "/dashboard";
        navigate({ to: safeRedirect });
      } catch {
        toast.error("This confirmation link is invalid or has expired.");
        navigate({ to: "/auth" });
      }
    }

    if (tokenHash || window.location.hash.includes("access_token")) {
      void confirmEmail();
      return;
    }

    const returnTo = consumeGmailReturnTo();
    if (error) {
      toast.error("Gmail connection cancelled.");
      navigate({ to: returnTo });
      return;
    }
    if (!code) {
      navigate({ to: returnTo });
      return;
    }
    if (!consumeGmailState(state)) {
      toast.error("Invalid Gmail callback. Please try connecting again.");
      navigate({ to: returnTo });
      return;
    }

    async function exchangeCode() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { navigate({ to: "/auth" }); return; }

      try {
        const data = await invokeJson<{ email?: string }>("gmail-oauth", { code });
        toast.success(`Gmail connected${data.email ? `: ${data.email}` : ""}`);
      } catch (err) {
        toast.error(
          err instanceof Error && err.message
            ? `Failed to connect Gmail: ${err.message}`
            : "Failed to connect Gmail. Please try again.",
        );
      }
      navigate({ to: returnTo });
    }

    void exchangeCode();
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Connecting your Gmail...</p>
      </div>
    </div>
  );
}
