import { useState } from 'react'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

const faqs = [
  {
    qAr: 'ما هي أنواع العطور المتوفرة؟',
    qEn: 'What types of perfumes do you offer?',
    aAr: 'نقدم مجموعة واسعة من العطور تشمل دهن العود، والبخور، وزيوت المسك، والزيوت الزهرية. لدينا أيضاً عطور خاصة ومنتجات للامتثال والخدمات المهنية.',
    aEn: 'We offer a wide range of perfumes including oud oils, incense, musk oils, and flower oils. We also have signature perfumes and professional compliance services.',
  },
  {
    qAr: 'هل تقومون بالتوصيل داخل الكويت؟',
    qEn: 'Do you deliver within Kuwait?',
    aAr: 'نعم، نقوم بالتوصيل داخل دولة الكويت. تختلف أوقات التوصيل حسب الموقع وتوافر المخزون.',
    aEn: 'Yes, we deliver within Kuwait. Delivery times may vary based on location and stock availability.',
  },
  {
    qAr: 'ما هي طرق الدفع المتاحة؟',
    qEn: 'What payment methods are accepted?',
    aAr: 'نقبل الدفع عبر البوابة الإلكترونية الآمنة من uPayments والتي تدعم بطاقات KNET وفيزا وماستركارد وأبل باي.',
    aEn: 'We accept payment through the secure uPayments gateway supporting KNET, Visa, MasterCard, and Apple Pay.',
  },
  {
    qAr: 'هل يمكنني إرجاع المنتج؟',
    qEn: 'Can I return a product?',
    aAr: 'نظراً لطبيعة المنتجات (العطور والزيوت)، لا يمكن إرجاع أو استبدال المنتجات إلا في حالة وجود عيب تصنيعي. يرجى التواصل معنا خلال 7 أيام من الاستلام.',
    aEn: 'Due to the nature of our products (perfumes and oils), returns or exchanges are only accepted in case of manufacturing defects. Please contact us within 7 days of receipt.',
  },
  {
    qAr: 'هل لديكم خدمة تصميم عطور خاصة؟',
    qEn: 'Do you offer custom perfume design?',
    aAr: 'نعم، نقدم خدمة تصميم عطور خاصة للأفراد والشركات. يرجى التواصل معنا عبر صفحة الخدمات للمزيد من التفاصيل.',
    aEn: 'Yes, we offer custom perfume design services for individuals and businesses. Please contact us via our Services page for more details.',
  },
  {
    qAr: 'كيف أتواصل مع خدمة العملاء؟',
    qEn: 'How can I contact customer service?',
    aAr: 'يمكنك التواصل معنا عبر صفحة اتصل بنا، أو عبر الواتساب، أو من خلال حساباتنا على وسائل التواصل الاجتماعي.',
    aEn: 'You can contact us through our Contact page, via WhatsApp, or through our social media channels.',
  },
]

export function FAQ() {
  useLingui()
  const { locale } = useLocale()
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  return (
    <section className="max-w-3xl mx-auto px-4 py-12 sm:py-20">
      <h2 className="text-2xl font-semibold font-display text-center mb-10">{i18n.t('FAQ')}</h2>
      <div className="space-y-2">
        {faqs.map((faq, i) => (
          <div key={i} className="border border-border rounded-md overflow-hidden">
            <button
              id={`faq-question-${i}`}
              type="button"
              onClick={() => setOpenIndex(openIndex === i ? null : i)}
              className="w-full flex items-center justify-between px-6 py-4 text-left rtl:text-right hover:bg-surface transition-colors duration-200"
              aria-expanded={openIndex === i}
              aria-controls={`faq-answer-${i}`}
            >
              <span className="font-medium">{locale === 'ar' ? faq.qAr : faq.qEn}</span>
              <svg
                className={`w-5 h-5 transition-transform duration-300 ${openIndex === i ? 'rotate-180' : ''}`}
                fill="none" viewBox="0 0 24 24" stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            <div
              id={`faq-answer-${i}`}
              role="region"
              aria-labelledby={`faq-question-${i}`}
              className="grid transition-[grid-template-rows] duration-300 ease-out"
              style={{ gridTemplateRows: openIndex === i ? '1fr' : '0fr' }}
            >
              <div className="overflow-hidden">
                <div className={`px-6 pb-4 text-base text-ink-muted leading-relaxed break-words transition-opacity duration-200 ${openIndex === i ? 'opacity-100 delay-[75ms]' : 'opacity-0'}`}>
                  {locale === 'ar' ? faq.aAr : faq.aEn}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
