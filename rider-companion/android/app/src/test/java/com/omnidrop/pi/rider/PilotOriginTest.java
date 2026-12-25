package com.omnidrop.pi.rider;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PilotOriginTest {
    private static final String HOST = "omnidrop-git-testnet-taro-36e3.vercel.app";

    @Test
    public void onlyThePilotStaysInside() {
        assertEquals("https://" + HOST + "/", PilotOrigin.HOME);
        for (String path : new String[] {"", "/", "/merchant?demo=1", "/rider#x", "/admin", ":443/"})
            assertTrue(path, PilotOrigin.matches("https://" + HOST + path));
        for (String url : new String[] {
            null, "", "http://" + HOST + "/", "https://" + HOST + ":8443/", "https://" + HOST + ".evil.com/",
            "https://evil.com/" + HOST, "https://evil.com/?u=https://" + HOST, "https://" + HOST + "@evil.com/",
            "https://user@" + HOST + "/", "https://evil.com\\@" + HOST + "/", "https://omnidrop-iota.vercel.app/",
            "file:///data/data/com.omnidrop.pi.rider/shared_prefs/CapacitorStorage.xml", "content://x/y",
            "javascript:alert(1)", "data:text/html,x", "about:blank", "blob:https://" + HOST + "/x",
            "intent://" + HOST + "#Intent;scheme=https;end", "pi://" + HOST + "/",
        }) assertFalse(String.valueOf(url), PilotOrigin.matches(url));
    }

    @Test
    public void piLinksOnlyOpenThePilot() {
        assertTrue(PilotOrigin.matchesPiLink("pi://" + HOST + "/merchant"));
        assertFalse(PilotOrigin.matchesPiLink("pi://wallet.pinet.com/"));
        assertFalse(PilotOrigin.matchesPiLink("https://" + HOST + "/"));
    }
}
