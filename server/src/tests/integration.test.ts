// Runs every HTTP integration suite in one process, so the app's route modules
// (and their heavy Sentry and Elasticsearch imports) load once instead of per file.
import './integration/admin.js'
import './integration/afterSales.js'
import './integration/auth.js'
import './integration/invoices.js'
import './integration/orders.js'
import './integration/payment.js'
import './integration/pricing.js'
import './integration/products.js'
import './integration/settings.js'
