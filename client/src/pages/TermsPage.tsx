import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function TermsPage() {
  useLingui()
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
          <p>نظراً لطبيعة المنتجات (العطور والزيوت)، لا يمكن إرجاع أو استبدال المنتجات إلا في حالة وجود عيب تصنيعي. يرجى التواصل معنا خلال 7 أيام من الاستلام.</p>
          <h2 className="text-xl font-semibold font-display mt-6">تعديل الشروط</h2>
          <p>نحتفظ بالحق في تعديل هذه الشروط في أي وقت. سيتم نشر التعديلات على هذه الصفحة.</p>
          <h2 className="text-xl font-semibold font-display mt-6">اتصل بنا</h2>
          <p>للاستفسارات المتعلقة بهذه الشروط، يرجى التواصل معنا عبر صفحة اتصل بنا.</p>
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
          <p>Due to the nature of our products (perfumes and oils), returns or exchanges are only accepted in case of manufacturing defects. Please contact us within 7 days of receipt.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Modifications</h2>
          <p>We reserve the right to modify these terms at any time. Changes will be posted on this page.</p>
          <h2 className="text-xl font-semibold font-display mt-6">Contact Us</h2>
          <p>For inquiries regarding these terms, please contact us via our Contact page.</p>
        </div>
      )}
    </div>
  )
}
