package com.omnidrop.pi.rider;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class AlertListenServiceTest {
    @Test
    public void theLongestSilenceOfThisTurnStays() {
        // The first answer starts it again, whatever was there before.
        assertEquals(0, AlertListenService.longest(900_000, 0, 5_000));
        assertEquals(10_000, AlertListenService.longest(0, 5_000, 15_000));
        // Fourteen minutes asleep: it stays there after the phone answers again.
        assertEquals(840_000, AlertListenService.longest(10_000, 15_000, 855_000));
        assertEquals(840_000, AlertListenService.longest(840_000, 855_000, 865_000));
        // Turned off and on: the clock starts from zero and the hours off do not count.
        assertEquals(840_000, AlertListenService.longest(840_000, 865_000, 30_000));
    }
}
