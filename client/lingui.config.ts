import { formatter } from "@lingui/format-po"
import type { LinguiConfig } from "@lingui/conf"

const config: LinguiConfig = {
  locales: ["ar", "en"],
  sourceLocale: "en",
  catalogs: [
    {
      path: "<rootDir>/src/i18n/{locale}/messages",
      include: ["<rootDir>/src"],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: "es",
}

export default config
