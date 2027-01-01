import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

// The package must work without Bridge. Nothing inside it is imported through
// a path with `src/`, so such a path always leads out of it.
const BRIDGE = String.raw`^@/|(^|/)src(/|$)|^carrier-bridge(/|$)`;
const bridge = { regex: BRIDGE, message: "packages/chat must not import Bridge code." };
const dynamicBridgeImport = {
  selector: `ImportExpression[source.value=/${BRIDGE.replaceAll("/", String.raw`\/`)}/]`,
  message: bridge.message,
};
const reactOrUi = {
  regex: String.raw`^react(-dom)?(/|$)|^\.\./(ui|element|fake)(/|$)`,
  message: "The client works without React and without the other parts.",
};

export default defineConfig(
  globalIgnores(["dist/", "coverage/"]),
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  reactHooks.configs.flat["recommended-latest"],
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      eqeqeq: "error",
      "no-console": "error",
      "no-restricted-imports": ["error", { patterns: [bridge] }],
      "no-restricted-syntax": ["error", dynamicBridgeImport],
      "react-hooks/exhaustive-deps": "error",
    },
  },
  // This file is no part of the TypeScript project.
  { files: ["*.mjs"], extends: [tseslint.configs.disableTypeChecked] },
  {
    files: ["src/client/**"],
    ignores: ["**/*.test.*"],
    rules: { "no-restricted-imports": ["error", { patterns: [bridge, reactOrUi] }] },
  },
);
