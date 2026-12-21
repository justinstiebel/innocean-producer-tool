import { LoginForm } from "./LoginForm";
import { safeNextPath } from "@/lib/domain";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

const ERRORS: Record<string, string> = {
  microsoft: "Microsoft sign-in didn't start. Try again or use the email link.",
  callback: "That sign-in link didn't work. It may have expired or been used already.",
  "no-profile": "This address doesn't have access yet. Ask your Head of Production to add it.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  return (
    <main className="login-wrap">
      <div className="login-card">
        <div className="stack" style={{ gap: 6 }}>
          <span className="wordmark">INNOCEAN</span>
          <h1>Production</h1>
          <p className="muted">Briefings, bids and timings for every job, in one place.</p>
        </div>
        {error && ERRORS[error] && <p className="notice error" role="alert">{ERRORS[error]}</p>}
        <LoginForm next={safeNextPath(next)} />
      </div>
    </main>
  );
}
