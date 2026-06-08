import { createBrowserRouter, createRoutesFromElements, Route, Outlet } from 'react-router-dom'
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
import { AdminLayout } from '../pages/admin/AdminLayout'
import { AdminDashboard } from '../pages/admin/AdminDashboard'
import { AdminProducts } from '../pages/admin/AdminProducts'
import { AdminOrders } from '../pages/admin/AdminOrders'
import { AdminCoupons } from '../pages/admin/AdminCoupons'
import { AdminCategories } from '../pages/admin/AdminCategories'
import { AdminUsers } from '../pages/admin/AdminUsers'
import { AdminReviews } from '../pages/admin/AdminReviews'
import { AdminInstagram } from '../pages/admin/AdminInstagram'
import { PaymentReturn } from '../pages/PaymentReturn'
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage'
import { TermsPage } from '../pages/TermsPage'
import { ComplaintsPage } from '../pages/ComplaintsPage'
import { NdaPage } from '../pages/NdaPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { LocaleProvider } from '../contexts/LocaleContext'
import { ThemeProvider } from '../contexts/ThemeContext'
import { AuthProvider } from '../contexts/AuthContext'
import { CartProvider } from '../contexts/CartContext'
import { ErrorBoundary } from '../components/ErrorBoundary'

function Providers() {
  return (
    <LocaleProvider>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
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
        <Route path="/payment/return" element={<PaymentReturn />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/complaints" element={<ComplaintsPage />} />
        <Route path="/nda-request" element={<NdaPage />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminDashboard />} />
          <Route path="products" element={<AdminProducts />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="categories" element={<AdminCategories />} />
          <Route path="coupons" element={<AdminCoupons />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="reviews" element={<AdminReviews />} />
          <Route path="instagram" element={<AdminInstagram />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  )
)
