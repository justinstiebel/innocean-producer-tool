import { AppShell } from "@/components/AppShell";

// The frame loads once and stays while pages inside it change.
export const instant = false;

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
