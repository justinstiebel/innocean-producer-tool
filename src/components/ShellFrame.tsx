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
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  Users,
  X,
  Gauge,
 TrendingUp, Handshake } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CommandMenu, type MenuJob } from "./CommandMenu";
import { ChatBar, type ChatSetup } from "./ChatBar";

export type Crumb = { label: string; href?: string };

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };

const SECTION_LABELS: Record<string, string> = {
  team: "Team",
  briefs: "Briefs",
  vendors: "Vendors",
  treatments: "Treatments",
  bids: "Bids",
  "what-if": "What if",
  timings: "Timings",
  buyouts: "Buyouts",
  client: "Client view",
  files: "Files",
};

// Breadcrumbs from the address, so the frame can stay on screen while pages change.
// The last crumb on a detail page names the kind of thing, never its id.
const DETAIL_LABELS: Record<string, (part: string) => string> = {
  bids: () => "Bid",
  files: () => "File",
  treatments: (part) => (part === "compare" ? "Side by side" : "Treatment"),
};

export function crumbsFor(pathname: string, jobs: MenuJob[]): { crumbs: Crumb[]; jobId?: string } {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "buyouts") return { crumbs: [{ label: "Buyouts" }] };
  if (parts[0] === "admin") return { crumbs: [{ label: "Admin" }] };
  if (parts[0] === "overview" && parts[1] === "revenue") return { crumbs: [{ label: "Management" }, { label: "Revenue" }] };
  if (parts[0] === "overview" && parts[1] === "team") return { crumbs: [{ label: "Management" }, { label: "Team" }] };
  if (parts[0] === "overview") return { crumbs: [{ label: "Production overview" }] };
  if (parts[0] !== "jobs") return { crumbs: [] };
  if (parts.length === 1) return { crumbs: [{ label: "Jobs" }] };
  if (parts[1] === "new") return { crumbs: [{ label: "Jobs", href: "/jobs" }, { label: "New job" }] };
  const jobId = /^[0-9a-f-]{36}$/i.test(parts[1]) ? parts[1] : undefined;
  if (!jobId) return { crumbs: [{ label: "Jobs", href: "/jobs" }] };
  const job = jobs.find((j) => j.id === jobId);
  const crumbs: Crumb[] = [{ label: "Jobs", href: "/jobs" }, { label: job?.title ?? "Job", href: `/jobs/${jobId}` }];
  if (parts[2]) crumbs.push({ label: SECTION_LABELS[parts[2]] ?? parts[2], href: `/jobs/${jobId}/${parts[2]}` });
  if (parts[3]) crumbs.push({ label: DETAIL_LABELS[parts[2]]?.(parts[3]) ?? "Details" });
  return { crumbs, jobId };
}

export function ShellFrame({
  person,
  isAdmin,
  isHead = false,
  jobs,
  chat,
  children,
}: {
  chat?: ChatSetup;
  person: { name: string; email: string };
  isAdmin: boolean;
  isHead?: boolean;
  jobs: MenuJob[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { crumbs, jobId } = crumbsFor(pathname, jobs);
  const [navOpen, setNavOpen] = useState(false);

  // New job always comes first; the rest is layered below it.
  const production: NavItem[] = [
    ...(isAdmin || isHead ? [{ href: "/overview", label: "Production overview", icon: Gauge, exact: true }] : []),
    { href: "/jobs", label: "Jobs", icon: Briefcase, exact: true },
    { href: "/buyouts", label: "Buyouts", icon: BadgeCheck, exact: true },
  ];
  const management: NavItem[] =
    isAdmin || isHead
      ? [
          { href: "/overview/team", label: "Team", icon: Users, exact: true },
          { href: "/overview/revenue", label: "Revenue", icon: TrendingUp, exact: true },
        ]
      : [];

  // A job's sections, in the order the work happens.
  const thisJob: NavItem[] = jobId
    ? [
        { href: `/jobs/${jobId}`, label: "Overview", icon: LayoutDashboard, exact: true },
        { href: `/jobs/${jobId}/team`, label: "Team", icon: Users, exact: true },
        { href: `/jobs/${jobId}/briefs`, label: "Briefs", icon: ClipboardList, exact: true },
        { href: `/jobs/${jobId}/vendors`, label: "Vendors", icon: Handshake, exact: true },
        { href: `/jobs/${jobId}/treatments`, label: "Treatments", icon: Clapperboard, exact: true },
        { href: `/jobs/${jobId}/bids`, label: "Bids", icon: ReceiptText, exact: true },
        { href: `/jobs/${jobId}/timings`, label: "Timings", icon: CalendarDays, exact: true },
        { href: `/jobs/${jobId}/buyouts`, label: "Buyouts", icon: BadgeCheck, exact: true },
        { href: `/jobs/${jobId}/client`, label: "Client view", icon: Presentation, exact: true },
        { href: `/jobs/${jobId}/files`, label: "Files", icon: FileText, exact: true },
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

        <Link href="/jobs/new" className="nav-new" aria-current={pathname === "/jobs/new" ? "page" : undefined} onClick={() => setNavOpen(false)}>
          <Plus size={18} strokeWidth={2.25} aria-hidden="true" />
          New job
        </Link>

        <div className="nav-group">
          <div className="nav-label">Production</div>
          {production.map(link)}
        </div>

        {management.length > 0 && (
          <div className="nav-group">
            <div className="nav-label">Management</div>
            {management.map(link)}
          </div>
        )}

        {thisJob.length > 0 && (
          <div className="nav-group">
            <div className="nav-label">This job</div>
            {thisJob.map(link)}
          </div>
        )}

        <div className="nav-foot">
          {isAdmin && link({ href: "/admin", label: "Admin", icon: ShieldCheck, exact: true })}
          <div className="nav-person">
            <strong>{person.name}</strong>
            <span className="faint">{isAdmin ? "Admin" : isHead ? "Head of Production" : person.email}</span>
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
        {chat && <ChatBar setup={chat} />}
      </div>
    </div>
  );
}
