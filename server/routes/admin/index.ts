import type { Express } from 'express'
import { checkedAdminRouter } from '../../middleware/auth.js'
import { adminDeliveryRoutes } from '../delivery.js'
import { adminSettings } from '../settings.js'
import { adminHomepage, homepageBodyError } from '../homepage.js'
import { adminMenu } from '../menu.js'
import { adminPolicies } from '../policies.js'
import { adminDocuments } from '../documents.js'
import { adminLibrary } from '../library.js'
import { adminShipping } from '../shipping.js'
import refunds from '../payments/refund.js'
import blog from './blog.js'
import categories from './categories.js'
import coupons from './coupons.js'
import sales from './sales.js'
import partners from './partners.js'
import instagram from './instagram.js'
import orders from './orders.js'
import products from './products.js'
import reviews from './reviews.js'
import staff from './staff.js'
import stats from './stats.js'
import upload from './upload.js'
import users from './users.js'

export function mountAdminRoutes(app: Express) {
  app.use(['/api/admin/homepage', '/api/admin/pages'], homepageBodyError)
  const admin = [upload, stats, products, orders, sales, coupons, partners, categories, users, staff, reviews, instagram, blog, adminSettings, adminHomepage, adminMenu, adminDocuments, adminLibrary, adminPolicies, adminShipping]
  app.use('/api/admin', ...admin.map(checkedAdminRouter))
  app.use('/api', checkedAdminRouter(adminDeliveryRoutes), checkedAdminRouter(refunds))
}
