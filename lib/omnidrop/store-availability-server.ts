import { isRecord, type AdminClient, type JsonRecord } from "@/app/api/orders/shared";
import { withStandardHours, type Operations } from "@/lib/omnidrop/store-availability";
import { isDemoLocalEnv } from "@/lib/system-config";

// A successful read with no hours means manual mode. A failed read is never an open store.
export async function readStoreOperations(client: AdminClient) {
  try {
    const { data, error } = await client.from("omnidrop_shared_state")
      .select("key,value").in("key", ["platform_config", "merchant_operations"]);
    if (error || !Array.isArray(data)) return null;
    const rows = new Map<string, JsonRecord>();
    for (const row of data) {
      if (!isRecord(row.value)) return null;
      rows.set(row.key, row.value);
    }
    const platform = rows.get("platform_config") ?? {};
    const operations = rows.get("merchant_operations") ?? {};
    const statuses = platform.actorStatuses ?? {};
    if (!isRecord(statuses)) return null;
    const actorStatuses = Object.fromEntries(Object.entries(statuses)
      .filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
    const fields = ["storePauses", "storeClosures", "storeSchedules", "storeOpeningStates"] as const;
    if (fields.some(key => key in operations && !isRecord(operations[key]))) return null;
    const hours = Object.fromEntries(fields.map(key => [key, operations[key] ?? {}])) as Pick<Operations, typeof fields[number]>;
    // The local demo has no hours, so it can be tried at any time.
    if (!isDemoLocalEnv()) hours.storeSchedules = withStandardHours(hours.storeSchedules);
    return { platform, operations, actorStatuses, hours };
  } catch {
    return null;
  }
}

export const unavailableStoreResponse = {
  ok: false, reason: "availability_unavailable",
  message: "No pudimos verificar la disponibilidad del comercio. Intentá nuevamente.",
};