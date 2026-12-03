/**
 * F6.1: which step of the rider onboarding modal (install, then link the
 * OmniDrop π Rider app once) shows on the rider's main screen.
 *
 * Shown only to real riders (Pi session on Testnet, not the demo) whose phone
 * never gave a sign of life (lastSeenAt missing). The server marks "linked"
 * as soon as a credential is generated, so only the app's first signal
 * (lastSeenAt) closes it. While the status is unknown or the database needs
 * an update, nothing is shown (never blocks a rider on a server problem).
 */

export type RiderOnboardingStep = "hidden" | "install" | "link" | "waiting" | "done";

export interface RiderOnboardingInput {
  /** Real rider: Pi session, Testnet, role rider. */
  eligible: boolean;
  /** Last /api/rider-device/status answer; null while unknown or failed. */
  status: { lastSeenAt?: number | null; schemaUpdateRequired?: boolean; reason?: string } | null;
  /** "Ahora no" tapped in this session. */
  dismissed: boolean;
  /** "Ya descargué e instalé la app en este celular" checked. */
  installConfirmed: boolean;
  /** A credential is already generated and waiting for the app (survives reloads). */
  hasCredential: boolean;
}

export function riderOnboardingStep(input: RiderOnboardingInput): RiderOnboardingStep {
  const { eligible, status } = input;
  if (!eligible || !status || status.reason || status.schemaUpdateRequired) return "hidden";
  if (typeof status.lastSeenAt === "number" && status.lastSeenAt > 0) return "done";
  if (input.dismissed) return "hidden";
  if (input.hasCredential) return "waiting";
  return input.installConfirmed ? "link" : "install";
}

/** F6.1: how often the modal asks the server whether the app signalled. */
export const ONBOARDING_POLL_MS = 5_000;
