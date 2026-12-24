const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
  "email",
  "profile",
].join(" ");

const STATE_KEY = "gmail_oauth_state";
const RETURN_KEY = "gmail_oauth_return_to";

/** Only same-origin app paths are allowed as a post-connect destination. */
export function sanitizeGmailReturnTo(value: unknown): string | null {
  const candidate = String(value ?? "").trim();
  if (!candidate || !candidate.startsWith("/")) return null;
  if (candidate.startsWith("//") || candidate.includes("\\")) return null;
  if (/^\/(?:auth|gmail\/callback)(?:\/|\?|#|$)/.test(candidate)) return null;
  return candidate;
}

export function buildGmailAuthUrl(opts: { returnTo?: string } = {}): string {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const redirectUri = `${window.location.origin}/gmail/callback`;
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  const returnTo = sanitizeGmailReturnTo(opts.returnTo);
  if (returnTo) sessionStorage.setItem(RETURN_KEY, returnTo);
  else sessionStorage.removeItem(RETURN_KEY);

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", state);
  return url.toString();
}

export function consumeGmailState(state: string | null): boolean {
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  if (!expected) return false;
  return expected === state;
}

/** Read and clear the destination recorded when the connect flow started.
 *  Defaults to Settings when no safe internal path was stored. */
export function consumeGmailReturnTo(fallback = "/settings"): string {
  const stored = sanitizeGmailReturnTo(sessionStorage.getItem(RETURN_KEY));
  sessionStorage.removeItem(RETURN_KEY);
  return stored ?? fallback;
}
