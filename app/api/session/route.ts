import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  APP_SESSION_TTL_SECONDS,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  USERS_TABLE,
  USER_COLUMNS,
  clientIp,
  isMissingColumn,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  readPiUser,
  reply,
  sessionCookieOptions,
  sessionRevoked,
  signSession,
  verifyRequestSession,
  type AdminClient,
  type PiUserRow,
} from "../orders/shared";
import { openStoreId } from "@/lib/omnidrop/own-stores-server";
import { isDemoLocalEnv } from "@/lib/system-config";

/**
 * /api/session — verified Pi identity on the server (Bloque 3).
 *
 * POST   { accessToken }  checks the token with Pi Platform (GET /v2/me),
 *                         registers or reads the user in omnidrop_users and
 *                         sets an httpOnly session cookie (12 h, HMAC-signed).
 *                         Bloque 6A-fix3: the answer also carries the same
 *                         signed value (sessionToken) for browsers that block
 *                         the cookie; the app sends it back as a Bearer header.
 * GET                     the active session's user (cookie or Bearer), or 401, and the
 *                         own store it can open (storeId), also before it is approved.
 *                         v1.5.2: the apps ask on every opening, and once a week their
 *                         30 days start again: they only end for a phone left unused.
 * DELETE                  closes the session (clears the cookie). R10: with a
 *                         valid session it also closes every session of that
 *                         user on every device (session_valid_after = now).
 * R10: POST is limited to 20 calls per minute per IP (not in demo_local).
 *
 * New users start as "customer". Roles assigned by the platform in the
 * database are never overwritten by a login. The Pi access token is only
 * forwarded to Pi Platform: it is never stored or logged.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Pi Platform API; PI_PLATFORM_API_URL (server variable) can point elsewhere. */
const PI_API_BASE = (process.env.PI_PLATFORM_API_URL || "https://api.minepi.com").replace(/\/+$/, "");
const PI_TIMEOUT_MS = 8000;
const MAX_TOKEN_CHARS = 4096;
const RENEW_AFTER_SECONDS = 7 * 24 * 60 * 60;

function publicUser(user: PiUserRow) {
  return {
    uid: user.pi_uid,
    username: user.username,
    role: user.role,
    actorId: user.actor_id,
    verificationStatus: user.verification_status,
  };
}

type PiCheck =
  | { ok: true; uid: string; username: string }
  | { ok: false; status: number; reason: string };

