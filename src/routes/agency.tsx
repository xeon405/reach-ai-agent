import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Retired. This page used to sell a done-for-you agency service we do not
 * offer. The 301 in vercel.json handles direct hits; this covers in-app links.
 * The old page body was deleted with it so no stale prices or promises can be
 * served by a future route change.
 */
export const Route = createFileRoute("/agency")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
