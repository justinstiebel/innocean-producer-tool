"use client";

import { useState } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { formatMoney, parseAmount } from "@/lib/domain";
import { TableMoney } from "@/components/Money";
import { How, Pick, Tiles } from "@/components/WhatIfParts";
import { AS_IS, whatIfMargin, type MarginBase, type MarginScenario } from "@/lib/what-if/margin";

export function WhatIfMargin({ jobId, currency, base }: { jobId: string; currency: string; base: MarginBase }) {
  const [s, setS] = useState<MarginScenario>(AS_IS);
  const [price, setPrice] = useState("");
  const set = (p: Partial<MarginScenario>) => setS((v) => ({ ...v, ...p }));
  const money = (n: number) => formatMoney(Math.round(n), currency);
  const cell = (n: number) => <TableMoney amount={Math.round(n)} currency={currency} />;
  const now = whatIfMargin(base, AS_IS);
  const then = whatIfMargin(base, s);

  if (!now || !then) {
    return (
      <div className="empty">
        <p>No bid has costs yet, so there is no margin to play with.</p>
        <Link className="button" href={`/jobs/${jobId}/bids`}>Go to the bids</Link>
      </div>
    );
  }

  const playing = s !== AS_IS && (s.vendor != null || s.vendorCut > 0 || s.markup != null || s.price != null);
  const diff = then.total - now.total;
  const rows: [string, number, number, boolean?, boolean?][] = [
    ["Client price", now.clientPrice, then.clientPrice, now.priceAssumed, then.priceAssumed],
    [`Vendor${then.vendorName ? `, ${then.vendorName}` : ""}`, -now.vendor, -then.vendor],
    ["Pass-through costs", -now.pass, -then.pass],
    ["Freelance margin", now.freelance, then.freelance],
  ];

  return (
    <div className="stack-lg">
      <Tiles
        sentence={`${!playing ? `As it stands, the department keeps ${money(now.total)}` : `The department would keep ${money(then.total)}, ${Math.abs(diff) < 1 ? "the same as now" : `${money(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than now`}`}${then.marginPercent != null ? `. That's ${then.marginPercent}% of the client price.` : "."}`}
        tiles={[
          { label: "Department keeps", value: money(then.total), note: playing ? (Math.abs(diff) < 1 ? "no change" : `${diff > 0 ? "+" : "−"}${money(Math.abs(diff))}`) : "as it stands", tone: then.total < 0 ? "bad" : then.total > 0 ? "good" : undefined },
          then.marginPercent != null && { label: "Of the client price", value: `${then.marginPercent}%` },
          { label: "Client price", value: money(then.clientPrice), note: then.priceAssumed ? "assumed" : undefined, tone: then.priceAssumed ? "assumed" : undefined },
        ]}
      />
      <div className="wi-levers">
        {base.vendors.length > 1 && (
          <fieldset className="wi-lever">
            <legend>Vendor</legend>
            <div className="wi-options">
              {base.vendors.map((v) => <Pick key={v.id} on={then.vendorName === v.name} onClick={() => set({ vendor: v.id })}>{v.name}</Pick>)}
            </div>
          </fieldset>
        )}
        <fieldset className="wi-lever">
          <legend>Negotiated off the vendor</legend>
          <div className="wi-options">
            {[0, 2, 5, 10].map((n) => <Pick key={n} on={s.vendorCut === n} onClick={() => set({ vendorCut: n })}>{n ? `${n}%` : "Nothing"}</Pick>)}
          </div>
        </fieldset>
        <fieldset className="wi-lever">
          <legend>Our markup</legend>
          <div className="wi-options">
            <Pick on={s.markup == null} onClick={() => set({ markup: null })}>As it is, {now.markupPercent}%</Pick>
            {[5, 10, 12, 15, 20].map((n) => <Pick key={n} on={s.markup === n} onClick={() => set({ markup: n })}>{n}%</Pick>)}
          </div>
        </fieldset>
        <label>
          Client price
          <input inputMode="decimal" value={price} placeholder={base.clientPrice == null ? "Not set on the job" : String(base.clientPrice)} onChange={(e) => { setPrice(e.target.value); const n = parseAmount(e.target.value); set({ price: n != null && Number.isFinite(n) && n > 0 ? n : null }); }} />
        </label>
        {playing && <button type="button" className="quiet wi-reset" onClick={() => { setS(AS_IS); setPrice(""); }}><RotateCcw size={14} aria-hidden="true" /> Start over</button>}
      </div>
      <section aria-label="Result" className="stack">
        {then.clientPrice > 0 && (
          <div className="wi-split" aria-hidden="true">
            {([["Vendor", then.vendor, "vendor"], ["Pass-through", then.pass, "pass"], ["We keep", Math.max(0, then.clientPrice - then.vendor - then.pass), "keep"]] as const).filter(([, n]) => n > 0).map(([label, n, cls]) => (
              <span key={cls} className={cls} style={{ flexGrow: n }}><i>{label}</i></span>
            ))}
          </div>
        )}
        <div className="table-wrap">
          <table className="compare">
            <thead><tr><th>Line</th><th>Now</th><th>What if</th></tr></thead>
            <tbody>
              {rows.map(([label, a, b, assumedNow, assumedThen]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{assumedNow && <span className="wi-assumed">assumed </span>}{cell(a)}</td>
                  <td>{assumedThen && <span className="wi-assumed">assumed </span>}{cell(b)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Department keeps</td><td>{cell(now.total)}</td><td className={then.total < 0 ? "bad-text" : undefined}>{cell(then.total)}</td></tr>
              <tr className="sub-row"><td>of which markups and fees</td><td>{cell(now.markups)}</td><td>{cell(then.markups)}</td></tr>
              <tr className="sub-row"><td>of which savings</td><td>{cell(now.savings)}</td><td>{cell(then.savings)}</td></tr>
            </tfoot>
          </table>
        </div>
        {(now.priceAssumed || !base.vendors.some((v) => v.awarded)) && (
          <How>
            {now.priceAssumed && <p><span className="wi-assumed">Assumed</span> This job has no client price yet, so it is the vendor, pass-through costs, markups and fees added up. <Link href={`/jobs/${jobId}#details`}>Set the client price</Link></p>}
            {!base.vendors.some((v) => v.awarded) && <p>No bid is awarded yet, so &quot;now&quot; uses the lowest one.</p>}
          </How>
        )}
      </section>
    </div>
  );
}
