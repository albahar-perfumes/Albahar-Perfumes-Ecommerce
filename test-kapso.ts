// Sends one owner notification through the real Kapso code path and logs the
// outcome. Run from the project root: server/node_modules/.bin/tsx test-kapso.ts
import { checkWhatsAppConfig, sendWhatsAppNotification } from './server/lib/whatsapp.js'

process.loadEnvFile('.env')

checkWhatsAppConfig()
void sendWhatsAppNotification(`✅ Kapso diagnostic test\n🕐 ${new Date().toISOString()}\n\nIf you received this message, owner notifications are working.`)
