/* eslint-disable react-refresh/only-export-components */
import { createBrowserRouter, createRoutesFromElements, Route, Outlet, useMatches } from 'react-router-dom'
import { Suspense, useEffect } from 'react'
import { lazy } from './adminScreen'
import { Layout } from '../components/Layout'
import { HomePage } from '../pages/HomePage'
import { CampaignPage } from '../pages/CampaignPage'
import { ProductsPage } from '../pages/ProductsPage'
import { ProductPage } from '../pages/ProductPage'
import { CartPage } from '../pages/CartPage'
import { CheckoutPage } from '../pages/CheckoutPage'
import { LoginPage } from '../pages/LoginPage'
import { SignupPage } from '../pages/SignupPage'
import { ServicesPage } from '../pages/ServicesPage'
import { ContactPage } from '../pages/ContactPage'
import { ProfilePage } from '../pages/ProfilePage'
import { PaymentReturn } from '../pages/PaymentReturn'
import { OrderTracking } from '../pages/OrderTracking'
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage'
import { PolicyPage } from '../pages/PolicyPage'
import { ComplaintsPage } from '../pages/ComplaintsPage'
import { NdaPage } from '../pages/NdaPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { LibraryPage } from '../pages/LibraryPage'
import { BookPage } from '../pages/BookPage'
import { CalculatorPage } from '../pages/CalculatorPage'
import { LocaleProvider } from '../contexts/LocaleContext'
import { ThemeProvider } from '../contexts/ThemeContext'
import { AuthProvider } from '../contexts/AuthContext'
import { WishlistProvider } from '../contexts/WishlistContext'
import { CartProvider } from '../contexts/CartContext'
import { SettingsProvider } from '../contexts/SettingsContext'
import { ProductWritesProvider } from '../contexts/ProductWrites'
import { ErrorBoundary } from '../components/ErrorBoundary'

import { policySlugs } from '../../../server/lib/policies'
import { BlogPage } from '../pages/BlogPage'
import { BlogPostPage } from '../pages/BlogPostPage'
import { ResetPasswordPage } from '../pages/ResetPasswordPage'

const AdminLayout = lazy(() => import('../pages/admin/AdminLayout'))
const AdminDashboard = lazy(() => import('../pages/admin/AdminDashboard'))
const AdminStock = lazy(() => import('../pages/admin/AdminStock'))
const AdminProduct = lazy(() => import('../pages/admin/AdminProduct'))
const AdminOrders = lazy(() => import('../pages/admin/AdminOrders'))
const OrderSourceReport = lazy(() => import('../pages/admin/OrderSourceReport'))
const AdminCoupons = lazy(() => import('../pages/admin/AdminCoupons'))
const AdminSales = lazy(() => import('../pages/admin/AdminSales'))
const AdminPartners = lazy(() => import('../pages/admin/AdminPartners'))
const PartnerReport = lazy(() => import('../pages/admin/PartnerReport'))
const AdminCategories = lazy(() => import('../pages/admin/AdminCategories'))
const AdminCustomers = lazy(() => import('../pages/admin/AdminCustomers'))
const AdminNotFound = lazy(() => import('../pages/admin/AdminNotFound'))
const AdminCustomer = lazy(() => import('../pages/admin/AdminCustomer'))
const AdminStaff = lazy(() => import('../pages/admin/AdminStaff'))
const AdminReviews = lazy(() => import('../pages/admin/AdminReviews'))
const AdminInstagram = lazy(() => import('../pages/admin/AdminInstagram'))
const AdminBlog = lazy(() => import('../pages/admin/AdminBlog'))
const AdminHomepage = lazy(() => import('../pages/admin/AdminHomepage'))
const AdminPages = lazy(() => import('../pages/admin/AdminPages'))
const AdminPolicy = lazy(() => import('../pages/admin/AdminPolicy'))
const AdminMenu = lazy(() => import('../pages/admin/AdminMenu'))
const AdminDocuments = lazy(() => import('../pages/admin/AdminDocuments'))
const AdminLibrary = lazy(() => import('../pages/admin/AdminLibrary'))
const AdminDestinations = lazy(() => import('../pages/admin/AdminDestinations'))
const AdminSettings = lazy(() => import('../pages/admin/AdminSettings'))

