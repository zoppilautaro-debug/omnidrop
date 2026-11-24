"use client";

import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { STORES } from "@/lib/omnidrop/data";
import { cn } from "@/lib/utils";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";

export function MerchantView() {
  const { orders, markReady } = useOmnidrop();
  const [storeId, setStoreId] = useState<string>("all");

  const inStore = orders.filter((o) => storeId === "all" || o.storeId === storeId);
  const incoming = inStore.filter((o) => o.status === "new");
  const handedOff = inStore.filter((o) => o.status !== "new").slice(0, 6);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-bold">Incoming orders</h2>
        <p className="text-sm text-muted-foreground">
          Pack each order, then mark it Ready so a rider can pick it up.
        </p>
      </div>

      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        role="group"
        aria-label="Filter by store"
      >
        {[{ id: "all", name: "All stores" }, ...STORES].map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStoreId(s.id)}
            aria-pressed={storeId === s.id}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors",
              storeId === s.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {s.name}
          </button>
        ))}
      </div>

      <section aria-labelledby="merchant-new" className="flex flex-col gap-3">
        <h3 id="merchant-new" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Waiting to be packed ({incoming.length})
        </h3>
        {incoming.length === 0 ? (
          <Empty className="rounded-2xl border border-dashed border-border">
            <EmptyHeader>
              <EmptyTitle>No new orders</EmptyTitle>
              <EmptyDescription>New customer orders will appear here right away.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          incoming.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              footer={
                <div className="flex flex-col gap-3">
                  <OrderSettlement order={order} role="merchant" />
                  <Button onClick={() => markReady(order.id)} className="w-full">
                    <PackageCheck className="size-4" aria-hidden="true" />
                    Mark as Ready
                  </Button>
                </div>
              }
            />
          ))
        )}
      </section>

      {handedOff.length > 0 && (
        <section aria-labelledby="merchant-done" className="flex flex-col gap-3">
          <h3 id="merchant-done" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Handed off
          </h3>
          {handedOff.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              footer={<OrderSettlement order={order} role="merchant" />}
            />
          ))}
        </section>
      )}
    </div>
  );
}
