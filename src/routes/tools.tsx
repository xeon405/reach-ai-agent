import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Retired. The free tools are no longer part of the public site. The 301 in
 * vercel.json handles direct hits; this covers in-app links.
 */
export const Route = createFileRoute("/tools")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
