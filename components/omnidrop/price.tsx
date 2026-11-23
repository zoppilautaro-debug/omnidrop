import { cn } from "@/lib/utils";
import { formatPi } from "@/lib/omnidrop/data";
import { useCurrency } from "@/lib/currency-context";

export function Price({ amount, className }: { amount: number; className?: string }) {
  const { formatLocal } = useCurrency();
  return (
    <span className={cn("whitespace-nowrap font-semibold tabular-nums", className)}>
      <span aria-hidden="true">{"\u03C0 "}</span>
      <span className="sr-only">Test-Pi </span>
      {formatPi(amount)}
      <span className="text-muted-foreground ml-1 text-xs">({formatLocal(amount)})</span>
    </span>
  );
}
