/* eslint-disable react-refresh/only-export-components */
import { createBrowserRouter, createRoutesFromElements, Route, Outlet } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import { Layout } from '../components/Layout'
import { HomePage } from '../pages/HomePage'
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
import { TermsPage } from '../pages/TermsPage'
import { ComplaintsPage } from '../pages/ComplaintsPage'
import { NdaPage } from '../pages/NdaPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { LocaleProvider } from '../contexts/LocaleContext'
import { ThemeProvider } from '../contexts/ThemeContext'
import { AuthProvider } from '../contexts/AuthContext'
import { CartProvider } from '../contexts/CartContext'
import { SettingsProvider } from '../contexts/SettingsContext'
import { ProductWritesProvider } from '../contexts/ProductWrites'
import { ReviewSubmissionsProvider } from '../contexts/ReviewSubmissions'
import { ErrorBoundary } from '../components/ErrorBoundary'

import { BlogPage } from '../pages/BlogPage'
import { BlogPostPage } from '../pages/BlogPostPage'
import { ResetPasswordPage } from '../pages/ResetPasswordPage'

const AdminLayout = lazy(() => import('../pages/admin/AdminLayout'))
const AdminDashboard = lazy(() => import('../pages/admin/AdminDashboard'))
const AdminProducts = lazy(() => import('../pages/admin/AdminProducts'))
const AdminOrders = lazy(() => import('../pages/admin/AdminOrders'))
const OrderSourceReport = lazy(() => import('../pages/admin/OrderSourceReport'))
const AdminCoupons = lazy(() => import('../pages/admin/AdminCoupons'))
const AdminSales = lazy(() => import('../pages/admin/AdminSales'))
const AdminPartners = lazy(() => import('../pages/admin/AdminPartners'))
const PartnerReport = lazy(() => import('../pages/admin/PartnerReport'))
const AdminCategories = lazy(() => import('../pages/admin/AdminCategories'))
const AdminUsers = lazy(() => import('../pages/admin/AdminUsers'))
const AdminStaff = lazy(() => import('../pages/admin/AdminStaff'))
const AdminReviews = lazy(() => import('../pages/admin/AdminReviews'))
const AdminInstagram = lazy(() => import('../pages/admin/AdminInstagram'))
const AdminBlog = lazy(() => import('../pages/admin/AdminBlog'))
const AdminSettings = lazy(() => import('../pages/admin/AdminSettings'))

function Providers() {
  return (
    <LocaleProvider>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <ProductWritesProvider>
              <ErrorBoundary>
                <SettingsProvider>
                  <ReviewSubmissionsProvider><Outlet /></ReviewSubmissionsProvider>
                </SettingsProvider>
              </ErrorBoundary>
            </ProductWritesProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </LocaleProvider>
  )
}

export const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Providers />}>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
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
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/blog" element={<BlogPage />} />
        <Route path="/blog/:slug" element={<BlogPostPage />} />
        <Route path="/complaints" element={<ComplaintsPage />} />
        <Route path="/nda-request" element={<NdaPage />} />
        <Route path="/admin" element={<Suspense fallback={<div className="p-8 text-center text-ink-dim">{'Loading...'}</div>}><AdminLayout /></Suspense>}>
          <Route index element={<Suspense fallback={null}><AdminDashboard /></Suspense>} />
          <Route path="products" element={<Suspense fallback={null}><AdminProducts /></Suspense>} />
          <Route path="orders" element={<Suspense fallback={null}><AdminOrders /></Suspense>} />
          <Route path="order-source-report" element={<Suspense fallback={null}><OrderSourceReport /></Suspense>} />
          <Route path="categories" element={<Suspense fallback={null}><AdminCategories /></Suspense>} />
          <Route path="coupons" element={<Suspense fallback={null}><AdminCoupons /></Suspense>} />
          <Route path="sales" element={<Suspense fallback={null}><AdminSales /></Suspense>} />
          <Route path="partners" element={<Suspense fallback={null}><AdminPartners /></Suspense>} />
          <Route path="partner-report" element={<Suspense fallback={null}><PartnerReport /></Suspense>} />
          <Route path="users" element={<Suspense fallback={null}><AdminUsers /></Suspense>} />
          <Route path="staff" element={<Suspense fallback={null}><AdminStaff /></Suspense>} />
          <Route path="reviews" element={<Suspense fallback={null}><AdminReviews /></Suspense>} />
          <Route path="instagram" element={<Suspense fallback={null}><AdminInstagram /></Suspense>} />
            <Route path="blog" element={<Suspense fallback={null}><AdminBlog /></Suspense>} />
            <Route path="settings" element={<AdminSettings />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  )
)
