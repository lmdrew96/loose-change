import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // OpenNext/wrangler build output.
    ".open-next/**",
    ".wrangler/**",
    // Convex regenerates these on every schema/function change, so their
    // stale eslint-disable directives can't be fixed in place.
    "convex/_generated/**",
  ]),
]);

export default eslintConfig;
