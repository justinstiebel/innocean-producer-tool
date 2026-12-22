import { formatMoney } from "@/lib/domain";

// In side-by-side tables: the full figure, or thousands where the screen is
// too narrow to put the vendors next to each other.
export function TableMoney({ amount, currency }: { amount: number; currency: string }) {
  const full = formatMoney(amount, currency);
  if (Math.abs(amount) < 10_000) return full;
  return (
    <>
      <span className="m-full">{full}</span>
      <span className="m-short">{formatMoney(Math.round(amount / 1000), currency)}k</span>
    </>
  );
}
