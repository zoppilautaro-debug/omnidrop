import { cn } from "@/lib/utils";
import { formatPi } from "@/lib/omnidrop/data";

export function Price({ amount, className }: { amount: number; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap font-semibold tabular-nums", className)}>
      <span aria-hidden="true">{"\u03C0 "}</span>
      <span className="sr-only">Test-Pi </span>
      {formatPi(amount)}
    </span>
  );
}
