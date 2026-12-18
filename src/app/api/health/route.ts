import { db } from "@/db";
import { cfg } from "@/lib/env";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    // `publicUrl` is the exact base the bot registers for the webhook + Mini App
    // button — public information, useful to verify Railway configuration with
    // `curl https://<your-domain>/api/health`.
    return Response.json({ ok: true, publicUrl: cfg().publicUrl });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
