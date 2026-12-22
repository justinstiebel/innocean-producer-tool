// What if usage runs longer, or in more countries or media? Works on the
// rights already bought or offered on the job. A price agreed in the renewal
// terms is used as it stands; everything else is pro rata and marked assumed.

import type { BuyoutKind } from "@/lib/database.types";

export type Right = {
  id: string;
  name: string;
  kind: BuyoutKind;
  bidId: string | null; // the bid it is offered in; null: already in the tracker
  from: string | null; // that bid's vendor
  fee: number | null;
  media: string[];
  territories: string | null;
  months: number | null; // null: no end date, or not known
  endless: boolean;
  terms: string | null;
};

export type UsageScenario = {
  extraMonths: number;
  countries: string[]; // to add
  regionShare: number; // percent of the fee per country, where the fee covers a region
  media: string[]; // to add
  leaveOut: string[]; // rights this doesn't apply to
};

export type UsageCost = { amount: number; assumed: boolean; why: string } | null;
export type UsageRow = { right: Right; time: UsageCost; area: UsageCost; byRegion: boolean; media: UsageCost; total: number; assumed: number; unknown: string | null };

const cents = (n: number) => Math.round(n * 100) / 100;

function amountOf(text: string): number | null {
  let t = text.replace(/\s/g, "");
  // 43.500 and 43,500 are thousands; 43500,50 and 43500.50 are decimals.
  t = t.replace(/[.,](?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// "+12 months for 80% of the fee", "2nd year: € 43,500". Anything with more
// than one price, or no period, is left for a person to read.
export function readTerms(terms: string | null): { months: number; share?: number; amount?: number } | null {
  if (!terms) return null;
  const span = terms.match(/(\d{1,2})\s*(?:-\s*)?(months?|monate?|years?|jahre?)\b/i);
  const second = /\b(2nd|second|zweites|another|further|weiteres)\s+(year|jahr)/i.test(terms);
  const months = span && !second ? Number(span[1]) * (/^(y|j)/i.test(span[2]) ? 12 : 1) : second ? 12 : null;
  if (!months) return null;
  const shares = [...terms.matchAll(/(\d{1,3}(?:[.,]\d+)?)\s*%/g)];
  const amounts = [...terms.matchAll(/(?:€|EUR)\s*(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)\s*(?:€|EUR)/gi)];
  if (shares.length === 1 && !amounts.length) return { months, share: Number(shares[0][1].replace(",", ".")) / 100 };
  if (amounts.length === 1 && !shares.length) {
    const amount = amountOf(amounts[0][1] ?? amounts[0][2]);
    return amount ? { months, amount } : null;
  }
  return null;
}

export function countriesOf(territories: string | null): string[] {
  return (territories ?? "").split(/[,;\n]|\s+(?:and|und)\s+|\s*\+\s*/).map((s) => s.trim()).filter(Boolean);
}

const has = (list: string[], v: string) => list.some((x) => x.trim().toLowerCase() === v.trim().toLowerCase());
// A region can't be split into a fee per country; what lies inside it is covered.
const REGION = /\b(europe|europa|eu|eea|emea|dach|benelux|nordics?|scandinavia|asia|apac|africa|middle east|(north|south|latin) america)\b/i;
const IN_REGION: [RegExp, string[]][] = [
  [/\b(europe|europa|emea)\b/i, "albania austria belgium bosnia bulgaria croatia cyprus czechia|czech republic|denmark estonia finland france germany greece hungary iceland ireland italy kosovo latvia lithuania luxembourg malta montenegro netherlands|north macedonia|norway poland portugal romania serbia slovakia slovenia spain sweden switzerland uk|united kingdom|turkey ukraine".split(/\|| (?!republic|kingdom|macedonia)/)],
  [/\b(eu|eea)\b/i, "austria belgium bulgaria croatia cyprus czechia|czech republic|denmark estonia finland france germany greece hungary ireland italy latvia lithuania luxembourg malta netherlands poland portugal romania slovakia slovenia spain sweden".split(/\|| (?!republic)/)],
  [/\bdach\b/i, ["germany", "austria", "switzerland"]],
  [/\bbenelux\b/i, ["belgium", "netherlands", "luxembourg"]],
];
const inRegion = (territories: string, country: string) => IN_REGION.some(([r, list]) => r.test(territories) && list.includes(country.trim().toLowerCase()));

const WORLD = /\b(world\s?wide|worldwide|weltweit|global|all countries)\b/i;

export function whatIfUsage(rights: Right[], s: UsageScenario): UsageRow[] {
  return rights.map((right) => {
    const row: UsageRow = { right, time: null, area: null, byRegion: false, media: null, total: 0, assumed: 0, unknown: null };
    if (s.leaveOut.includes(right.id)) return row;
    const { fee } = right;

    if (s.extraMonths > 0) {
      const t = readTerms(right.terms);
      if (right.endless) row.time = { amount: 0, assumed: false, why: "no end date, already covered" };
      else if (t?.amount || (t?.share && fee != null)) {
        const price = t.amount ?? t.share! * fee!;
        const periods = s.extraMonths / t.months;
        const whole = Number.isInteger(periods);
        row.time = { amount: cents(price * periods), assumed: !whole, why: whole ? `${right.bidId ? "offered" : "agreed"}: ${right.terms}` : `share of the ${right.bidId ? "offered" : "agreed"} price: ${right.terms}` };
      } else if (fee != null && right.months) row.time = { amount: cents((fee / right.months) * s.extraMonths), assumed: true, why: `today's fee per month, ${right.months} months bought` };
      else row.unknown = fee == null ? "no fee recorded" : "no end date recorded";
    }

    const covered = countriesOf(right.territories);
    const newCountries = WORLD.test(right.territories ?? "") ? [] : s.countries.filter((c) => !has(covered, c) && !inRegion(right.territories ?? "", c));
    if (s.countries.length) {
      if (!newCountries.length) row.area = { amount: 0, assumed: false, why: "already covered" };
      else if (fee == null) row.unknown = "no fee recorded";
      else if (!covered.length || REGION.test(right.territories!)) {
        row.byRegion = true;
        row.area = { amount: cents(fee * (s.regionShare / 100) * newCountries.length), assumed: true, why: `${s.regionShare}% of the fee per country, ${covered.length ? `today's fee is for ${right.territories}` : "no territory recorded"}` };
      } else {
        const base = covered.length;
        row.area = { amount: cents((fee / base) * newCountries.length), assumed: true, why: covered.length > 1 ? `today's fee per country, ${covered.length} listed` : `same fee again as for ${covered[0]}` };
      }
    }

    const newMedia = right.media.includes("all") ? [] : s.media.filter((m) => !right.media.includes(m));
    if (s.media.length) {
      if (!newMedia.length) row.media = { amount: 0, assumed: false, why: "already covered" };
      else if (fee == null) row.unknown = "no fee recorded";
      else row.media = { amount: cents((fee / Math.max(1, right.media.length)) * newMedia.length), assumed: true, why: `today's fee per medium, ${right.media.length || "none"} recorded` };
    }

    const parts = [row.time, row.area, row.media].filter((p): p is NonNullable<UsageCost> => p != null);
    row.total = cents(parts.reduce((a, p) => a + p.amount, 0));
    row.assumed = cents(parts.filter((p) => p.assumed).reduce((a, p) => a + p.amount, 0));
    return row;
  });
}

export function monthsBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const n = Math.round((Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86_400_000 / 30.4375);
  return n > 0 ? n : null;
}
