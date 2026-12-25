package com.omnidrop.pi.rider;

import java.net.URI;

/** The only website OmniDropWebActivity may show: the Testnet pilot, the same address the GPS service uses. */
final class PilotOrigin {
    static final String HOME = RiderTrackingService.API_BASE + "/";
    static final String HOST = URI.create(RiderTrackingService.API_BASE).getHost();

    private PilotOrigin() {}

    /** Exact HTTPS origin: no other host, port, user info or scheme. Anything malformed is refused. */
    static boolean matches(String url) {
        return matches(url, "https");
    }

    /** pi://<pilot>/...: the same page, for Pi Browser. */
    static boolean matchesPiLink(String url) {
        return matches(url, "pi");
    }

    private static boolean matches(String url, String scheme) {
        if (url == null) return false;
        try {
            URI uri = new URI(url);
            return scheme.equalsIgnoreCase(uri.getScheme()) && HOST.equalsIgnoreCase(uri.getHost())
                    && uri.getRawUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
        } catch (Exception error) {
            return false;
        }
    }
}
