"use client";

import { useState } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { BUYOUT_KIND_LABELS, MEDIA, MEDIA_LABELS } from "@/lib/buyouts";
import { formatMoney } from "@/lib/domain";
import { How, Pick, Tiles } from "@/components/WhatIfParts";
import { countriesOf, whatIfUsage, type Right, type UsageCost, type UsageScenario } from "@/lib/what-if/usage";

const NOTHING: UsageScenario = { extraMonths: 0, countries: [], regionShare: 10, media: [], leaveOut: [] };
const TIMES = [{ n: 6, label: "6 months" }, { n: 12, label: "A second year" }, { n: 24, label: "2 more years" }];

export function WhatIfUsage({ jobId, currency, rights: all, otherCurrency }: { jobId: string; currency: string; rights: Right[]; otherCurrency: number }) {
  // Competing bids each offer their own rights; only one of them will be bought.
  const vendors = [...new Map(all.filter((r) => r.bidId).map((r) => [r.bidId!, r.from ?? "A vendor"]))];
  const [vendor, setVendor] = useState(vendors[0]?.[0] ?? null);
  const rights = all.filter((r) => !r.bidId || r.bidId === vendor);
  const [s, setS] = useState(NOTHING);
  const [text, setText] = useState("");
  const set = (p: Partial<UsageScenario>) => setS((v) => ({ ...v, ...p }));
  const money = (n: number) => formatMoney(Math.round(n), currency);

  if (!all.length) {
    return (
      <div className="empty">
        <p>No usage rights on this job yet. They come from the bids.</p>
        <Link className="button" href={`/jobs/${jobId}/buyouts`}>Go to the buyouts</Link>
      </div>
    );
  }

  const rows = whatIfUsage(rights, s);
  const playing = s.extraMonths > 0 || s.countries.length > 0 || s.media.length > 0;
  const extra = rows.reduce((a, r) => a + r.total, 0);
  const assumed = rows.reduce((a, r) => a + r.assumed, 0);
  const today = rights.filter((r) => !s.leaveOut.includes(r.id)).reduce((a, r) => a + (r.fee ?? 0), 0);
  const missing = rows.filter((r) => r.unknown).length;
  const asks = [
    s.extraMonths && TIMES.find((t) => t.n === s.extraMonths)!.label.toLowerCase(),
    ...s.countries,
    ...s.media.map((m) => MEDIA_LABELS[m as keyof typeof MEDIA_LABELS].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())),
  ].filter((x): x is string => Boolean(x));

  return (
    <div className="stack-lg">
      <Tiles
        sentence={playing ? `Adding ${new Intl.ListFormat("en").format(asks)} would cost about ${money(extra)}${missing ? `, plus ${missing} without a figure` : ""}.` : "Pick what you want to add and see what it costs."}
        tiles={[
          { label: "Extra cost", value: playing ? `+${money(extra)}` : money(0), note: playing ? `on top of ${money(today)}` : "pick what to add" },
          assumed > 0 && { label: "Of that assumed", value: money(assumed), tone: "assumed" },
          playing && missing > 0 && { label: "Without a figure", value: missing },
        ]}
      />
      <div className="wi-levers">
        {vendors.length > 1 && (
          <fieldset className="wi-lever">
            <legend>Rights offered by</legend>
            <div className="wi-options">
              {vendors.map(([id, name]) => <Pick key={id} on={vendor === id} onClick={() => setVendor(id)}>{name}</Pick>)}
            </div>
          </fieldset>
        )}
        <fieldset className="wi-lever">
          <legend>Run it longer</legend>
          <div className="wi-options">
            <Pick on={!s.extraMonths} onClick={() => set({ extraMonths: 0 })}>As bought</Pick>
            {TIMES.map((t) => <Pick key={t.n} on={s.extraMonths === t.n} onClick={() => set({ extraMonths: t.n })}>{t.label}</Pick>)}
          </div>
        </fieldset>
        <label>
          Add countries
          <input value={text} maxLength={300} placeholder="e.g. France, Poland" onChange={(e) => { setText(e.target.value); set({ countries: countriesOf(e.target.value) }); }} />
        </label>
        {rows.some((r) => r.byRegion) && (
          <label>
            <span>% of the fee per country <span className="wi-assumed">assumed</span></span>
            <input type="number" min={0} max={100} value={s.regionShare} onChange={(e) => set({ regionShare: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
          </label>
        )}
        <fieldset className="wi-lever">
          <legend>Add media</legend>
          <div className="wi-options">
            {MEDIA.filter((m) => m !== "all").map((m) => (
              <Pick key={m} on={s.media.includes(m)} onClick={() => set({ media: s.media.includes(m) ? s.media.filter((x) => x !== m) : [...s.media, m] })}>{MEDIA_LABELS[m]}</Pick>
            ))}
          </div>
        </fieldset>
        {playing && <button type="button" className="quiet wi-reset" onClick={() => { setS(NOTHING); setText(""); }}><RotateCcw size={14} aria-hidden="true" /> Start over</button>}
      </div>

      <section aria-label="Result" className="stack">
        {otherCurrency > 0 && <p className="small muted">{otherCurrency} {otherCurrency === 1 ? "right is" : "rights are"} in another currency and left out here.</p>}
        <ul className="wi-bars">
          {rows.map((r) => {
            const out = s.leaveOut.includes(r.right.id);
            return (
              <li key={r.right.id} className="wi-bar wi-right">
                <div className="wi-who">
                  <strong>{r.right.name}</strong>
                  <span className="muted small">{BUYOUT_KIND_LABELS[r.right.kind]}{r.right.from ? ` · ${r.right.from}` : ""} · {r.right.fee == null ? "no fee recorded" : money(r.right.fee)}{r.right.endless ? "" : r.right.months ? ` for ${r.right.months} months` : ""}</span>
                </div>
                <div className="wi-whys">
                  {([["Longer", r.time], ["Countries", r.area], ["Media", r.media]] as [string, UsageCost][]).map(([k, c]) => c && (
                    <span key={k} className="small"><b>{k}</b> {money(c.amount)}{c.assumed && <span className="wi-assumed"> assumed</span>}</span>
                  ))}
                  {r.unknown && <span className="small wi-why assumed">Can&apos;t work it out: {r.unknown}</span>}
                </div>
                <div className="wi-figure">
                  <strong>{out ? "–" : r.unknown && !r.total ? "?" : `+${money(r.total)}`}</strong>
                  <button type="button" className="wi-moves" aria-pressed={!out} onClick={() => set({ leaveOut: out ? s.leaveOut.filter((i) => i !== r.right.id) : [...s.leaveOut, r.right.id] })}>{out ? "Left out" : "Included"}</button>
                </div>
              </li>
            );
          })}
        </ul>
        {playing && (
          <How>
            {rows.filter((r) => r.time || r.area || r.media).map((r) => (
              <p key={r.right.id}><b>{r.right.name}</b> {[r.time, r.area, r.media].filter((c) => c != null).map((c) => c.why).join("; ")}</p>
            ))}
            <p>Each addition is worked out on its own. Ask the rights holder for the real price.</p>
          </How>
        )}
      </section>
    </div>
  );
}
