export const dynamic = "force-dynamic";

// Public Testnet validation text, kept for deployments awaiting configuration.
const TESTNET_VALIDATION_KEY = "6d8e906b984c72c757236fdd16cb1b565e9b4c46ceea1e4c3a34f2613bf927d5c26495b85e3ef4d98004daad25be7933a233793e65cd695d764e8b72c1c3903d";

export function GET() {
  const key = process.env.PI_VALIDATION_KEY?.trim() || TESTNET_VALIDATION_KEY;
  return new Response(key, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
