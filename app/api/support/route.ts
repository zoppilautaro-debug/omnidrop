import { randomBytes } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isTestnetEnv } from "@/lib/system-config";
import { cleanText } from "@/lib/omnidrop/own-stores";
import { changeRow } from "@/lib/omnidrop/own-stores-server";
import { readPhoneReport } from "@/lib/omnidrop/phone-report";
import {
  ID_PATTERN,
  isCrossSiteRequest,
  isRecord,
  isStaff,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  reply,
  resolveActor,
  text,
  type AdminClient,
  type JsonRecord,
} from "../orders/shared";

/**
 * /api/support — the problems with the sound or the app that riders and merchants report (v1.5.2), with what their
 * phone says of itself. The other requests of Help still live in the browser that sends them.
 *
 * GET             what this account reported, with the answers.
 * GET ?inbox=1    the latest of everybody: only the team, and never with a session of the Android apps.
 * POST { action: "report", source, details, phone, actorId }
 * POST { action: "review" | "reply" | "resolve", id, text }   the team, as in the inbox of /admin.
 *
 * Who reports is the verified session; `actorId` (which store or rider) only counts when the team tests a panel.
 * One private row per report in omnidrop_shared_state, which /api/shared-state does not serve. Only in the pilot:
 * the apps live there, and Mainnet has no inbox yet.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const PREFIX = "support_ticket:";
const LIST_LIMIT = 100;
const TEXT_MAX = 500;
const REPLIES_MAX = 20;
/** What one account may have without an answer. */
const OPEN_MAX = 10;
const unavailable = () => reply(503, { ok: false, reason: "support_unavailable" });
const invalid = () => reply(422, { ok: false, reason: "invalid_request" });

async function open(request: Request) {
  if (!isTestnetEnv()) return { response: reply(403, { ok: false, reason: "testnet_only" }) };
  if (isCrossSiteRequest(request)) return { response: reply(403, { ok: false, reason: "cross_site" }) };
  const client = getSupabaseAdminClient();
  if (!client) return { response: unavailable() };
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth;
  const { actor } = auth;
  if (actor.kind !== "pi") return { response: reply(403, { ok: false, reason: "pi_session_required" }) };
  return { client, actor, team: isStaff(actor) && !actor.app };
}

/** Newest first: the ones of an account, or all. Null when they could not be read. */
async function readTickets(client: AdminClient, uid?: string): Promise<JsonRecord[] | null> {
  const rows = client.from(TABLE).select("value").like("key", `${PREFIX}%`);
  const { data, error } = await (uid ? rows.eq("value->>uid", uid) : rows).order("updated_at", { ascending: false }).limit(LIST_LIMIT);
  if (error) return null;
  return data.flatMap(({ value }) => {
    if (!isRecord(value)) return [];
    const { uid: _uid, ...ticket } = value;
    return [ticket];
  });
}

export async function GET(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor, team } = opened;
  const inbox = new URL(request.url).searchParams.has("inbox");
  if (inbox && !team) return reply(403, { ok: false, reason: "role_forbidden" });
  const tickets = await readTickets(client, inbox ? undefined : actor.uid);
  return tickets ? reply(200, { ok: true, tickets }) : unavailable();
}

export async function POST(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor, team } = opened;
  const body = await readBody(request);
  if (!body) return invalid();

  if (body.action === "report") {
    const source = body.source === "merchant" || body.source === "rider" ? body.source : null;
    const details = cleanText(body.details, 0, TEXT_MAX);
    const phone = readPhoneReport(body.phone);
    if (!source || details === null || !phone) return invalid();
    if (overMemoryLimit(`support:${actor.uid}`, 5, 10 * 60_000)) return rateLimitedReply(600);
    const mine = await readTickets(client, actor.uid);
    if (!mine) return unavailable();
    if (mine.filter((ticket) => !ticket.resolvedAt).length >= OPEN_MAX) return rateLimitedReply(3600);
    const sent = isStaff(actor) ? text(body.actorId) : null;
    const actorId = actor.role === source ? actor.actorId : sent && ID_PATTERN.test(sent) ? sent : null;
    const id = `TICKET-${randomBytes(4).toString("hex").toUpperCase()}`;
    const value = {
      id, uid: actor.uid, user: actor.username, source, details, phone, createdAt: Date.now(),
      ...(actorId && { [source === "rider" ? "riderId" : "storeId"]: actorId }),
    };
    const { error } = await client.from(TABLE).insert({
      key: PREFIX + id, value, updated_at: new Date().toISOString(), updated_by: actor.label,
    });
    return error ? unavailable() : reply(201, { ok: true, id });
  }

  const { action } = body;
  if (action !== "review" && action !== "reply" && action !== "resolve") return invalid();
  if (!team) return reply(403, { ok: false, reason: "role_forbidden" });
  const id = text(body.id);
  const answer = action === "reply" ? cleanText(body.text, 1, TEXT_MAX) : "";
  if (!id || !ID_PATTERN.test(id) || answer === null) return invalid();
  const now = Date.now();
  let changed = false;
  const done = await changeRow(client, actor.label, PREFIX + id, (ticket) => {
    changed = ticket !== null && !ticket.resolvedAt;
    if (!ticket || !changed) return null;
    if (action === "review") return { ...ticket, reviewStartedAt: now };
    if (action === "resolve") return { ...ticket, resolvedAt: now };
    const author = `operators.roles.${actor.role === "admin" ? "owner" : actor.role}`;
    const replies = Array.isArray(ticket.replies) ? ticket.replies : [];
    return { ...ticket, replies: [...replies, { id: `REPLY-${now}`, author, text: answer, at: now }].slice(-REPLIES_MAX) };
  });
  if (!done) return unavailable();
  return changed ? reply(200, { ok: true }) : reply(409, { ok: false, reason: "ticket_closed" });
}
