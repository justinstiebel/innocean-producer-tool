import Link from "next/link";
import type { ProfileRow } from "@/lib/database.types";
import { personName } from "@/lib/domain";

export function AppShell({ profile, children }: { profile: ProfileRow; children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="topbar">
        <Link href="/jobs" className="wordmark">
          INNOCEAN<span>Production</span>
        </Link>
        <div className="topbar-right">
          <span className="topbar-name">
            {personName(profile)}
            {profile.is_admin && <span className="tag" style={{ marginLeft: 8 }}>Head of Production</span>}
          </span>
          <form action="/auth/signout" method="post">
            <button type="submit" className="ghost">Sign out</button>
          </form>
        </div>
      </header>
      <main className="main">{children}</main>
    </div>
  );
}
