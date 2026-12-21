import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const production = process.env.NODE_ENV === "production";
const https = (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith("https://");

// Refuse to build if a secret has been put where the browser can see it.
for (const [name, value] of Object.entries(process.env)) {
  if (!name.startsWith("NEXT_PUBLIC_") || !value) continue;
  const looksSecret =
    /SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|TOKEN/i.test(name) ||
    value.startsWith("sb_secret_") ||
    /"role"\s*:\s*"service_role"/.test(
      (() => {
        try {
          return Buffer.from(value.split(".")[1] ?? "", "base64url").toString();
        } catch {
          return "";
        }
      })(),
    );
  if (looksSecret) {
    throw new Error(`${name} looks like a secret. Secrets must never use the NEXT_PUBLIC_ prefix.`);
  }
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({ production, https, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL }),
      },
    ];
  },
};

export default nextConfig;
