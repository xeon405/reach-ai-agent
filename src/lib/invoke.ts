import { supabase } from "@/integrations/supabase/client";

/**
 * Call an edge function and surface the real reason when it fails.
 *
 * supabase-js turns any non-2xx response into a FunctionsHttpError whose
 * `.message` is the generic "Edge Function returned a non-2xx status code".
 * Our functions put the useful sentence in the JSON body — for example
 * send-campaign answers 429 with "Daily limit reached (gradual send ramp cap:
 * 5/day …)" — so read the body back out before falling back to the generic
 * text. Without this the user is told nothing they can act on.
 */
export async function invokeJson<T = unknown>(
  fn: string,
  body: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });

  if (error) {
    let message = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        const parsed = await ctx.json();
        if (parsed?.error) message = String(parsed.error);
        else if (parsed?.message) message = String(parsed.message);
      }
    } catch {
      // Body was not JSON — keep the generic message.
    }
    throw new Error(message);
  }

  // Some functions answer 200 with { error } instead of a non-2xx status.
  if (data && typeof data === "object" && "error" in data && (data as { error?: unknown }).error) {
    throw new Error(String((data as { error: unknown }).error));
  }

  return data as T;
}
