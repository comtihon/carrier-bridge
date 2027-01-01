import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// `vite` serves index.html, the chat against the fake server. `vite build`
// makes the web component: one file with React inside, for any host.
export default defineConfig({
  plugins: [react()],
  // A library build leaves this to its consumer; a browser has no `process`.
  define: { "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "production") },
  build: {
    lib: { entry: "src/element/index.ts", formats: ["es"], fileName: "carrier-chat" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
  },
});
