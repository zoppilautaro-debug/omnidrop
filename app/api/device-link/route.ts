import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { ANDROID_APPS, appRoleOf, type AppRole } from "@/lib/omnidrop/android-apps";
import { isTestnetEnv } from "@/lib/system-config";
import {
  APP_SESSION_TTL_SECONDS,
  SESSION_COOKIE,
  clientIp,
  isCrossSiteRequest,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  readPiUser,
  reply,
  resolveActor,
  sessionCookieOptions,
  signSession,
  verifyRequestSession,
  type AdminClient,
} from "../orders/shared";

/**
 * /api/device-link — Etapa 2A: OmniDrop for Android gets its own session after
 * the person confirms it once in Pi Browser. Testnet only (R6: never Mainnet).
 *
 * POST { action: "start", challenge }  the app: a short code (5 min, one use).
 *      The challenge is the SHA-256 of a random verifier that stays on the phone.
 * POST { action: "preview" | "approve", code, via? }  Pi Browser, with a verified
 *      Pi session: which phone asks, and the explicit yes.
 * POST { action: "redeem", code, verifier, key? }  the app: "pending" until the
 *      yes, then an httpOnly cookie, once. The answer never carries the session.
 *
 * v1.5.0, one tap: the app opens Pi Browser with the code in the address (via
 * "link"), so nobody has to read it, and a code sent by someone else would look
 * the same. That yes gives a key, only to the page where it was tapped; it goes
 * back to the app of that same phone, and without it the code stays pending.
 * Typing the code (the app's plan B, and v1.4) needs no key: reading it off the
 * phone is the proof.
 *
 * The code alone is worth nothing without the verifier. No Pi token, session or
 * GPS credential travels here, and the role is never part of it: every API reads
 * it fresh from omnidrop_users. Rows live in omnidrop_shared_state under a key
 * that /api/shared-state does not serve, like the operator sign-ups.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const PREFIX = "device_link:";
const LINK_TTL_MS = 5 * 60_000;
/** No I, L, O, 0 or 1. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE = /^[A-HJKMNP-Z2-9]{6}$/;
const HASH = /^[A-Za-z0-9_-]{43}$/;

const unavailable = () => reply(503, { ok: false, reason: "link_unavailable" });
/** Wrong, used and expired codes look the same from outside. */
const invalid = () => reply(404, { ok: false, reason: "code_invalid" });

interface LinkRow {
  challenge: string;
  device: string;
  expiresAt: number;
  status: "pending" | "approved" | "used";
  /** The Android app that asks; none up to v1.3.1. */
  app?: AppRole;
  uid?: string;
  approvedAt?: number;
  /** SHA-256 of the key of the yes, when it was given from the app's link. */
  keyHash?: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest();

/** A secret of this phone against its stored SHA-256. */
function matches(secret: unknown, stored: string): boolean {
  if (typeof secret !== "string" || !HASH.test(secret)) return false;
  const given = sha256(secret);
  const expected = Buffer.from(stored, "base64url");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** "Android 14; Pixel 7 · OmniRider", only to help the person recognise the phone and the app. */
function deviceName(request: Request): string {
  const agent = request.headers.get("user-agent") ?? "";
  const found = /Android [^;)]*(?:; [^;)]*)?/.exec(agent)?.[0] ?? "Android";
  const app = appRoleOf(agent);
  return found.replace(/ (Build\/|wv).*$/, "").replace(/[^\w .;-]/g, "").slice(0, 60) + (app ? ` · ${ANDROID_APPS[app].name}` : "");
}

async function readLink(client: AdminClient, code: string): Promise<{ link: LinkRow | null; failed: boolean }> {
  const { data, error } = await client.from(TABLE).select("value").eq("key", PREFIX + code).maybeSingle();
  if (error) return { link: null, failed: true };
  const value: unknown = data?.value;
  const live = isRecord(value) && typeof value.expiresAt === "number" && value.expiresAt > Date.now();
  return { link: live ? (value as unknown as LinkRow) : null, failed: false };
}

/** Moves a link on only if nobody moved it first: the database decides who wins. */
async function advance(client: AdminClient, code: string, from: LinkRow["status"], value: LinkRow) {
  const { data, error } = await client
    .from(TABLE)
    .update({ value, updated_at: new Date().toISOString() })
    .eq("key", PREFIX + code)
    .eq("value->>status", from)
    .select("key");
  return { won: !error && Array.isArray(data) && data.length === 1, failed: Boolean(error) };
}

