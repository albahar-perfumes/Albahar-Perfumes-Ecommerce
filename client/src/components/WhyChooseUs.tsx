import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { useEffect, useRef, useState } from 'react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

const icons = [
  <svg key="shield" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>,
  <svg key="sparkle" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z"/></svg>,
  <svg key="truck" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="1"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
]

export function WhyChooseUs() {
  useLingui()
  const { locale } = useLocale()
  const items = [
    {
      titleAr: 'عود أصلي ١٠٠٪',
      titleEn: '100% Original Oud',
      descAr: 'تسوق العود والبخور والعطور العربية الأصلية في الكويت. نقدم عطورًا فاخرة بجودة عالية من مصادر موثوقة.',
      descEn: 'Shop authentic oud, bakhoor, and Arabic perfumes in Kuwait. We offer high-quality luxury fragrances from trusted sources.',
    },
    {
      titleAr: 'عطور عربية فاخرة',
      titleEn: 'Luxury Arabic Perfumes',
      descAr: 'اكتشف العطور الشرقية الفاخرة ذات الثبات الطويل المصنوعة من زيوت عالية الجودة، مناسبة للاستخدام اليومي والمناسبات والهدايا.',
      descEn: 'Discover long-lasting luxury oriental perfumes made from high-quality oils, perfect for daily use, occasions, and gifts.',
    },
    {
      titleAr: 'توصيل سريع داخل الكويت',
      titleEn: 'Fast Delivery in Kuwait',
      descAr: 'اطلب العود والبخور المفضل لديك عبر الإنترنت مع توصيل سريع داخل الكويت وخيارات دفع آمنة.',
      descEn: 'Order your favorite oud and bakhoor online with fast delivery across Kuwait and secure payment options.',
    },
  ]

  const sectionRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = sectionRef.current
    if (!el) return
    const obs = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); obs.disconnect() }
    }, { threshold: 0.3 })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  return (
    <section ref={sectionRef} className="bg-primary text-white py-12 sm:py-20">
      <div className="max-w-6xl mx-auto px-4">
        <h2 className="text-3xl sm:text-4xl md:text-5xl font-light font-display text-center mb-20 tracking-[-0.02em]">
          {i18n.t('Why Choose {brand}?', { brand: ALBAHAR_BRAND })}
        </h2>
        <div className="grid md:grid-cols-3 gap-8 md:gap-16">
          {items.map((item, i) => (
            <div key={i} className={`flex flex-col items-start border-t border-white/20 pt-8 hover:-translate-y-1 transition-transform duration-200 ${visible ? 'animate-fade-in-up' : 'opacity-0'}`} style={{ animationDelay: `${200 + i * 150}ms`, animationFillMode: 'backwards' }}>
              <div className="text-white/70 mb-6">
                {icons[i]}
              </div>
              <h3 className="text-xl font-semibold font-display mb-3">{locale === 'ar' ? item.titleAr : item.titleEn}</h3>
              <p className="text-base text-white/70 leading-relaxed max-w-[32ch]">{locale === 'ar' ? item.descAr : item.descEn}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
