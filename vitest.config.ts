import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
// Register Vitest 5 matcher types. The setup file registers the matchers at runtime.
import type {} from "@testing-library/jest-dom/vitest";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // Agent runs can leave a git worktree under .claude/worktrees/, which is a
    // full duplicate of src/. Without this, vitest collects those copies too and
    // silently runs stale versions of every test alongside the real ones — a
    // left-behind worktree from five days earlier was inflating the suite from
    // 160 tests to 252. Excluding the directory rather than deleting it by hand
    // means the next leftover cannot do the same thing.
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.claude/worktrees/**",
    ],
    // `npm run test:coverage` (CI full tier). Report only, no threshold yet.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**"],
      reporter: ["text-summary", "json-summary"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
