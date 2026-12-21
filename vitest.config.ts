import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // Tests run outside React; the server-only guard doesn't apply there.
      "server-only": path.resolve(__dirname, "src/lib/test-empty.ts"),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
