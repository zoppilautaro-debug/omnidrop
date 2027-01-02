package com.omnidrop.pi.rider;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Test;

public class AppUpdaterTest {
    private static final String RELEASES = "https://github.com/zoppilautaro-debug/omnidrop/releases/download/";

    @Test
    public void onlyAnInstallerOfOurReleases() {
        for (String file : new String[] {"omnidrop-cliente.apk", "omnidrop-comercios.apk", "omnidrop-pi-rider.apk"})
            for (String version : new String[] {"v1.5.5", "v2.0.0", "v10.20.300"})
                assertTrue(file, AppUpdater.ours(RELEASES + version + "/" + file));
        for (String url : new String[] {
            null, "", RELEASES, RELEASES + "v1.5.5/", RELEASES + "latest/omnidrop-cliente.apk",
            RELEASES + "v1.5.5/omnidrop-cliente.exe", RELEASES + "v1.5.5/../../../../otro/app/releases/download/v1.5.5/a.apk",
            RELEASES + "v1.5.5/a.apk?x=1", RELEASES + "v1.5.5/a.apk#x", RELEASES + "v1.5.5/sub/a.apk", RELEASES + "v1.5.5/%2e.apk",
            RELEASES.replace("https", "http") + "v1.5.5/omnidrop-cliente.apk",
            RELEASES.replace("github.com", "github.com.evil.com") + "v1.5.5/omnidrop-cliente.apk",
            RELEASES.replace("github.com", "github.com@evil.com") + "v1.5.5/omnidrop-cliente.apk",
            RELEASES.replace("zoppilautaro-debug", "otra-cuenta") + "v1.5.5/omnidrop-cliente.apk",
            "https://evil.com/?u=" + RELEASES + "v1.5.5/omnidrop-cliente.apk", "file:///data/local/tmp/omnidrop-cliente.apk",
        }) assertFalse(String.valueOf(url), AppUpdater.ours(url));
    }

    @Test
    public void theFileIsTheOneThePageNames() throws Exception {
        File file = File.createTempFile("update", ".apk");
        try {
            Files.write(file.toPath(), "abc".getBytes(StandardCharsets.UTF_8));
            assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", AppUpdater.sha256(file));
            // Its first digits are zeros: they are not lost.
            Files.write(file.toPath(), "hola 156".getBytes(StandardCharsets.UTF_8));
            assertEquals("0044385c702b6345706567dfd0100157865c977275fab23f975b4bf63bb67c5e", AppUpdater.sha256(file));
        } finally {
            assertTrue(file.delete());
        }
    }
}
