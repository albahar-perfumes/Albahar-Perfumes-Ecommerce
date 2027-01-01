import { formatter } from "@lingui/format-po"
import type { LinguiConfig } from "@lingui/conf"

const config: LinguiConfig = {
  locales: ["ar", "en"],
  sourceLocale: "en",
  catalogs: [
    {
      path: "<rootDir>/src/i18n/{locale}/messages",
      include: ["<rootDir>/src"],
      exclude: ["<rootDir>/src/pages/admin/**"],
    },
    // Shoppers never download these. A text that the shop uses too is in both catalogues.
    {
      path: "<rootDir>/src/i18n/admin/{locale}/messages",
      include: ["<rootDir>/src/pages/admin"],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: "ts",
}

export default config
