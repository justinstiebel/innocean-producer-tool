"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, Briefcase, CornerDownLeft, FolderOpen, LogOut, Plus, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { matchesQuery } from "@/lib/domain";

const noop = () => () => {};

export type MenuJob = { id: string; title: string; job_number: string; client: string | null };

type Item = {
  id: string;
  group: "Quick actions" | "Jobs";
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
  keywords: string;
};

// Search widget in the top bar plus the ⌘K quick actions menu.
export function CommandMenu({ jobs }: { jobs: MenuJob[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const isMac = useSyncExternalStore(
    noop,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => true,
  );

  const show = () => {
    setQuery("");
    setActive(0);
    setOpen(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setActive(0);
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const go = (href: string) => () => {
    setOpen(false);
    router.push(href);
  };

  const items: Item[] = useMemo(() => {
    const actions: Item[] = [
      { id: "new", group: "Quick actions", label: "New job", icon: Plus, run: go("/jobs/new"), keywords: "new create job add" },
      { id: "jobs", group: "Quick actions", label: "All jobs", icon: Briefcase, run: go("/jobs"), keywords: "jobs list all home" },
      { id: "buyouts", group: "Quick actions", label: "Buyouts across jobs", icon: BadgeCheck, run: go("/buyouts"), keywords: "buyouts rights usage actors music expiry" },
      {
        id: "signout",
        group: "Quick actions",
        label: "Sign out",
        icon: LogOut,
        run: () => {
          const form = document.getElementById("signout-form") as HTMLFormElement | null;
          form?.requestSubmit();
        },
        keywords: "sign out log out logout leave",
      },
    ];
    const jobItems: Item[] = jobs.map((j) => ({
      id: `job-${j.id}`,
      group: "Jobs",
      label: j.title,
      hint: [j.job_number, j.client].filter(Boolean).join(" · "),
      icon: FolderOpen,
      run: go(`/jobs/${j.id}`),
      keywords: [j.title, j.job_number, j.client].filter(Boolean).join(" "),
    }));
    return [...actions, ...jobItems];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);

  const shown = items.filter((i) => matchesQuery(`${i.label} ${i.keywords}`, query));
  const current = Math.min(active, Math.max(shown.length - 1, 0));

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((current + 1) % Math.max(shown.length, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current - 1 + shown.length) % Math.max(shown.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      shown[current]?.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      // Keep focus inside the menu.
      e.preventDefault();
    }
  }

  let lastGroup = "";

  return (
    <>
      <button ref={trigger} type="button" className="search-widget" onClick={show} aria-haspopup="dialog">
        <Search size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="grow">Search or jump to…</span>
        <kbd>{isMac ? "⌘" : "Ctrl"} K</kbd>
        <span className="sr-only">Open quick actions</span>
      </button>

      {open && (
        <div className="cmd-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div className="cmd" role="dialog" aria-modal="true" aria-label="Quick actions" onKeyDown={onKeyDown}>
            <div className="cmd-input">
              <Search size={16} strokeWidth={1.75} aria-hidden="true" />
              <input
                ref={input}
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder="Type a job, client or action"
                role="combobox"
                aria-expanded="true"
                aria-controls="cmd-list"
                aria-activedescendant={shown[current] ? `cmd-${shown[current].id}` : undefined}
                aria-label="Search jobs and actions"
              />
              <kbd>Esc</kbd>
            </div>
            {shown.length === 0 ? (
              <p className="cmd-empty">Nothing matches “{query}”.</p>
            ) : (
              <ul className="cmd-list" id="cmd-list" role="listbox">
                {shown.map((item, i) => {
                  const header = item.group !== lastGroup ? item.group : null;
                  lastGroup = item.group;
                  const Icon = item.icon;
                  return (
                    <li key={item.id} role="presentation">
                      {header && <div className="cmd-group" role="presentation">{header}</div>}
                      <div
                        id={`cmd-${item.id}`}
                        role="option"
                        aria-selected={i === current}
                        className="cmd-item"
                        onMouseMove={() => setActive(i)}
                        onClick={() => item.run()}
                      >
                        <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                        <span>{item.label}</span>
                        {item.hint && <span className="hint">{item.hint}</span>}
                        <CornerDownLeft size={14} className="enter" aria-hidden="true" />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="cmd-foot" aria-hidden="true">
              <span><kbd>↑</kbd> <kbd>↓</kbd> to move</span>
              <span><kbd>↵</kbd> to open</span>
              <span><kbd>Esc</kbd> to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
