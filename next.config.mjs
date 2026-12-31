// Without its environment a published build would fall back to the local demo, whose
// shared test key opens every order: on Vercel it does not get published at all.
if (process.env.VERCEL && !["pi_testnet", "pi_mainnet"].includes(process.env.NEXT_PUBLIC_OMNIDROP_ENV ?? "")) {
  throw new Error("NEXT_PUBLIC_OMNIDROP_ENV must be pi_testnet or pi_mainnet to publish OmniDrop.")
}
// Sessions are signed with their own key, never with one that opens something else.
if (process.env.VERCEL && !process.env.OMNIDROP_SESSION_SECRET) {
  throw new Error("OMNIDROP_SESSION_SECRET is needed to publish OmniDrop.")
}

// Who may show the app inside a frame: itself, Pi Browser and its two PiNet addresses
// (Mainnet and the pilot). A new address in the Developer Portal has to be added here.
const contentSecurityPolicy = [
  "frame-ancestors 'self' https://omnidrop9610.pinet.com https://omnidrop0045.pinet.com https://app-cdn.minepi.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ")

/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    // The build must fail on type errors (Phase 3).
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    // The styles travel inside the page: nothing is painted until they are here, and
    // meanwhile the white of PiNet, which frames the app, would show through.
    inlineCss: true,
  },
  // Bloque 6A: basic security headers for the HTTPS deploy. No X-Frame-Options:
  // it cannot name the pages of Pi that embed the app (frame-ancestors does).
  // GPS only for the app itself (rider location); camera, microphone and
  // the browser Payment Request API are not used (Pi pays through its SDK).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(), microphone=(), payment=()",
          },
        ],
      },
    ]
  },
}

export default nextConfig
