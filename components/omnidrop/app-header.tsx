"use client";

import { Wallet } from "lucide-react";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";

const SYNC_LABEL = {
  saved: "Saved to your Pi account",
  saving: "Saving...",
  offline: "Not saved yet - retrying",
} as const;

export function AppHeader() {
  const { user } = usePiAuth();
  const { balance, sync } = useOmnidrop();
  const connected = user !== null;

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-col">
          <h1 className="text-lg font-bold leading-none tracking-tight">Omnidrop</h1>
          <p className="mt-1 text-xs text-muted-foreground" role="status">
            {SYNC_LABEL[sync]}
          </p>
        </div>

        <div
          className="flex items-center gap-2 rounded-full border border-border bg-secondary py-1.5 pl-2.5 pr-3"
          aria-label={connected ? `Pi wallet connected as ${user?.username}` : "Pi wallet in preview mode"}
        >
          <span className="relative flex size-2.5" aria-hidden="true">
            <span
              className={
                connected
                  ? "absolute inline-flex size-full rounded-full bg-primary opacity-60 motion-safe:animate-ping"
                  : "hidden"
              }
            />
            <span
              className={
                connected
                  ? "relative inline-flex size-2.5 rounded-full bg-primary"
                  : "relative inline-flex size-2.5 rounded-full bg-warning"
              }
            />
          </span>
          <Wallet className="size-4 text-muted-foreground" aria-hidden="true" />
          <div className="flex flex-col leading-tight">
            <span className="max-w-24 truncate text-xs font-semibold">
              {connected ? `@${user?.username}` : "Preview mode"}
            </span>
            <span className="text-xs text-muted-foreground">
              <Price amount={balance} /> Test
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
