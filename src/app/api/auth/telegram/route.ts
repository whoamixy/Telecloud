import { cfg } from "@/lib/env";
import { clientIp, rateLimit, SESSION_COOKIE, SESSION_MAX_AGE, signSession, validateInitData } from "@/lib/auth";
import { audit } from "@/telegram_storage/indexer";

export const dynamic = "force-dynamic";

function cookie(token: string, secure: boolean) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_MAX_AGE}; HttpOnly; ${
    secure ? "SameSite=None; Secure" : "SameSite=Lax"
  }`;
}

export async function POST(req: Request) {
  if (!rateLimit(`auth:${clientIp(req)}`, 12)) return Response.json({ error: "rate_limited" }, { status: 429 });
  const c = cfg();
  const secure = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https";
  const body = (await req.json().catch(() => ({}))) as { initData?: string; dev?: boolean };

  if (body.dev) {
    if (!c.allowDevAuth) return Response.json({ error: "dev_auth_disabled" }, { status: 403 });
    const token = signSession("dev");
    return Response.json({ ok: true, token, dev: true }, { headers: { "set-cookie": cookie(token, secure) } });
  }

  if (!c.botToken || !c.ownerId) return Response.json({ error: "server_not_configured" }, { status: 503 });
  const v = validateInitData(body.initData ?? "", c.botToken);
  if (!v.ok) return Response.json({ error: "invalid_init_data" }, { status: 401 });
  // Numeric ID comparison only — never usernames.
  if (String(v.user.id) !== c.ownerId) {
    await audit(String(v.user.id), "auth.denied", null, { ip: clientIp(req) }).catch(() => undefined);
    return Response.json({ error: "not_owner" }, { status: 403 });
  }
  const token = signSession(c.ownerId);
  return Response.json({ ok: true, token, user: { firstName: v.user.first_name ?? "" } }, { headers: { "set-cookie": cookie(token, secure) } });
}
