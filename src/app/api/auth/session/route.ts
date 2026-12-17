import { authenticate } from "@/lib/auth";
import { cfg } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Minimal, non-sensitive status used by the client to decide which sign-in path to take. */
export async function GET(req: Request) {
  const owner = authenticate(req);
  const c = cfg();
  return Response.json({
    authenticated: Boolean(owner),
    devAuthAvailable: c.allowDevAuth,
    configured: Boolean(c.botToken && c.ownerId),
  });
}
