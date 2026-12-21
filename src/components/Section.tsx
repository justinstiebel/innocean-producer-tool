import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";

export function Section({
  id,
  icon: Icon,
  title,
  description,
  aside,
  children,
}: {
  id?: string;
  icon: LucideIcon;
  title: string;
  description?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="section" aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="section-head">
        <div>
          <div className="section-title">
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
            <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
          </div>
          {description && <p className="section-desc">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

// Secondary content, closed by default.
export function Accordion({
  id,
  icon: Icon,
  title,
  summary,
  defaultOpen,
  children,
}: {
  id?: string;
  icon: LucideIcon;
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details id={id} className="accordion" open={defaultOpen}>
      <summary>
        <Icon size={16} strokeWidth={1.75} aria-hidden="true" className="faint" />
        <span style={{ display: "flex", gap: 12, alignItems: "baseline", minWidth: 0 }}>
          <span className="title">{title}</span>
          {summary && <span className="summary-text">{summary}</span>}
        </span>
        <ChevronRight size={16} className="chev" aria-hidden="true" />
      </summary>
      <div className="accordion-body">{children}</div>
    </details>
  );
}