async function verifyWithPi(accessToken: string): Promise<PiCheck> {
  let response: Response;
  try {
    response = await fetch(`${PI_API_BASE}/v2/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(PI_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, status: 503, reason: "pi_unreachable" };
  }
  if (response.status === 401 || response.status === 403) {
    console.warn(`[session] Pi /v2/me rejected the token: HTTP ${response.status}`);
    return { ok: false, status: 401, reason: "invalid_token" };
  }
  if (!response.ok) {
    console.warn(`[session] Pi /v2/me failed: HTTP ${response.status}`);
    return { ok: false, status: 502, reason: "pi_error" };
  }
  const me: unknown = await response.json().catch(() => null);
  if (!isRecord(me) || typeof me.uid !== "string" || !me.uid) {
    // Only the status and the field names: never the token or the values.
    console.warn(`[session] Pi /v2/me invalid answer: HTTP ${response.status}, fields [${isRecord(me) ? Object.keys(me).join(", ") : typeof me}]`);
    return { ok: false, status: 502, reason: "pi_invalid_response" };
  }
  // A verified uid without a username (Pi did not include it): the uid is the
  // identity; the name is only for display and is updated on the next login.
  if (typeof me.username !== "string" || !me.username) {
    console.warn(`[session] Pi /v2/me answered without username: fields [${Object.keys(me).join(", ")}]`);
    return { ok: true, uid: me.uid, username: `pioneer_${me.uid.slice(0, 8)}` };
  }
  return { ok: true, uid: me.uid, username: me.username };
}

/** Reads the user, or creates it as "customer". Never changes an assigned role. */
async function registerLogin(
  client: AdminClient,
  uid: string,
  username: string,
): Promise<PiUserRow | null> {
  const now = new Date().toISOString();
  const existing = await readPiUser(client, uid);
  if (existing.failed) return null;
  if (existing.user) {
    const { data, error } = await client
      .from(USERS_TABLE)
      .update({ username, pi_verified_at: now, last_login_at: now })
      .eq("pi_uid", uid)
      .select(USER_COLUMNS)
      .single();
    return error ? existing.user : { ...existing.user, ...(data as PiUserRow) };
  }
  const { data, error } = await client
    .from(USERS_TABLE)
    .insert({
      pi_uid: uid,
      username,
      role: "customer",
      verification_status: "pi_verified",
      pi_verified_at: now,
      last_login_at: now,
    })
    .select(USER_COLUMNS)
    .single();
  if (!error) return data as PiUserRow;
  if (error.code === "23505") {
    // Created at the same moment by another login: read it.
    const again = await readPiUser(client, uid);
    return again.user;
  }
  return null;
}

export async function POST(request: Request) {
  if (!isDemoLocalEnv() && overMemoryLimit(`session:${clientIp(request)}`, 20, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  const accessToken = typeof body?.accessToken === "string" ? body.accessToken.trim() : "";
  if (!accessToken || accessToken.length > MAX_TOKEN_CHARS) {
    return reply(401, { ok: false, reason: "invalid_token" });
  }
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const pi = await verifyWithPi(accessToken);
  if (!pi.ok) return reply(pi.status, { ok: false, reason: pi.reason });

  const user = await registerLogin(client, pi.uid, pi.username);
  if (!user) return reply(503, { ok: false, reason: "users_store_unavailable", table: USERS_TABLE });
  if (user.verification_status === "suspended") return reply(403, { ok: false, reason: "suspended" });

  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const after = user.session_valid_after ? Date.parse(user.session_valid_after) : NaN;
  const iat = Number.isFinite(after) ? Math.max(Date.now(), after + 1) : Date.now();
  const token = signSession({ uid: user.pi_uid, username: user.username, exp, iat });
  if (!token) return reply(503, { ok: false, reason: "session_secret_missing" });

  const response = reply(200, {
    ok: true,
    user: publicUser(user),
    expiresAt: exp * 1000,
    sessionToken: token,
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_TTL_SECONDS));
  return response;
}

export async function GET(request: Request) {
  const claims = verifyRequestSession(request);
  if (!claims) return reply(401, { ok: false, reason: "no_session" });
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const { user, failed } = await readPiUser(client, claims.uid);
  if (failed) return reply(503, { ok: false, reason: "users_store_unavailable", table: USERS_TABLE });
  if (!user) return reply(401, { ok: false, reason: "unknown_user" });
  if (user.verification_status === "suspended") return reply(403, { ok: false, reason: "suspended" });
  if (sessionRevoked(claims, user)) return reply(401, { ok: false, reason: "session_revoked" });
  const storeId = isDemoLocalEnv() ? null : await openStoreId(client, user.pi_uid);
  const response = reply(200, { ok: true, user: { ...publicUser(user), storeId }, expiresAt: claims.exp * 1000 });
  const exp = Math.floor(Date.now() / 1000) + APP_SESSION_TTL_SECONDS;
  if (claims.app && exp - claims.exp > RENEW_AFTER_SECONDS) {
    // The same signature time: signing out on every device still closes it.
    const token = signSession({ ...claims, exp });
    if (token) response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(APP_SESSION_TTL_SECONDS));
  }
  return response;
}

export async function DELETE(request: Request) {
  // R10: a valid session closes every session of its user, on every device.
  const claims = verifyRequestSession(request);
  const client = claims ? getSupabaseAdminClient() : null;
  if (claims && client) {
    const { error } = await client
      .from(USERS_TABLE)
      .update({ session_valid_after: new Date(Math.max(Date.now(), claims.iat ?? 0)).toISOString() })
      .eq("pi_uid", claims.uid);
    if (error) {
      const reason = isMissingColumn(error.code) ? "session_sql_missing" : "users_store_unavailable";
      return reply(503, { ok: false, reason, table: USERS_TABLE });
    }
  }
  const response = reply(200, { ok: true, allDevices: Boolean(claims && client) });
  response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return response;
}
