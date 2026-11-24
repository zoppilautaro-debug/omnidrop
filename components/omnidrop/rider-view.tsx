"use client";

import { Bike, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { DEMO_RIDERS } from "@/lib/omnidrop/data";
import { usePlatformConfig } from "@/contexts/platform-config-context";

export function RiderView() {
  const { orders, claimOrder, markDelivered } = useOmnidrop();
  const { isActorActive } = usePlatformConfig();
  const activeRiders = DEMO_RIDERS.filter((rider) => isActorActive(rider.id));

  const myDeliveries = orders.filter((o) => o.status === "ready" && o.claimed);
  const available = orders.filter((o) => o.status === "ready" && !o.claimed);
  const completed = orders.filter((o) => o.status === "delivered").slice(0, 6);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-bold">Deliveries</h2>
        <p className="text-sm text-muted-foreground">
          Claim a ready order, drop it off, then mark it Delivered.
        </p>
      </div>

      {myDeliveries.length > 0 && (
        <section aria-labelledby="rider-active" className="flex flex-col gap-3">
          <h3 id="rider-active" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            On your route ({myDeliveries.length})
          </h3>
          {myDeliveries.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              footer={
                <Button onClick={() => markDelivered(order.id)} className="w-full">
                  <CircleCheck className="size-4" aria-hidden="true" />
                  Mark as Delivered
                </Button>
              }
            />
          ))}
        </section>
      )}

      <section aria-labelledby="rider-ready" className="flex flex-col gap-3">
        <h3 id="rider-ready" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Ready for pickup ({available.length})
        </h3>
        {activeRiders.length === 0 && (
          <p role="status" className="rounded-xl bg-secondary px-4 py-3 text-sm">
            All demo riders are paused. New deliveries cannot be claimed.
          </p>
        )}
        {available.length === 0 ? (
          <Empty className="rounded-2xl border border-dashed border-border">
            <EmptyHeader>
              <EmptyTitle>Nothing to pick up</EmptyTitle>
              <EmptyDescription>
                Orders show up here as soon as a merchant marks them Ready.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          available.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              footer={
                <div className="flex flex-col gap-3">
                  <OrderSettlement order={order} role="rider" />
                  <Button
                    variant="outline"
                    onClick={() => claimOrder(order.id)}
                    disabled={activeRiders.length === 0}
                    className="w-full"
                  >
                    <Bike className="size-4" aria-hidden="true" />
                    Claim this order
                  </Button>
                </div>
              }
            />
          ))
        )}
      </section>

      {completed.length > 0 && (
        <section aria-labelledby="rider-done" className="flex flex-col gap-3">
          <h3 id="rider-done" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Completed
          </h3>
          {completed.map((order) => (
            <OrderCard key={order.id} order={order} />
          ))}
        </section>
      )}
    </div>
  );
}
