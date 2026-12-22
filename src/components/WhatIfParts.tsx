import { ChevronRight } from "lucide-react";

// The pieces every What if board is made of: pick, big figures, fold-away notes.

export function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="wi-pick" aria-pressed={on} onClick={onClick}>{children}</button>;
}

export type Tile = { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "good" | "bad" | "assumed" };

// The answer as figures. The sentence says the same thing to screen readers.
export function Tiles({ tiles, sentence }: { tiles: (Tile | false | null | undefined)[]; sentence: string }) {
  return (
    <div className="wi-answer">
      <p className="wi-headline sr-only" aria-live="polite">{sentence}</p>
      <dl className="wi-tiles">
        {tiles.filter((t): t is Tile => Boolean(t)).map((t) => (
          <div key={t.label} className={`wi-tile${t.tone ? ` ${t.tone}` : ""}`}>
            <dt>{t.label}</dt>
            <dd><strong>{t.value}</strong>{t.note && <span>{t.note}</span>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function How({ title = "How this is worked out", children }: { title?: string; children: React.ReactNode }) {
  return (
    <details className="wi-how">
      <summary><ChevronRight size={14} aria-hidden="true" /> {title}</summary>
      <div>{children}</div>
    </details>
  );
}