async function start(request: Request, client: AdminClient, challenge: unknown) {
  if (overMemoryLimit(`link-start:${clientIp(request)}`, 20, 60_000)) return rateLimitedReply(60);
  if (typeof challenge !== "string" || !HASH.test(challenge)) return reply(422, { ok: false, reason: "invalid_request" });
  await client.from(TABLE).delete().like("key", `${PREFIX}%`).lt("updated_at", new Date(Date.now() - 2 * LINK_TTL_MS).toISOString());
  const expiresAt = Date.now() + LINK_TTL_MS;
  const app = appRoleOf(request.headers.get("user-agent") ?? "") ?? undefined;
  const value: LinkRow = { challenge, device: deviceName(request), expiresAt, status: "pending", app };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const { error } = await client
      .from(TABLE)
      .insert({ key: PREFIX + code, value, updated_at: new Date().toISOString(), updated_by: "device_link" });
    if (!error) return reply(201, { ok: true, code, expiresInMs: LINK_TTL_MS });
    if (error.code !== "23505") break;
  }
  return unavailable();
}

/** Pi Browser. An app session cannot approve another one, so a link always starts from Pi. */
async function confirm(request: Request, client: AdminClient, code: string, approve: boolean, byLink: boolean) {
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  if (auth.actor.kind !== "pi" || verifyRequestSession(request)?.app) return reply(403, { ok: false, reason: "pi_browser_required" });
  const { uid, username } = auth.actor;
  if (overMemoryLimit(`link-confirm:${uid}`, 12, 60_000)) return rateLimitedReply(60);
  if (!CODE.test(code)) return invalid();
  const { link, failed } = await readLink(client, code);
  if (failed) return unavailable();
  // The same account may say yes again (the key did not reach the app, or the code is typed instead); no other can.
  if (!link || !(link.status === "pending" || (link.status === "approved" && link.uid === uid))) return invalid();
  // The key can only go back to an app with its own address.
  if (byLink && !link.app) return invalid();
  const key = approve && byLink ? randomBytes(32).toString("base64url") : undefined;
  if (approve) {
    const keyHash = key && sha256(key).toString("base64url");
    const moved = await advance(client, code, link.status, { ...link, status: "approved", uid, approvedAt: Date.now(), keyHash });
    if (moved.failed) return unavailable();
    if (!moved.won) return invalid();
  }
  return reply(200, { ok: true, device: link.device, username, app: link.app, key });
}

async function redeem(request: Request, client: AdminClient, code: string, verifier: unknown, key: unknown) {
  // Each phone asks 20 times a minute, and many can share one mobile network or Wi-Fi address.
  if (overMemoryLimit(`link-redeem:${clientIp(request)}`, 300, 60_000)) return rateLimitedReply(20);
  if (!CODE.test(code)) return invalid();
  const { link, failed } = await readLink(client, code);
  if (failed) return unavailable();
  if (!link || !matches(verifier, link.challenge)) return invalid();
  // Said yes from a link, but this is not (yet) the phone that has its key: it only waits.
  const waiting = link.status === "pending" || (link.status === "approved" && link.keyHash && !matches(key, link.keyHash));
  if (waiting) return reply(200, { ok: true, status: "pending" });
  if (link.status !== "approved" || !link.uid || !link.approvedAt) return invalid();

  const { user, failed: noUser } = await readPiUser(client, link.uid);
  if (noUser) return unavailable();
  if (!user) return invalid();
  if (user.verification_status === "suspended") return reply(403, { ok: false, reason: "suspended" });
  // "Sign out on every device" after the yes also cancels a link not used yet.
  const closedAt = user.session_valid_after ? Date.parse(user.session_valid_after) : NaN;
  if (closedAt >= link.approvedAt) return invalid();
  const iat = Date.now();
  const session = signSession({
    uid: user.pi_uid,
    username: user.username,
    exp: Math.floor(iat / 1000) + APP_SESSION_TTL_SECONDS,
    iat,
    app: true,
  });
  if (!session) return reply(503, { ok: false, reason: "session_secret_missing" });
  const { won, failed: notSaved } = await advance(client, code, "approved", { ...link, status: "used" });
  if (notSaved) return unavailable();
  if (!won) return invalid();
  const response = reply(200, { ok: true, status: "linked" });
  response.cookies.set(SESSION_COOKIE, session, sessionCookieOptions(APP_SESSION_TTL_SECONDS));
  return response;
}

export async function POST(request: Request) {
  if (!isTestnetEnv()) return reply(403, { ok: false, reason: "testnet_only" });
  if (isCrossSiteRequest(request)) return reply(403, { ok: false, reason: "cross_site" });
  const client = getSupabaseAdminClient();
  if (!client) return unavailable();
  const body = await readBody(request);
  if (!body) return reply(422, { ok: false, reason: "invalid_request" });
  const code = typeof body.code === "string" ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  switch (body.action) {
    case "start":
      return start(request, client, body.challenge);
    case "preview":
    case "approve":
      return confirm(request, client, code, body.action === "approve", body.via === "link");
    case "redeem":
      return redeem(request, client, code, body.verifier, body.key);
    default:
      return reply(422, { ok: false, reason: "invalid_request" });
  }
}
