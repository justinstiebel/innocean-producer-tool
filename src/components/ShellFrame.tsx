"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  Briefcase,
  CalendarDays,
  Clapperboard,
  ClipboardList,
  Presentation,
  ReceiptText,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CommandMenu, type MenuJob } from "./CommandMenu";

export type Crumb = { label: string; href?: string };

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };

export function ShellFrame({
  person,
  isAdmin,
  crumbs,
  jobId,
  jobs,
  children,
}: {
  person: { name: string; email: string };
  isAdmin: boolean;
  crumbs: Crumb[];
  jobId?: string;
  jobs: MenuJob[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);

  const workspace: NavItem[] = [
    { href: "/jobs", label: "Jobs", icon: Briefcase, exact: true },
    { href: "/jobs/new", label: "New job", icon: Plus, exact: true },
    { href: "/buyouts", label: "Buyouts", icon: BadgeCheck, exact: true },
  ];

  // A job's sections, in the order the work happens.
  const thisJob: NavItem[] = jobId
    ? [
        { href: `/jobs/${jobId}#overview`, label: "Overview", icon: LayoutDashboard },
        { href: `/jobs/${jobId}#team`, label: "Team", icon: Users },
        { href: `/jobs/${jobId}/briefs`, label: "Briefs", icon: ClipboardList, exact: true },
        { href: `/jobs/${jobId}/treatments`, label: "Treatments", icon: Clapperboard, exact: true },
        { href: `/jobs/${jobId}/bids`, label: "Bids", icon: ReceiptText, exact: true },
        { href: `/jobs/${jobId}/timings`, label: "Timings", icon: CalendarDays, exact: true },
        { href: `/jobs/${jobId}/buyouts`, label: "Buyouts", icon: BadgeCheck, exact: true },
        { href: `/jobs/${jobId}/client`, label: "Client view", icon: Presentation, exact: true },
        { href: `/jobs/${jobId}#files`, label: "Files", icon: FileText },
        { href: `/jobs/${jobId}#details`, label: "Job details", icon: SlidersHorizontal },
        { href: `/jobs/${jobId}#activity`, label: "Activity", icon: History },
      ]
    : [];

  const isCurrent = (item: NavItem) => (item.exact ? pathname === item.href : false);

  const link = (item: NavItem) => {
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        className="nav-item"
        aria-current={isCurrent(item) ? "page" : undefined}
        onClick={() => setNavOpen(false)}
      >
        <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
        {item.label}
      </Link>
    );
  };

  return (
    <div className="app" data-nav-open={navOpen}>
      <nav className="sidenav" aria-label="Main">
        <div className="sidenav-head">
          <Link href="/jobs" className="wordmark">
            INNOCEAN<span>Production</span>
          </Link>
          <button type="button" className="quiet icon-only nav-toggle" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="nav-group">
          <div className="nav-label">Workspace</div>
          {workspace.map(link)}
        </div>

        {thisJob.length > 0 && (
          <div className="nav-group">
            <div className="nav-label">This job</div>
            {thisJob.map(link)}
          </div>
        )}

        <div className="nav-foot">
          <div className="nav-person">
            <strong>{person.name}</strong>
            <span className="faint">{isAdmin ? "Head of Production" : person.email}</span>
          </div>
          <form id="signout-form" action="/auth/signout" method="post">
            <button type="submit" className="nav-item" style={{ width: "100%", border: 0, background: "none", height: "auto", justifyContent: "flex-start" }}>
              <LogOut size={16} strokeWidth={1.75} aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </nav>
      {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />}

      <div className="app-main">
        <header className="topbar">
          <div className="row" style={{ flexWrap: "nowrap", minWidth: 0, gap: 8 }}>
            <button type="button" className="quiet icon-only nav-toggle" onClick={() => setNavOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <nav aria-label="Breadcrumb" className="crumbs">
              {crumbs.map((c, i) => (
                <span key={i} className="row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }}>
                  {i > 0 && <span className="faint" aria-hidden="true">/</span>}
                  {c.href && i < crumbs.length - 1 ? (
                    <Link href={c.href}>{c.label}</Link>
                  ) : (
                    <span aria-current="page">{c.label}</span>
                  )}
                </span>
              ))}
            </nav>
          </div>
          <CommandMenu jobs={jobs} />
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
