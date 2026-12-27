package com.omnidrop.pi.rider;

import java.net.URI;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The only website OmniDropWebActivity may show: the Testnet pilot, the same address the GPS service uses. */
final class PilotOrigin {
    static final String HOME = RiderTrackingService.API_BASE + "/";
    static final String HOST = URI.create(RiderTrackingService.API_BASE).getHost();
    /** The page with the key of linkKey(). The "?" makes it always a new load, and the server never sees what follows "#". */
    static final String LINKED = HOME + "?#linked=";
    private static final Pattern LINK = Pattern.compile("omnidrop(?:-store|-rider)?://linked/?\\?k=([A-Za-z0-9_-]{43})");

    private PilotOrigin() {}

    /** Exact HTTPS origin: no other host, port, user info or scheme. Anything malformed is refused. */
    static boolean matches(String url) {
        return matches(url, "https");
    }

    /** pi://<pilot>/...: the same page, for Pi Browser. */
    static boolean matchesPiLink(String url) {
        return matches(url, "pi");
    }

    /** The key of a yes given in Pi Browser (app/api/device-link), or null. Worth nothing without the code this phone asked for. */
    static String linkKey(String url) {
        Matcher link = LINK.matcher(url == null ? "" : url);
        return link.matches() ? link.group(1) : null;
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
