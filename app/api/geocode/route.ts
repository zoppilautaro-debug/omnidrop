import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { readCoveredPoint } from "@/lib/omnidrop/data";
import {
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  reply,
  resolveActor,
  text,
} from "@/app/api/orders/shared";
import { isDemoLocalEnv } from "@/lib/system-config";

/**
 * POST /api/geocode { address } — finds a typed address on the map with
 * OpenStreetMap's search (Nominatim), inside the active city only. It only
 * places the map: the customer still confirms the exact point by hand.
 *
 * It goes through the server so the search service never sees the customer's
 * device or account: just the address and the city. Nothing is stored.
 * Needs a verified Pi session (or the demo sync key). Nominatim allows one
 * search per second for the whole app, so the limits are per user and global.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SEARCH_URL = "https://nominatim.openstreetmap.org/search";

export async function POST(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const address = text((await readBody(request))?.address)?.trim().slice(0, 160);
  if (!address) return reply(422, { ok: false, reason: "invalid_address" });
  if (!isDemoLocalEnv() && overMemoryLimit(`geocode:${auth.actor.label}`, 10, 60_000)) return rateLimitedReply(60);
  if (overMemoryLimit("geocode", 1, 1_000)) return rateLimitedReply(1);

  const { center, maxRadiusKm, name, country } = ACTIVE_CITY;
  const latitudeSpan = maxRadiusKm / 111;
  const longitudeSpan = latitudeSpan / Math.cos((center.latitude * Math.PI) / 180);
  const query = new URLSearchParams({
    q: address.toLowerCase().includes(name.toLowerCase()) ? address : `${address}, ${name}, ${country}`,
    format: "jsonv2",
    limit: "1",
    bounded: "1",
    viewbox: [
      center.longitude - longitudeSpan,
      center.latitude + latitudeSpan,
      center.longitude + longitudeSpan,
      center.latitude - latitudeSpan,
    ].join(","),
  });
  try {
    const response = await fetch(`${SEARCH_URL}?${query}`, {
      headers: { "User-Agent": "OmniDrop/1.0 (address search)", Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return reply(502, { ok: false, reason: "geocoder_unavailable" });
    const results: unknown = await response.json();
    const first = Array.isArray(results) && isRecord(results[0]) ? results[0] : null;
    const point = first && readCoveredPoint({ latitude: Number(first.lat), longitude: Number(first.lon) });
    return point ? reply(200, { ok: true, point }) : reply(404, { ok: false, reason: "address_not_found" });
  } catch {
    return reply(502, { ok: false, reason: "geocoder_unavailable" });
  }
}
