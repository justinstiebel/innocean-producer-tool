import { AS_BID, citiesIn, whatIfBids, type WhatIfBid } from "./bids";

// The what-if results as text for the assistant, so it quotes the tool's
// figures instead of working out its own.
export function whatIfText(bids: WhatIfBid[], money: (n: number) => string, href: string): string | null {
  const plain = whatIfBids(bids, AS_BID);
  if (plain.length < 2) return null;
  const perDay = plain.map((c) => `${c.company} ${c.days ? `${money(c.after / c.days)} a shoot day (${c.bidCity ?? "city not set"}, ${c.days} days)` : "no shoot days recorded"}`).join("; ");
  const cities = citiesIn(bids).map(({ city, from }) => {
    const cols = whatIfBids(bids, { ...AS_BID, city });
    return `- Everyone in ${city} (figures from ${from.join(", ")}): ${cols
      .map((c) => `${c.company} ${money(c.after)}${c.basis === "quoted" ? " (their own price for it)" : ""}${c.assumed > 0 ? ` (${money(c.assumed)} of it ASSUMED)` : ""}`)
      .join("; ")}`;
  });
  return `## What if (worked out by the tool, not offers)
Totals as bid, per shoot day: ${perDay}.
${cities.length > 1 ? `${cities.join("\n")}\n` : ""}Use these figures for "what if" questions, never your own estimate, and always say which part is assumed. The vendor has to bid again for a real price. To play with city, days and lines, link to ${href} (add &city=NAME or &days=N to open it set up).`;
}
