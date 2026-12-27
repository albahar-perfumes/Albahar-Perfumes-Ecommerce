import { ReturnPolicy } from '../components/ReturnPolicy'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'

/** The privacy text that shoppers see until staff publish a privacy page. */
export function CurrentPrivacy() {
  const { i18n } = useLingui()
  return <>
    <p>{i18n.t('We use essential storage for sign-in, your cart, language, payment and cookie choice. You can shop without optional cookies.')}</p>
    <p>{i18n.t('If you accept, Google Analytics measures visits, purchases and page speed. Microsoft Clarity records how visitors click and scroll to help us find problems.')}</p>
    <p>{i18n.t('Google Ads, Meta Pixel and TikTok Pixel help us show relevant ads and measure which ads lead to visits, cart additions, WhatsApp clicks and purchases.')}</p>
    <p>{i18n.t('To withdraw consent, open Cookie settings in the footer and select Reject.')}</p>
    <p>{i18n.t('We keep the source, medium and campaign of the last tagged link you used to visit our store in your browser for 30 days. When you place an order, we save these details with it to see which links lead to orders. We keep this first-party record even if you reject tracking.')}</p>
  </>
}

/** The terms that shoppers see until staff publish a terms page. */
export function TermsPage({ privacyLive }: { privacyLive?: boolean }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <Seo title={i18n.t('Terms & Conditions')} description={`${i18n.t('Terms & Conditions')} — ${ALBAHAR_BRAND}`} />
      <h1 className="text-3xl font-semibold font-display mb-6">{i18n.t('Terms & Conditions')}</h1>
      {locale === 'ar' ? (
        <div className="prose prose-sm max-w-none space-y-4 text-ink leading-relaxed">
          <p>مرحباً بكم في {ALBAHAR_BRAND}. باستخدامكم لهذا الموقع، فإنكم توافقون على الشروط والأحكام التالية. يرجى قراءتها بعناية.</p>
          <h2 className="text-xl font-semibold font-display mt-6">قبول الشروط</h2>
          <p>باستخدام هذا الموقع، فإنكم تقرون بأنكم قد قرأتم وفهمتم وتوافقون على الالتزام بهذه الشروط والأحكام.</p>
          <h2 className="text-xl font-semibold font-display mt-6">الملكية الفكرية</h2>
          <p>جميع المحتويات المعروضة على هذا الموقع، بما في ذلك النصوص والصور والشعارات، هي ملك لـ {ALBAHAR_BRAND} ومحمية بموجب قوانين الملكية الفكرية.</p>
          <h2 className="text-xl font-semibold font-display mt-6">الطلبات والدفع</h2>
          <p>جميع الأسعار معروضة بالدينار الكويتي (KWD). نحتفظ بالحق في تعديل الأسعار في أي وقت. يتم إتمام الدفع عبر بوابات الدفع الإلكترونية الآمنة.</p>
          <h2 className="text-xl font-semibold font-display mt-6">الشحن والتوصيل</h2>
          <p>نقوم بالتوصيل داخل دولة الكويت. قد تختلف أوقات التوصيل حسب الموقع وتوافر المخزون.</p>
          <h2 className="text-xl font-semibold font-display mt-6">الإرجاع والاستبدال</h2>
          <p><ReturnPolicy /></p>
          <h2 className="text-xl font-semibold font-display mt-6">تعديل الشروط</h2>
          <p>نحتفظ بالحق في تعديل هذه الشروط في أي وقت. سيتم نشر التعديلات على هذه الصفحة.</p>
          <h2 className="text-xl font-semibold font-display mt-6">تواصل معنا</h2>
          <p>للاستفسارات المتعلقة بهذه الشروط، يرجى مراسلتنا عبر صفحة «تواصل معنا».</p>
        </div>
      ) : (
        <div className="space-y-4 text-ink leading-relaxed">
          <p>Welcome to {ALBAHAR_BRAND}. By using this website, you agree to the following terms and conditions. Please read them carefully.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Acceptance of Terms</h2>
          <p>By using this site, you acknowledge that you have read, understood, and agree to be bound by these terms and conditions.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Intellectual Property</h2>
          <p>All content displayed on this website, including text, images, and logos, is the property of {ALBAHAR_BRAND} and is protected by intellectual property laws.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Orders and Payment</h2>
          <p>All prices are listed in Kuwaiti Dinar (KWD). We reserve the right to modify prices at any time. Payment is processed through secure electronic payment gateways.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Shipping and Delivery</h2>
          <p>We deliver within Kuwait. Delivery times may vary based on location and stock availability.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Returns and Exchanges</h2>
          <p><ReturnPolicy /></p>
          <h2 className="text-xl font-semibold font-display mt-6">Modifications</h2>
          <p>We reserve the right to modify these terms at any time. Changes will be posted on this page.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Contact Us</h2>
          <p>For inquiries regarding these terms, please contact us via our Contact page.</p>
        </div>
      )}
      <section id="privacy" className="scroll-mt-24 mt-6 space-y-4 leading-relaxed">
        {privacyLive ? <Link to="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">{i18n.t('Privacy policy')}</Link> : <>
          <h2 className="text-xl font-semibold font-display">{i18n.t('Privacy policy')}</h2>
          <CurrentPrivacy />
        </>}
      </section>
    </div>
  )
}
