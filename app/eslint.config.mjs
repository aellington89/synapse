import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override the default ignores of eslint-config-next.
  globalIgnores([
    // The defaults:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Test output.
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  // Prettier wraps code at 100 columns but leaves comments as typed, so only comments are held to
  // it here. Code, and a comment after code on its line, are Prettier's.
  {
    rules: {
      "max-len": [
        "error",
        { code: 1000, comments: 100, ignoreTrailingComments: true, ignoreUrls: true },
      ],
    },
  },
]);

export default eslintConfig;
