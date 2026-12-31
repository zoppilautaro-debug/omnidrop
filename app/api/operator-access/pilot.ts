/**
 * Server-only Testnet aliases for verified Pi admins. No Pi user or role is created.
 * Their keys are not in the code: OMNIDROP_PILOT_KEYS, a server variable, carries the salt and
 * the scrypt hash of each one: {"greenleaf":"<salt>:<hash>",…}. An alias without its key does not open.
 */
const PILOT_ALIASES: Record<string, { module: "merchant" | "rider"; actorId: string }> = {
  greenleaf: { module: "merchant", actorId: "greenleaf" },
  cornerrx: { module: "merchant", actorId: "cornerrx" },
  risebake: { module: "merchant", actorId: "risebake" },
  pawsome: { module: "merchant", actorId: "pawsome" },
  sparkgear: { module: "merchant", actorId: "sparkgear" },
  polarscoop: { module: "merchant", actorId: "polarscoop" },
  rider_demo: { module: "rider", actorId: "rider-demo-001" },
};

export function pilotAccount(login: string) {
  const alias = Object.hasOwn(PILOT_ALIASES, login) ? PILOT_ALIASES[login] : null;
  if (!alias) return undefined;
  let keys: unknown = null;
  try {
    keys = JSON.parse(process.env.OMNIDROP_PILOT_KEYS || "{}");
  } catch {
    // A variable written wrong opens nothing.
  }
  const saved = typeof keys === "object" && keys !== null ? (keys as Record<string, unknown>)[login] : null;
  const [, salt = "", hash = ""] = /^([0-9a-f]{32,}):([0-9a-f]{64})$/.exec(typeof saved === "string" ? saved : "") ?? [];
  return { ...alias, salt, hash };
}