// A tracker loaded in the shop can observe later navigations in the same document.
// Cross the staff boundary before rendering private content, including on redirects.
function DocumentOutlet() {
  const admin = useMatches().some(match => match.id === 'admin')
  useEffect(() => {
    if (admin !== adminDocument) location.reload()
  }, [admin])
  if (admin !== adminDocument) return null
  return admin ? <Outlet /> : <WishlistProvider><Outlet /></WishlistProvider>
}

function Providers() {
  return (
    <LocaleProvider>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <ProductWritesProvider>
              <ErrorBoundary>
                <SettingsProvider><DocumentOutlet /></SettingsProvider>
              </ErrorBoundary>
            </ProductWritesProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </LocaleProvider>
  )
}

// The router saves scroll positions by history key, and gives every newly opened page the key "default".
// Give each its own, so that one page never opens at the position of another. Back and reload keep the key.
try {
  if (!history.state?.key) history.replaceState({ ...history.state, key: Math.random().toString(36).slice(2, 10) }, '')
} catch { /* The browser can refuse the write. The pages then share a position. */ }

export const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Providers />}>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/p/:slug" element={<CampaignPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:slug" element={<ProductPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/orders/:id/tracking" element={<OrderTracking />} />
        <Route path="/payment/return" element={<PaymentReturn />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        {policySlugs.map(slug => <Route key={slug} path={`/${slug}`} element={<PolicyPage key={slug} slug={slug} />} />)}
        <Route path="/blog" element={<BlogPage />} />
        <Route path="/blog/:slug" element={<BlogPostPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/library/:slug" element={<BookPage />} />
        <Route path="/calculator" element={<CalculatorPage />} />
        <Route path="/complaints" element={<ComplaintsPage />} />
        <Route path="/nda-request" element={<NdaPage />} />
        <Route id="admin" path="/admin" element={<Suspense fallback={null}><AdminLayout /></Suspense>}>
          <Route index element={<Suspense fallback={null}><AdminDashboard /></Suspense>} />
          <Route path="products" element={<Suspense fallback={null}><AdminStock /></Suspense>} />
          <Route path="products/:id" element={<Suspense fallback={null}><AdminProduct /></Suspense>} />
          <Route path="orders" element={<Suspense fallback={null}><AdminOrders /></Suspense>} />
          <Route path="order-source-report" element={<Suspense fallback={null}><OrderSourceReport /></Suspense>} />
          <Route path="categories" element={<Suspense fallback={null}><AdminCategories /></Suspense>} />
          <Route path="coupons" element={<Suspense fallback={null}><AdminCoupons /></Suspense>} />
          <Route path="sales" element={<Suspense fallback={null}><AdminSales /></Suspense>} />
          <Route path="partners" element={<Suspense fallback={null}><AdminPartners /></Suspense>} />
          <Route path="partner-report" element={<Suspense fallback={null}><PartnerReport /></Suspense>} />
          <Route path="customers" element={<Suspense fallback={null}><AdminCustomers /></Suspense>} />
          <Route path="customers/:id" element={<Suspense fallback={null}><AdminCustomer /></Suspense>} />
          <Route path="staff" element={<Suspense fallback={null}><AdminStaff /></Suspense>} />
          <Route path="reviews" element={<Suspense fallback={null}><AdminReviews /></Suspense>} />
          <Route path="instagram" element={<Suspense fallback={null}><AdminInstagram /></Suspense>} />
          <Route path="blog" element={<Suspense fallback={null}><AdminBlog /></Suspense>} />
          <Route path="homepage" element={<Suspense fallback={null}><AdminHomepage /></Suspense>} />
          <Route path="pages" element={<Suspense fallback={null}><AdminPages /></Suspense>} />
          <Route path="pages/:slug" element={<Suspense fallback={null}><AdminHomepage /></Suspense>} />
          <Route path="policies/:slug" element={<Suspense fallback={null}><AdminPolicy /></Suspense>} />
          <Route path="menu" element={<Suspense fallback={null}><AdminMenu /></Suspense>} />
          <Route path="documents" element={<Suspense fallback={null}><AdminDocuments /></Suspense>} />
          <Route path="library" element={<Suspense fallback={null}><AdminLibrary /></Suspense>} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="destinations" element={<Suspense fallback={null}><AdminDestinations /></Suspense>} />
          {/* Without this, an unknown admin address opens as a shop page and starts shopper tracking. */}
          <Route id="admin-missing" path="*" element={<Suspense fallback={null}><AdminNotFound /></Suspense>} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  )
)

export const adminDocument = router.state.matches.some(match => match.route.id === 'admin')
