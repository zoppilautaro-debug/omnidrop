package com.omnidrop.pi.rider;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;

import com.omnidrop.pi.rider.OrderAlertController.Alert;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.Test;

public class OrderAlertControllerTest {
    private final Set<String> heard = new HashSet<>();

    /** The ids that ring after an answer of the server with these ones. */
    private List<String> ringing(String... ids) {
        List<Alert> alerts = new ArrayList<>();
        for (String id : ids) alerts.add(new Alert(id, "order", true));
        return OrderAlertController.unanswered(alerts, heard).stream().map(alert -> alert.id).collect(Collectors.toList());
    }

    @Test
    public void whatWasAlreadyWaitingRingsToo() {
        assertEquals(Arrays.asList("OD-1", "OD-2"), ringing("OD-1", "OD-2"));
        // And it goes on ringing, answer after answer, until someone does something.
        assertEquals(Arrays.asList("OD-1", "OD-2"), ringing("OD-1", "OD-2"));
    }

    @Test
    public void anAnsweredOrderStaysQuietWhileItWaitsAndANewOneRings() {
        heard.add("OD-1");
        assertEquals(new ArrayList<>(), ringing("OD-1"));
        assertEquals(Arrays.asList("OD-2"), ringing("OD-1", "OD-2"));
        assertEquals(new HashSet<>(Arrays.asList("OD-1")), heard);
    }

    @Test
    public void theHornStartsSofterAndGoesUpToFull() {
        float[][] volumes = new float[3][];
        String[] roles = {"rider", "merchant", "customer"};
        long[] moments = {0, 2_999, 3_000, 4_999, 5_000, 600_000};
        for (int i = 0; i < roles.length; i++) {
            volumes[i] = new float[moments.length];
            for (int j = 0; j < moments.length; j++) volumes[i][j] = OrderAlertController.volume(roles[i], moments[j]);
        }
        assertArrayEquals(new float[] {0.25f, 0.25f, 0.25f, 0.25f, 1f, 1f}, volumes[0], 0f);
        assertArrayEquals(new float[] {0.40f, 0.40f, 1f, 1f, 1f, 1f}, volumes[1], 0f);
        assertArrayEquals(new float[] {1f, 1f, 1f, 1f, 1f, 1f}, volumes[2], 0f);
    }

    @Test
    public void whatLeavesTheListIsForgotten() {
        heard.addAll(Arrays.asList("OD-1", "OD-2"));
        assertEquals(new ArrayList<>(), ringing("OD-2"));
        assertEquals(new HashSet<>(Arrays.asList("OD-2")), heard);
        // End of the shift: nothing waits and nothing is remembered, so the next one starts ringing.
        ringing();
        assertEquals(new HashSet<>(), heard);
        assertEquals(Arrays.asList("OD-2"), ringing("OD-2"));
    }
}
