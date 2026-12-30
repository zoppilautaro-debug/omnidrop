import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isTestnetEnv } from "@/lib/system-config";
import { DEMO_RIDERS, getStore } from "@/lib/omnidrop/data";
import { isOpenStatus, isOwnStoreId } from "@/lib/omnidrop/own-stores";
import { ensureOwnStore, isOwnSignup, newStoreId } from "@/lib/omnidrop/own-stores-server";
import { isStrongKey, readSignup } from "@/lib/omnidrop/signup";
import { isRecord, overMemoryLimit, rateLimitedReply, readBody, reply, resolveActor } from "../orders/shared";
import { pilotAccounts } from "./pilot";

export const runtime = "nodejs";
const derive = promisify(scrypt);
const normalize = (s: string) => s.trim().replace(/^@/, "").toLowerCase();
const denied = () => reply(403, { ok: false, reason: "access_denied" });
const unavailable = () => reply(503, { ok: false, reason: "access_unavailable" });

// Private keys outside the /api/shared-state allowlist. Only a privileged reviewer
// can approve an application and assign the corresponding role and actor_id. A merchant
// also gets its own store at once, in review: it opens its panel to fill it in, with the
// role it already has, and nobody else sees it (lib/omnidrop/own-stores-server.ts).
export async function POST(request: Request) {
  if (!isTestnetEnv()) return denied();
  const client = getSupabaseAdminClient();
  if (!client) return unavailable();
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;
  if (actor.kind !== "pi") return denied();
  if (overMemoryLimit(`operator:${actor.uid}`, 15, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  if (!body) return denied();
  const { module, action, level, pin } = body;
  if ((module !== "merchant" && module !== "rider") ||
      (level !== "owner" && !(module === "merchant" && level === "employee")) ||
      typeof pin !== "string" || pin.length > 128 || !pin.trim()) return denied();

  const key = `operator_request:${module}:${actor.uid}`;
  const username = normalize(actor.username);
  if (action === "register") {
    const signup = readSignup(body);
    if (!signup || !isStrongKey(pin) || !username) return reply(422, { ok: false, reason: "invalid_request" });
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(pin, salt, 32) as Buffer).toString("hex");
    const actorId = module === "merchant" && level === "owner" ? newStoreId() : null;
    const { error } = await client.from("omnidrop_shared_state").insert({
      key, updated_by: actor.label,
      value: { uid: actor.uid, username, module, level, ...signup, ...(actorId && { actorId }), salt, hash,
        status: "pending", submittedAt: new Date().toISOString() },
    });
    if (error?.code === "23505") return reply(409, { ok: false, reason: "already_registered" });
    if (error) return unavailable();
    // If this one fails, the store is made when it is opened.
    if (actorId) await ensureOwnStore(client, actor.label, actor.uid);
    return reply(201, { ok: true, status: "pending", username, module, role: actor.role, actorId, level, uid: actor.uid });
  }

  if (action !== "login" || typeof body.username !== "string") return denied();
  const login = normalize(body.username);
  let credential;
  let own = false;
  const pilot = actor.role === "admin" ? pilotAccounts.get(login) : undefined;
  if (pilot) {
    if (pilot.module !== module || level !== "owner") return denied();
    credential = pilot;
  } else {
    if (login !== username) return denied();
    const { data, error } = await client.from("omnidrop_shared_state").select("value").eq("key", key).maybeSingle();
    if (error) return unavailable();
    const record: unknown = data?.value;
    if (!isRecord(record) || record.level !== level || record.uid !== actor.uid || record.module !== module ||
        record.username !== username || typeof record.salt !== "string" || typeof record.hash !== "string") return denied();
    // Its own store opens also before it is approved. Any other, once the team linked the account to it.
    own = isOwnSignup(record) && isOpenStatus(record.status);
    const linked = actor.role === module && actor.actorId !== null && record.actorId === actor.actorId;
    if (own ? actor.role === "merchant" && !linked : !linked || record.status !== "approved") return denied();
    credential = { actorId: actor.actorId ?? "", salt: record.salt, hash: record.hash };
  }
  const expected = Buffer.from(credential.hash, "hex");
  if (expected.length !== 32 || !timingSafeEqual(expected, await derive(pin, credential.salt, 32) as Buffer)) return denied();
  let { actorId } = credential;
  if (own) {
    const store = await ensureOwnStore(client, actor.label, actor.uid);
    if (typeof store === "string") return unavailable();
    actorId = store.id;
  }
  const exists = module === "merchant" ? isOwnStoreId(actorId) || getStore(actorId) : DEMO_RIDERS.some((r) => r.id === actorId);
  if (!exists) return denied();
  return reply(200, { ok: true, module, role: actor.role, actorId, level, uid: actor.uid });
}
