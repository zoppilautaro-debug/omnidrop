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
  // Bloque 6A: basic security headers for the HTTPS deploy. No
  // X-Frame-Options / frame-ancestors: Pi Browser embeds the app.
  // GPS only for the app itself (rider location); camera, microphone and
  // the browser Payment Request API are not used (Pi pays through its SDK).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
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
