import { getDb } from './index.js'
import { oilVariantRows, OIL_BASE_VOLUME_LABEL } from './variant-policy.js'
import bcrypt from 'bcryptjs'

const CATEGORIES = [
  { name_ar: 'دهن العود', name_en: 'Oud Oils', slug: 'oud-oils' },
  { name_ar: 'زيوت العطور', name_en: 'Perfume Oils', slug: 'perfume-oils' },
  { name_ar: 'عود البخور', name_en: 'Incense', slug: 'incense' },
  { name_ar: 'دهن الورد', name_en: 'Flower Oils', slug: 'flower-oils' },
  { name_ar: 'عطور', name_en: 'Perfumes', slug: 'perfumes' },
  { name_ar: 'خدمات', name_en: 'Services', slug: 'services' },
]

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-–—|/\\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

interface ProductSeed {
  sku: string
  name_ar: string
  name_en: string
  description_ar: string
  description_en: string
  price: number
  compare_at_price: number | null
  category_slug: string
  tags: string
  concentration: string | null
  volume: string
  stock: number
  images: string
  origin?: string
  featured: number
}

const PRODUCTS: ProductSeed[] = [
  { sku: 'OUD-PRACHIN', name_ar: 'زيت براشين تاي عود في الكويت – زيت عود فاخر طويل الثبات | البحر للعطور', name_en: 'Prachin Thai Oud Oil in Kuwait - Long-lasting Luxury Oud Oil | Al Bahar Perfumes', origin: 'Thailand', description_ar: `زيت براشين تاي عود في الكويت – زيت عود فاخر طويل الثبات من البحر للعطور

زيت براشين تاي عود هو زيت عود فاخر وطويل الثبات لعشاق الروائح الغنية والغريبة والعطور الأصلية المستخلصة من خشب العود. يقدم هذا زيت عود تايلاندي رائحة خشبية غنية وجذابة تناسب الرجال والنساء على حد سواء.

لماذا تستخدم زيت براشين تاي عود:

مصنوع من مستخلصات خشب العود التايلاندي عالية الجودة لضمان شدة وثبات طويل.

رائحة خشبية غنية وغريبة تدوم لساعات.

مثالي للاستخدام اليومي، المناسبات الخاصة، والهدايا الفاخرة.

مناسب لمن يحب زيوت العود الأصلية والفاخرة بتوقيع فريد.

لماذا تشتري من البحر للعطور:

ضمان 100% أصلي وزيت براشين تاي عود أصلي.

زيوت فاخرة حصرية مخصصة لعملاء الكويت.

متجر موثوق يوفر تسوق آمن وتوصيل موثوق.

خبرة في زيوت العود الفاخرة لضمان رائحة غنية وطويلة الثبات في كل مرة.

تسوق الآن زيت براشين تاي عود أونلاين في الكويت واستمتع بالأصالة والفخامة والرائحة الغنية حصريًا من البحر للعطور الكويت.`, description_en: `Experience the richness of Prachin Thai Oud Oil in Kuwait from Albahar Perfumes — a premium natural agarwood oil designed for connoisseurs of authentic, long-lasting oriental fragrances. Sourced from the finest Thai agarwood in Prachin Buri province, this oil delivers a distinctive woody aroma with subtle floral undertones and a smooth, warm finish. Unlike synthetic perfumes, this natural oud oil develops beautifully on the skin, revealing layers of depth over time. Perfect for those seeking pure agarwood oil in Kuwait, Thai oud, or a long-lasting natural fragrance for daily wear and special occasions.`, price: 25, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, prachin oud, agarwood oil', concentration: null, volume: '3ml', stock: 50, images: '["product-prachin-thai-oud.webp"]', featured: 1 },
  { sku: 'OUD-KOHKONG-SPECIAL', name_ar: 'زيت عود كوه كونغ الخاص في الكويت | زيت عود نقي طويل الأمد – البحر للعطور', name_en: 'Koh Kong Special Oud Oil Kuwait | Pure Long Lasting Agarwood Oil - Albahar Perfumes', origin: 'Cambodia', description_ar: `هل تبحث عن شراء دهن عود في الكويت؟يقدم دهن عود كوه كونغ سبيشل من البحر للعطور زيت عود فاخر مناسب لمن يفضلون الروائح العميقة والثابتة.

يتم استخلاصه من أجود أنواع خشب العود في كوه كونغ – كمبوديا، ليمنحك رائحة خشبية ناعمة مع لمسة دافئة وحلاوة خفيفة. هذا المنتج مثالي لمن يبحث عن عود في الكويت، شراء عود في الكويت، دهن عود فاخر، وزيت عود طبيعي.

تركيبته المركزة تمنح ثباتاً يدوم طويلاً (حوالي 6–12 ساعة)، مما يجعله مناسباً للاستخدام اليومي والمناسبات. اختيار مثالي لعشاق العود الفاخر في الكويت.

تفاصيل المنتج:العلامة التجارية: البحر للعطورالنوع: زيت عود طبيعي (خالٍ من الكحول)المنشأ: كوه كونغ – كمبودياالرائحة: خشبية دافئة مع لمسة حلوةالفوحان: متوسط إلى قويللجنسين: نعم

كمية قليلة تكفي للحصول على تأثير يدوم طويلاً. اطلب الآن مع توصيل سريع داخل الكويت.`, description_en: `Looking for premium oud oil in Kuwait? Koh Kong Special Oud Oil from Albahar Perfumes offers a luxurious oud experience for those who prefer deep, long-lasting fragrances. Extracted from the finest agarwood in Koh Kong, Cambodia, it delivers a soft woody scent with warm undertones and subtle sweetness. Perfect for those seeking agarwood in Kuwait, premium oud oil, and natural oud perfume. Its concentrated formula provides long-lasting performance of approximately 6–12 hours, making it ideal for daily wear and special occasions in Kuwait.`, price: 45, compare_at_price: null, category_slug: 'oud-oils', tags: 'cambodian oud, koh kong, special grade', concentration: null, volume: '3ml', stock: 50, images: '["product-koh-kong-oud.webp"]', featured: 1 },
  { sku: 'OUD-HINDI-ANTIQUE', name_ar: 'زيت عود هندي معتق في الكويت | زيت عود نقي طويل الأمد – البحر للعطور', name_en: 'Hindi Antique Oud Oil Kuwait | Pure Long Lasting Agarwood Oil - Albahar Perfumes', origin: 'India', description_ar: `اشتري دهن العود الهندي الأنتيك في الكويت من البحر للعطور واستمتع بفخامة العود المعتق الطبيعي المصمم خصيصاً لعشاق العود الأصيل. يتميز هذا الدهن الفاخر برائحة خشبية داكنة مع دفء دخاني وثبات قوي مستوحى من العود الهندي التقليدي المعروف في الخليج بفخامته وطابعه الشرقي العريق.

منذ أول قطرة، تنطلق نفحات العود الطبيعي المكثف ممزوجة بعمق ترابي ولمسات جلدية ناعمة تمنح العطر حضوراً شرقياً فاخراً يدوم لساعات طويلة مع فوحان قوي وثبات غني على البشرة والملابس.

يُعد مثالياً لمن يبحث عن دهن عود أصلي في الكويت، عود هندي فاخر، زيت عود مركز، وعطر عربي فاخر عبر الإنترنت. كما أنه مناسب للمجالس، المناسبات المسائية، الضيافة، يوم الجمعة، والاستخدام الفاخر اليومي.

وعلى عكس العطور الصناعية، يقدم دهن العود الهندي الأنتيك تجربة طبيعية أكثر فخامة مع ثبات عميق يحافظ على طابع العود الشرقي الأصيل. تم تصميمه لعشاق العطور الفاخرة في الكويت ليجمع بين الرقي والأصالة والفخامة في كل قطرة.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطور

نوع المنتج: دهن عود هندي أنتيك فاخر

النوتات العطرية: عود خشبي داكن، دفء دخاني، لمسات جلدية ترابية

التركيز: زيت عود مركز فاخر

الثبات: فوحان قوي وثبات طويل

مناسب لـ: المجالس، الضيافة، المناسبات، الاستخدام الفاخر

👉 اطلب الآن واستمتع بدهن العود الهندي الأصيل طويل الثبات في الكويت.`, description_en: `Buy premium aged Hindi antique oud oil in Kuwait from Albahar Perfumes and experience the luxury of authentic aged agarwood, specially crafted for lovers of genuine traditional oud. This exceptional oil features deep dark woody notes with warm smokiness and powerful longevity, inspired by the classic Indian oud prized throughout the Gulf for its richness and heritage. From the first drop, intense natural oud notes unfold with earthy depth and soft leathery accents, giving the fragrance a luxurious oriental presence that lasts for hours with strong projection and rich longevity on skin and clothes.`, price: 45, compare_at_price: null, category_slug: 'oud-oils', tags: 'indian oud, hindi antique, aged oud', concentration: null, volume: '3ml', stock: 50, images: '["product-hindi-antique-oud.webp"]', featured: 1 },
  { sku: 'OUD-VIETNAMESE', name_ar: 'فيتنامي - زيت عود فيتنامي في الكويت – زيت عود فاخر | البحر للعطور', name_en: 'Vietnamese Agarwood Oil Kuwait - Premium Oud Oil | Albahar Perfumes', origin: 'Vietnam', description_ar: `هل تبحث عن شراء زيت عود فيتنامي في الكويت؟اكتشف فخامة زيت عود فيتنامي في الكويت من البحر للعطور، وهو زيت عود طبيعي فاخر مستخلص من أجود أنواع خشب العود الفيتنامي المعروف بعمقه ورائحته القوية وثباته الطويل.

يقدم هذا العطر الفاخر رائحة شرقية قوية وناعمة في نفس الوقت، تجمع بين النفحات الخشبية الداكنة والحلاوة الترابية مع لمسات دخانية خفيفة وراقية. وهو مثالي لمن يبحث عن زيت عود في الكويت، شراء عود، زيت عود فيتنامي، عود فاخر، وزيت عود يدوم طويلاً.

يُعتبر العود الفيتنامي من أكثر أنواع العود طلباً في سوق الخليج بسبب قوته وثباته العالي، مما يجعله مناسباً لمحبي العطور الشرقية القوية والفاخرة في الكويت.

وعلى عكس العطور الصناعية، يتطور هذا الزيت الطبيعي تدريجياً على البشرة ليكشف عن طبقات خشبية أعمق مع الحفاظ على رائحة أنيقة وثابتة طوال اليوم.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطورالنوع: زيت عود طبيعي فاخرالمنشأ: فيتنامالرائحة: خشبية عميقة، دخانية، حلاوة ترابيةالثبات: يدوم طويلاً جداً (8–12 ساعة أو أكثر)الفوحان: قوي وفاخرمناسب لـ: الرجال والنساء

👉 خيار مثالي لمن يبحث عن زيت عود فيتنامي أصلي وفاخر في الكويت بجودة عالية وأداء قوي.`, description_en: `Looking for premium Vietnamese oud oil in Kuwait? Discover the luxury of Vietnamese Agarwood Oil from Albahar Perfumes — a premium natural oud oil extracted from the finest Vietnamese agarwood, renowned for its depth, intensity, and long-lasting performance. This luxurious fragrance offers a powerful yet smooth oriental scent, combining dark woody notes with earthy sweetness and subtle refined smoky touches. Ideal for those seeking oud oil in Kuwait, Vietnamese oud, premium agarwood, and long-lasting oud perfume. Vietnamese oud is one of the most sought-after agarwood varieties due to its distinctive floral and woody character.`, price: 28, compare_at_price: null, category_slug: 'oud-oils', tags: 'vietnamese oud, agarwood oil', concentration: null, volume: '3ml', stock: 50, images: '["product-vietnamese-oud.webp"]', featured: 0 },
  { sku: 'OUD-SOUTH-THAI', name_ar: 'دهن عود جنوب تايلاند – زيت عود طبيعي أصلي في الكويت | البحر للعطور', name_en: 'South Thailand Oud Oil - Original Natural Agarwood Oil in Kuwait | Albahar Perfumes', origin: 'Thailand', description_ar: `هل تبحث عن شراء دهن عود في الكويت؟يقدم دهن عود جنوب تايلاند من البحر للعطور زيت عود طبيعي فاخر مناسب لعشاق الروائح العميقة والثابتة.

يتم استخلاص هذا العود من أجود أنواع خشب العود في جنوب تايلاند، ليمنحك رائحة خشبية ناعمة مع لمسة دافئة وحلاوة خفيفة تتطور مع الوقت على البشرة. هذا المنتج مثالي لمن يبحث عن عود في الكويت، شراء عود في الكويت، دهن عود، وزيت عود طبيعي.

يتميز هذا الزيت بتركيبة مركزة تمنحه ثباتاً طويلاً وفوحاناً قوياً، مما يجعله مناسباً للاستخدام اليومي والمناسبات. وهو خيار مثالي لمن يبحث عن عود فاخر في الكويت وتجربة عطرية أصلية.

تفاصيل المنتج:العلامة التجارية: البحر للعطورالنوع: زيت عود طبيعي (خالٍ من الكحول)المنشأ: جنوب تايلاندالرائحة: خشبية دافئة مع لمسة حلوةالثبات: يدوم طويلاًللجنسين: نعم

إذا كنت تبحث عن أفضل دهن عود في الكويت فهذا المنتج هو الخيار المثالي.👉 اطلب الآن مع توصيل سريع داخل الكويت.`, description_en: `Looking for premium oud oil in Kuwait? South Thailand Oud Oil from Albahar Perfumes offers a luxurious natural agarwood oil perfect for lovers of deep, long-lasting fragrances. Extracted from the finest agarwood in Southern Thailand, it delivers a soft woody scent with warm undertones and subtle sweetness that develops beautifully on the skin. This product is ideal for those seeking agarwood in Kuwait, oud oil, and natural oud perfume. Its concentrated formula provides excellent longevity of 6–12 hours, making it suitable for daily wear and special occasions.`, price: 30, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, south thailand, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-south-thailand-oud.webp"]', featured: 0 },
  { sku: 'OUD-BURMI', name_ar: 'دهن العود البورمي في الكويت - دهن عود فاخر يدوم طويلاً | البحر للعطور', name_en: 'Burmi Oud Oil in Kuwait - Long-Lasting Luxury Oud oil | Albahar Perfumes', origin: 'Myanmar', description_ar: `الشرقية الأصيلة. يتميز هذا الدهن المركز برائحة عود قوية وغنية ممزوجة بدفء دخاني وعمق خشبي يعكس التراث الفاخر للعطور العربية التقليدية.

من أول استخدام، تنطلق نفحات العود الداكن مع لمسات راتنجية دافئة وطبقات ترابية ناعمة تضيف طابعاً فاخراً ومميزاً. ومع تطور الرائحة على البشرة، تصبح أكثر نعومة وتوازناً مع ثبات قوي يدوم لساعات طويلة وفوحان راقٍ يعكس الفخامة الحقيقية.

مثالي لمن يبحث عن دهن عود في الكويت، عود بورمي أصلي، زيت عود طبيعي، دهن عود يدوم طويلاً، وعطر عربي فاخر مركز عبر الإنترنت. كما أنه مناسب للمجالس، الضيافة، صلاة الجمعة، المناسبات، والاستخدام الفاخر اليومي.

وعلى عكس العطور الصناعية، يقدم دهن العود البورمي تجربة طبيعية أصيلة تعكس عمق العود الشرقي الفاخر ليمنح إحساساً بالتميز والفخامة في كل قطرة.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطور

النوع: دهن عود بورمي فاخر مركز

الرائحة: عود خشبي داكن، راتنج دخاني، دفء ترابي

الأداء: فوحان قوي وثبات طويل

مناسب لـ: المجالس، المناسبات، الضيافة، الاستخدام الفاخر

👉 اطلب الآن واستمتع بدهن العود البورمي الفاخر طويل الثبات في الكويت.`, description_en: `Discover the richness of Burmi (Burmese) Oud Oil in Kuwait from Albahar Perfumes — a premium natural agarwood oil with a distinctive, complex character. Burmese oud is prized for its unique profile combining deep woody notes with sweet, floral undertones and a hint of traditional incense. This oil represents one of the finest expressions of agarwood from Myanmar, offering a well-balanced fragrance that develops beautifully on the skin. Perfect for connoisseurs who appreciate the depth and complexity of rare regional ouds.`, price: 45, compare_at_price: null, category_slug: 'oud-oils', tags: 'burmese oud, burmi, myanmar', concentration: null, volume: '3ml', stock: 50, images: '["product-burmi-oud.webp"]', featured: 1 },
  { sku: 'OUD-LAOSI', name_ar: 'زيت عود لاوسي في الكويت – عود فاخر | البحر للعطور', name_en: 'Laosi Agarwood Oil Kuwait - Premium Oud | Albahar Perfumes', origin: 'Laos', description_ar: `اشتري دهن العود اللاوسي في الكويت من البحر للعطور واستمتع بعمق الفخامة في العود الطبيعي الفاخر المصمم لعشاق الروائح الراقية. يتم تصنيع هذا الدهن العطري المركز من خشب العود اللاوسي عالي الجودة المعروف بعمقه الخشبي القوي، ودفئه الدخاني الأنيق، وطابعه الشرقي الذي يدوم طويلاً والمفضل في الكويت ودول الخليج.

تبدأ الرائحة بنفحات عود طبيعية قوية ممزوجة بالراتنج الدافئ ولمسات ترابية ناعمة تمنح إحساساً فورياً بالفخامة والرقي. ومع استقرار العطر على البشرة، يصبح أكثر نعومة وتوازناً، ويتحول إلى رائحة مميزة تدوم لساعات طويلة مع فوحان قوي وحضور عطري أنيق.

مثالي لمن يبحث عن دهن عود في الكويت، عود لاوسي فاخر، زيت عود طبيعي، دهن عود يدوم طويلاً، وعطر عربي فاخر مركز عبر الإنترنت. كما أنه مناسب للمجالس، الضيافة، يوم الجمعة، والمناسبات الخاصة.

وعلى عكس العطور الصناعية، يقدم دهن العود اللاوسي تجربة طبيعية أصيلة تعكس تراث العطور العربية الفاخرة مع عمق ونقاء وفخامة حقيقية.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطور

النوع: دهن عود لاوسي فاخر (مركز)

النوتات: عود خشبي، راتنج دخاني، دفء ترابي

الأداء: فوحان قوي وثبات طويل

مناسب لـ: المجالس، المناسبات، الضيافة، الاستخدام الفاخر

👉 اطلب الآن واستمتع بدهن العود اللاوسي الأصلي الفاخر في الكويت.`, description_en: `Buy premium Laotian oud oil in Kuwait from Albahar Perfumes and experience the depth of luxury in natural agarwood, crafted for lovers of refined fragrances. This concentrated oil is produced from high-quality Laotian agarwood known for its powerful woody depth, elegant smoky warmth, and long-lasting oriental character beloved in Kuwait and the Gulf. The fragrance opens with strong natural oud notes blended with warm resin and soft earthy touches, creating an immediate sense of luxury and sophistication. As the scent settles on the skin, it becomes softer and more balanced, transforming into a distinctive fragrance that reflects true agarwood craftsmanship.`, price: 35, compare_at_price: null, category_slug: 'oud-oils', tags: 'laotian oud, laosi, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-laosi-oud.webp"]', featured: 0 },
  { sku: 'OUD-TRAT', name_ar: 'زيت عود ترات في الكويت – عود فاخر | البحر للعطور', name_en: 'Trat Agarwood Oil Kuwait - Premium Oud | Albahar Perfumes', origin: 'Thailand', description_ar: `ارتقِ بعطرك مع زيت عود ترات في الكويت من البحر للعطور — عود فاخر ونادر مصنوع لعشاق العطور الراقية. يتم استخراجه من أجود أنواع خشب العود ليمنحك رائحة خشبية عميقة وناعمة تعكس الفخامة والأصالة.

مثالي لمن يبحث عن شراء دهن عود في الكويت، أفضل عطر عود، زيت عود أصلي، عود يدوم طويلاً في الكويت، حيث يتميز هذا العطر بطابعه الغني وثباته القوي.

✨ تفاصيل المنتج:

• النوع: زيت عود طبيعي 100%• العلامة التجارية: البحر للعطور• الرائحة: خشبية دافئة مع لمسة حلاوة• الثبات: يدوم طويلاً (8–12 ساعة)• الاستخدام: يومي، مناسبات، هدايا• الجنس: للجنسين

تركيبته المركزة الخالية من الكحول تمنحك ثباتاً قوياً بكمية قليلة. مناسب لطقس الكويت ويجمع بين الفخامة والقوة.

👉 اكتشف فخامة العود في الكويت الآن مع البحر للعطور.`, description_en: `Elevate your fragrance with Trat Oud Oil in Kuwait from Albahar Perfumes — a rare and luxurious oud crafted for fans of fine fragrances. Extracted from the finest agarwood, it delivers a deep, smooth woody scent that embodies luxury and authenticity. Ideal for those seeking oud oil in Kuwait, the best oud fragrance, authentic oud, and long-lasting oud perfume. This oil features a rich character with powerful longevity of 8–12 hours and is perfect for daily wear and special occasions.`, price: 25, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, trat, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-trat-oud.webp"]', featured: 0 },
  { sku: 'OUD-KOCHANG', name_ar: 'كو جانج - زيت عود كو شانج | البحر للعطور – تسوق العود الفاخر أونلاين في الكويت', name_en: 'Ko Chang Oud Oil Kuwait | Pure Long Lasting Agarwood Oil - Albahar Perfumes', origin: 'Thailand', description_ar: `مستوحى من الأجواء الهادئة والطابع الاستوائي لجزر تايلاند الشهيرة، يقدم زيت عود كو تشانغ في الكويت من البحر للعطور تجربة عود راقية صُممت لعشاق العطور الفاخرة في الكويت.

تبدأ هذه الرائحة الفاخرة بنفحات خشبية ناعمة ممزوجة بدفء ذهبي ولمسات دخانية خفيفة مع حلاوة ناعمة، لتمنحك عطراً أنيقاً ومريحاً يدوم طويلاً. ومع تطور الرائحة يظهر عمق شرقي غني يظل قريباً من البشرة ويترك أثراً فاخراً لساعات طويلة.

تم تصميم هذا الزيت لمن يبحث عن زيت عود في الكويت، شراء عود، زيت عود تايلندي، زيت عود يدوم طويلاً، وعطر عود فاخر، حيث يجمع بين فخامة العود التقليدي والطابع العصري الخفيف المناسب لأجواء الكويت والاستخدام اليومي.

وعلى عكس زيوت العود الثقيلة، يركز هذا العطر على التوازن والنعومة والأناقة، مما يجعله مناسباً للعمل والمجالس والمناسبات والاستخدام الشخصي الفاخر.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطورالنوع: زيت عود طبيعي فاخرالإلهام: كو تشانغ – تايلاندالرائحة: خشبية ناعمة مع لمسات دخانية وحلاوة خفيفةالثبات: يدوم طويلاً (6–12 ساعة أو أكثر)الفوحان: أنيق ومتوازنمناسب لـ: الرجال والنساء

👉 تجربة عود تايلندية عصرية صُممت لعشاق العطور الفاخرة في الكويت.`, description_en: `Inspired by the tranquil tropical atmosphere of Thailand's famous islands, Ko Chang Oud Oil in Kuwait from Albahar Perfumes offers a refined oud experience for lovers of luxury fragrances. This premium oil opens with soft woody notes blended with golden warmth and subtle smokiness, creating an elegant and comforting scent that lasts for hours. As the fragrance develops, a rich oriental depth emerges, leaving a distinguished trail close to the skin. Perfect for those seeking Thai oud oil in Kuwait, premium agarwood, or a long-lasting natural fragrance that exudes sophistication.`, price: 25, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, ko chang, island oud', concentration: null, volume: '3ml', stock: 50, images: '["product-ko-chang-oud.webp"]', featured: 0 },
  { sku: 'OUD-PURSAT', name_ar: 'زيت عود بورسات في الكويت – عود فاخر طبيعي | البحر للعطور', name_en: 'Pursat Agarwood Oil Kuwait - Premium Oud | Albahar Perfumes', origin: 'Cambodia', description_ar: `ارتقِ بتجربة عطرك مع زيت عود بورسات في الكويت من البحر للعطور 🔥زيت عود طبيعي فاخر وقوي صُمم لعشاق الروائح الشرقية الجريئة والفاخرة التي تدوم طويلاً.

مستخرج من منطقة بورسات الشهيرة في كمبوديا، يتميز هذا الزيت برائحة خشبية عميقة مع طبقات راتنجية غنية ولمسات دخانية دافئة وحلاوة ترابية مميزة. وهو مثالي لمن يبحث عن زيت عود في الكويت، شراء عود، زيت عود كمبودي، عود فاخر، وزيت عود يدوم طويلاً.

على عكس العطور الخفيفة، يقدم هذا الزيت تجربة عود قوية وفاخرة تدوم لساعات طويلة، مع فوحان أنيق يتطور على البشرة ليمنحك حضوراً قوياً ومميزاً.

مثالي للاستخدام اليومي والمجالس والمناسبات الخاصة في الكويت حيث يُفضل العود القوي والأصيل.

🧾 مميزات المنتج

✔ زيت عود كمبودي فاخر✔ ثبات قوي يدوم طويلاً✔ رائحة خشبية ودخانية عميقة✔ تجربة عود فاخرة للكويت✔ مناسب للرجال والنساء

👉 اطلب الآن من البحر للعطور واستمتع بـ زيت عود فاخر حقيقي في الكويت.`, description_en: `Elevate your fragrance experience with Pursat Oud Oil in Kuwait from Albahar Perfumes — a premium natural oud oil for lovers of bold, luxurious oriental scents that last. Sourced from the famous Pursat region of Cambodia, this oil features deep woody notes with rich resinous layers, warm smoky touches, and distinctive earthy sweetness. Perfect for those seeking oud oil in Kuwait, Cambodian oud, premium oud, and long-lasting oud oil. Unlike light fragrances, this oil delivers a bold and luxurious oud experience that lasts for hours, with an elegant projection that evolves beautifully on the skin.`, price: 35, compare_at_price: null, category_slug: 'oud-oils', tags: 'cambodian oud, pursat, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-pursat-oud.webp"]', featured: 0 },
  { sku: 'OUD-KOHKONG', name_ar: 'زيت عود كوه كونج كمبودي في الكويت – عود فاخر طبيعي | البحر للعطور', name_en: 'Koh Kong Agarwood Oil Kuwait - Premium Oud | Albahar Perfumes', origin: 'Cambodia', description_ar: `ريحة قوية وثابتة ما تنسى

زيت عطري من البحر بحجم ٣ مل، بنفحات بخور كمبودي ثقيل ومميز، يعطيك حضور فخم يلفت الانتباه من أول لحظة. مثالي للمناسبات والطلعات الخاصة.

• 
رائحة العطر: بخور قوي وأصلي

• 
المناسبة: للمناسبات الخاصة

• 
بلد المنشأ: كمبوديا

• 
الحجم: ٣ مل

• 
الجنس: للجنسين

ريحة تراثية، قوية، وفيها هيبة ما توصف.`, description_en: `A powerful and unforgettable fragrance. This 3ml natural oil from Albahar Perfumes features heavy Cambodian incense notes that command attention from the first moment. Perfect for special occasions and gatherings. The scent is strong, authentic, and carries an indescribable majesty — a traditional scent with might and presence.`, price: 35, compare_at_price: null, category_slug: 'oud-oils', tags: 'cambodian oud, koh kong', concentration: null, volume: '3ml', stock: 50, images: '["product-koh-kong-cambodia.webp"]', featured: 0 },
  { sku: 'OUD-SUMBAWA', name_ar: 'زيت عود سومباوا في الكويت | زيت عود نقي طويل الثبات – البحر للعطور', name_en: 'Sumbawa Agarwood Oil Kuwait | Pure Long Lasting Oud Oil - Albahar Perfumes', origin: 'Indonesia', description_ar: `ليست كل أنواع العود ناعمة وخفيفة. تم تصميم زيت عود سومباوا في الكويت من Albahar Perfumes للأشخاص الذين يفضلون العطور العميقة والقوية ذات الحضور الفاخر. يقدم هذا الزيت الفاخر طابعًا شرقيًا غنيًا مستوحى من فخامة العود التقليدي وثقافة العطور العربية الأصيلة.

من أول قطرة تنطلق نفحات بخورية دخانية كثيفة ممزوجة بالأخشاب الداكنة واللمسات الراتنجية الدافئة. وعلى عكس العطور الخفيفة، يمنحك عود سومباوا حضورًا قويًا وفخمًا يدوم طويلًا. تركيبته المركزة تتفاعل بشكل رائع مع البشرة لتمنحك ثباتًا وفوحانًا يناسب سوق العطور الفاخرة في الكويت.

يُعتبر هذا العود مثاليًا للسهرات، المجالس، المناسبات الرسمية، الأعياد، والفعاليات التقليدية التي يفضل فيها العود العربي القوي. مناسب للرجال والنساء الباحثين عن زيت عود ثقيل في الكويت ودهن عود فاخر وعود عربي طويل الثبات وعطر شرقي فاخر.

الرائحة تجمع بين البخور الدخاني، الأخشاب الداكنة، والدفء الراتنجي العميق لتمنحك شخصية ملكية راقية تدوم لساعات طويلة.

تفاصيل المنتج

نوع الرائحة: عود شرقي ثقيل

المكونات الرئيسية: بخور دخاني، أخشاب داكنة، لمسات راتنجية دافئة

النوع: زيت عود مركز فاخر

الجنس: للجنسين

مناسب لـ: المجالس، الأعراس، المناسبات الفاخرة، الهدايا

العلامة التجارية: Albahar Perfumes

زيت عود صُمم لمن يريد أن تترك رائحته أثرًا قويًا قبل وبعد كل حضور.`, description_en: `Not all oud oils are soft and light. Sumbawa Agarwood Oil in Kuwait from Albahar Perfumes is designed for those who prefer deep, powerful fragrances with a luxurious presence. This premium oil delivers a rich oriental character inspired by the tradition of classic oud and authentic Arabic perfumery. From the first drop, dense smoky incense notes unfold with dark woods and warm resinous touches. Unlike light fragrances, Sumbawa oud offers a strong, luxurious presence that lasts. Its concentrated formula interacts beautifully with the skin, providing longevity and projection suitable for evening wear and special occasions.`, price: 20, compare_at_price: null, category_slug: 'oud-oils', tags: 'indonesian oud, sumbawa, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-sumbawa-oud.webp"]', featured: 0 },
  { sku: 'OUD-CHANTHABURI', name_ar: 'جانتانابوري - زيت عود جانتانابوري من البحر للعطور – عطر عود فاخر مميز للرجال والنساء | الكويت', name_en: 'Chanthaburi Oud Oil Kuwait - Premium Natural Agarwood Oil | Albahar Perfumes', origin: 'Thailand', description_ar: `هل تبحث عن شراء زيت عود فاخر في الكويت؟يقدم زيت عود تشانثابوري من البحر للعطور تجربة عطرية فاخرة مستوحاة من تقاليد العود التايلندي الأصيل. يتميز هذا الزيت الطبيعي برائحة خشبية ناعمة مع عمق راتنجي دافئ ولمسات حلاوة طبيعية.

يعتبر مثالياً لمن يبحث عن زيت عود في الكويت، شراء عود، زيت عود تايلندي، عود فاخر، وزيت عود يدوم طويلاً، حيث يمنحك تجربة عطر شرقي أصيلة مناسبة للاستخدام اليومي والمجالس والمناسبات الخاصة.

وعلى عكس العطور الصناعية القوية، تتطور رائحة زيت عود تشانثابوري تدريجياً على البشرة لتمنحك إحساساً دافئاً وأنيقاً يدوم طوال اليوم. كما أن تركيبته المتوازنة تجعله مثالياً لسوق العطور الفاخرة في الكويت.

🧾 مميزات المنتج

✔ زيت عود طبيعي فاخر✔ مستوحى من العود التايلندي الأصيل✔ رائحة خشبية ناعمة مع لمسات راتنجية✔ عطر شرقي يدوم طويلاً✔ مناسب للرجال والنساء

👉 استمتع بفخامة العود الأصيل في الكويت مع توصيل سريع من البحر للعطور.`, description_en: `Looking for premium oud oil in Kuwait? Chanthaburi Oud Oil from Albahar Perfumes offers a luxurious fragrance experience inspired by authentic Thai oud traditions. This natural oil features soft woody notes with warm resinous depth and subtle natural sweetness. Perfect for those seeking oud oil in Kuwait, Thai oud, premium oud, and long-lasting oud oil. It delivers an authentic oriental fragrance experience suitable for daily wear, majlis gatherings, and special occasions. Unlike strong synthetic perfumes, Chanthaburi oud oil develops gradually on the skin.`, price: 28, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, chanthaburi, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-chanthaburi-oud.webp"]', featured: 0 },
  { sku: 'OUD-SAKEER', name_ar: 'زيت عود ساكير في الكويت – عود طبيعي فاخر | البحر للعطور', name_en: 'Sakeer Oud Oil Kuwait - Premium Natural Agarwood | Albahar Perfumes', origin: 'Thailand', description_ar: `ارتقِ بتجربتك العطرية مع زيت عود ساكير في الكويت من البحر للعطور، تركيبة فاخرة صُممت لعشاق العود الشرقي الأصيل. يتميز هذا الزيت المستخلص من أجود أنواع خشب العود الطبيعي برائحة خشبية ناعمة مع عمق راتنجي دافئ ولمسات ترابية خفيفة.

تم تصميم زيت عود ساكير ليناسب سوق العطور الفاخرة في الكويت، وهو مثالي لمن يبحث عن زيت عود في الكويت، شراء عود، عود فاخر، زيت عود طبيعي، وعطر عود يدوم طويلاً.

تجعله تركيبته المتوازنة مناسباً للاستخدام اليومي والمناسبات، حيث يمنح فوحاناً أنيقاً دون أن يكون قوياً بشكل مزعج. ومع مرور الوقت تتطور الرائحة لتمنحك تجربة عود غنية وثابتة تدوم على البشرة والملابس.

🧾 مميزات المنتج

✔ زيت عود طبيعي فاخر✔ رائحة خشبية دافئة مع لمسات راتنجية✔ عطر شرقي يدوم طويلاً✔ مناسب للاستخدام اليومي والمجالس✔ مناسب للرجال والنساء

👉 استمتع بفخامة العود الأصيل في الكويت مع توصيل سريع من البحر للعطور.`, description_en: `Elevate your fragrance journey with Sakeer Oud Oil in Kuwait from Albahar Perfumes — a luxurious blend crafted for lovers of authentic oriental oud. This oil, extracted from the finest natural agarwood, features soft woody notes with warm resinous depth and subtle earthy touches. Sakeer Oud Oil is designed for the luxury perfume market in Kuwait and is perfect for those seeking oud oil, premium oud, natural oud, and long-lasting oud perfume. Its balanced composition makes it suitable for daily wear and special occasions, offering elegant projection without being overwhelming.`, price: 28, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, sakeer, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-sakeer-oud.webp"]', featured: 0 },
  { sku: 'OUD-BORAI', name_ar: 'زيت عود بو راي في الكويت – زيت عود طبيعي فاخر | البحر للعطور', name_en: 'Bo Rai Agarwood Oud Oil Kuwait - Premium Natural Oud Oil | Albahar Perfumes', origin: 'Thailand', description_ar: `استمتع بفخامة زيت عود بو راي في الكويت من Albahar Perfumes، وهو زيت عود طبيعي فاخر مستوحى من منطقة بو راي الشهيرة في تايلاند، المعروفة بإنتاج زيوت عود ناعمة وغنية بالطابع الراتنجي الأنيق. تبدأ الرائحة بنفحات خشبية دافئة ممزوجة بحلاوة الزعفران الناعمة ولمسات راتنجية فاخرة مع طابع دخاني خفيف يتطور بشكل جميل طوال اليوم.

صُمم هذا العود لعشاق العطور الشرقية الفاخرة والباحثين عن زيت عود فاخر في الكويت، زيت عود تايلندي أصلي، دهن عود طبيعي، وعطر يدوم طويلاً. وعلى عكس العطور الصناعية، يتطور زيت عود بو راي تدريجياً على البشرة ليكشف عن عمق خشبي ناعم وأناقة راقية تناسب الاستخدام اليومي والمناسبات الخاصة.

العلامة التجارية: البحر للعطورالنوع: زيت عود طبيعي فاخرالثبات: 6–12 ساعة أو أكثرمناسب لـ: الرجال والنساء

👉 خيار مثالي لمن يبحث عن زيت عود فاخر وأصيل في الكويت.`, description_en: `Experience the luxury of Bo Rai Oud Oil in Kuwait from Albahar Perfumes — a premium natural oud oil inspired by the famous Bo Rai district in Thailand, known for producing soft, resinous elegant agarwood oils. The fragrance opens with warm woody notes blended with subtle saffron sweetness and luxurious resinous touches with a light smoky character that evolves beautifully throughout the day. Designed for lovers of fine oriental fragrances and those seeking premium oud oil in Kuwait, authentic Thai oud, natural agarwood oil, and long-lasting oud perfume. Unlike synthetic fragrances, Bo Rai oud oil develops naturally on the skin.`, price: 25, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, bo rai, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-bo-rai-oud.webp"]', featured: 0 },
  { sku: 'OUD-SOORAT', name_ar: 'زيت عود صورة في الكويت – عود فاخر | البحر للعطور', name_en: 'Soorat Agarwood Oil Kuwait - Premium Oud | Albahar Perfumes', origin: 'Indonesia', description_ar: `ادخل إلى عالم الفخامة الشرقية الأصيلة مع زيت عود صورت في الكويت من Albahar Perfumes. هذا العود التايلندي الفاخر صُمم لعشاق الروائح القوية والعميقة ذات الطابع البخوري الفخم والحضور الذي لا يُنسى.

تبدأ الرائحة بقوة منذ اللحظة الأولى، حيث تمتزج نفحات البخور الدخانية الثقيلة مع الأخشاب الداكنة واللمسات الترابية الدافئة لتمنحك إحساسًا بالرقي والثقة والفخامة الملكية. تركيبته المركزة توفر ثباتًا ممتازًا، مما يجعله مثاليًا للسهرات، المجالس، الأعراس، والمناسبات الخاصة في الكويت.

مستوحى من ثقافة العطور العربية التقليدية، يمنحك هذا العود الفاخر طابعًا شرقيًا قويًا يحيطك بالأناقة والهيبة. مناسب للرجال والنساء الباحثين عن عود تايلندي أصلي وعطر أجاروود فاخر يدوم طويلًا في الكويت.

تفاصيل المنتج

الرائحة: بخور ثقيل، عود دخاني، نفحات خشبية ترابية

بلد المنشأ: تايلند

الحجم: ٣ مل

الجنس: للجنسين

النوع: زيت عود فاخر مركز

مناسب لـ: المناسبات الخاصة، الاستخدام الفاخر اليومي، الهدايا

رائحة تعكس الهيبة والقوة والرقي الخالد… وتترك أثرًا فاخرًا أينما ذهبت.`, description_en: `Enter the world of authentic oriental luxury with Soorat Agarwood Oil in Kuwait from Albahar Perfumes. This premium Thai oud is crafted for lovers of powerful, deep fragrances with a grand incense character and unforgettable presence. The scent opens with intensity from the first moment, blending heavy smoky incense notes with dark woods and warm earthy undertones, delivering a sense of sophistication, confidence, and royal luxury. Its concentrated formula provides excellent longevity, making it ideal for evening events, majlis, weddings, and special occasions in Kuwait.`, price: 35, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, soorat, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-soorat-oud.webp"]', featured: 0 },
  { sku: 'OUD-CHIANGMAI', name_ar: 'زيت العود من شيانغ ماي في الكويت | زيت عود نقي طويل الأمد – البحر للعطور', name_en: 'Chiang Mai Agarwood Oil Kuwait | Pure Long Lasting Oud Oil - Albahar Perfumes', origin: 'Thailand', description_ar: `استمتع بفخامة زيت عود شيانغ ماي في الكويت من Albahar Perfumes، وهو زيت عود تايلندي فاخر صُمم لعشاق العود الذين يبحثون عن الفخامة والثبات الطويل. مستوحى من الثقافة التقليدية للعود في تايلند، يقدم هذا الزيت العطري المركز رائحة شرقية قوية تجمع بين البخور الدخاني، الزعفران الفاخر، والنفحات الترابية الدافئة.

تم تصميم هذا العود الطبيعي الفاخر للرجال والنساء الذين يرغبون في رائحة مميزة وفاخرة للمناسبات الخاصة والاستخدام اليومي الراقي. تركيبته المركزة تدوم لساعات طويلة، مما يجعله خيارًا مثاليًا للباحثين عن زيت عود ثابت في الكويت وزيت عود تايلندي فاخر ودهن عود فاخر.

تبدأ الرائحة بنفحات بخور دخانية راقية، يليها الزعفران الناعم والتوابل الخفيفة مع لمسات خشبية ترابية عميقة تمنحك حضورًا ملكيًا وأنيقًا. مثالي للملابس التقليدية، المجالس، الأعياد، الأعراس، والهدايا الفاخرة.

تفاصيل المنتج

مكونات العطر: بخور، زعفران، نفحات خشبية ترابية

بلد المنشأ: تايلند

الحجم: ٣ مل

الجنس: للجنسين

النوع: زيت عود مركز فاخر

مناسب لـ: الاستخدام اليومي، المناسبات الخاصة، الهدايا الفاخرة

رائحة تعكس روح العود التايلندي الأصيل وتمنحك إحساسًا بالفخامة والثقة والرقي العربي الأصيل.`, description_en: `Experience the luxury of Chiang Mai Oud Oil in Kuwait from Albahar Perfumes — a premium Thai oud oil designed for connoisseurs who seek elegance and long-lasting performance. Inspired by the traditional oud culture of Thailand, this concentrated oil delivers a powerful oriental fragrance combining incense smokiness, luxurious saffron, and warm earthy notes. This premium natural oud is crafted for men and women who desire a distinctive, luxurious scent for special occasions and refined daily wear. Its concentrated formula lasts for hours, making it an ideal choice for those seeking Thai oud in Kuwait.`, price: 30, compare_at_price: null, category_slug: 'oud-oils', tags: 'thai oud, chiang mai, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-chiang-mai-oud.webp"]', featured: 0 },
  { sku: 'OUD-SRILANKAN', name_ar: 'زيت عود سريلانكي في الكويت – عود فاخر | البحر للعطور', name_en: 'Sri Lankan Agarwood Oil Kuwait - Premium Oud | Albahar Perfumes', origin: 'Sri Lanka', description_ar: `اشتري دهن العود السريلانكي في الكويت من البحر للعطور للحصول على زيت عود طبيعي ونقي مخصص للاستخدام اليومي الفاخر. يتم استخراجه من خشب العود السريلانكي الأصلي ليمنح رائحة خشبية طبيعية مع لمسات دخانية خفيفة ودفء ترابي بسيط.

العطر يتميز ببداية قوية من العود الداكن، ثم يتحول إلى رائحة ناعمة وثابتة تدوم لساعات طويلة على البشرة والملابس دون فقدان جودته.

المميزات:

زيت عود سريلانكي نقي

رائحة خشبية ودخانية طبيعية

ثبات طويل وأداء قوي

مناسب للاستخدام اليومي

مثالي لمن يبحث عن دهن عود في الكويت، زيت عود فاخر، زيت عود يدوم طويلاً، وعطر عود طبيعي.

👉 زيت عود بسيط، نقي، وقوي الأداء للاستخدام اليومي في الكويت.`, description_en: `Discover the distinctive character of Sri Lankan Oud Oil in Kuwait from Albahar Perfumes — a premium natural agarwood oil with a unique profile. Known for its lighter, more floral character compared to other regional ouds, Sri Lankan agarwood offers honey-like sweetness with subtle smoky undertones. This oil is ideal for those who prefer a refined, elegant oud experience that is not overwhelming but still offers excellent longevity. Perfect for daily wear, this oil appeals to both oud connoisseurs and those new to natural agarwood fragrances.`, price: 45, compare_at_price: null, category_slug: 'oud-oils', tags: 'sri lankan oud, agarwood', concentration: null, volume: '3ml', stock: 50, images: '["product-sri-lankan-oud.webp"]', featured: 0 },
  { sku: 'OUD-PHILIPPINES', name_ar: 'زيت عود الفلبين من البحر للعطور – أفضل زيت عود عسل وزهور فاخر رقم ١ في الكويت للرجال والنساء', name_en: 'Philippines Oud Oil Kuwait | Exotic Luxury Oud - Albahar Perfumes', origin: 'Philippines', description_ar: `هل تبحث عن شراء زيت عود في الكويت؟يقدم زيت عود الفلبين من البحر للعطور زيت عود فاخر مستخرج من أخشاب العود النادرة في الفلبين، مصمم لعشاق الروائح العميقة والثابتة.

يتميز هذا الزيت برائحة خشبية ناعمة ممزوجة بدفء ترابي وحلاوة خفيفة، مما يجعله مثالياً لمن يبحث عن زيت عود في الكويت، شراء عود في الكويت، عود فاخر، وزيت عود طبيعي فلبيني.

على عكس العطور الصناعية، يقدم هذا الزيت تجربة نقية تدوم طويلاً وتبقى قريبة من البشرة مع تطور تدريجي للرائحة خلال اليوم، مما يجعله مناسباً للاستخدام اليومي والمناسبات والمجالس في الكويت.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطورالنوع: زيت عود طبيعيالمنشأ: الفلبينالرائحة: خشبية، ترابية، حلاوة خفيفةالثبات: يدوم طويلاً (6–12 ساعة)الفوحان: متوسط وأنيقللجنسين: نعم

👉 اطلب الآن زيت العود الفاخر في الكويت مع توصيل سريع.`, description_en: `Experience the rare and exquisite Philippines Oud Oil in Kuwait from Albahar Perfumes — a premium natural agarwood oil with distinctive honey-floral notes. Philippine oud is known for its unique sweet character, combining honeyed sweetness with delicate floral undertones and a smooth woody base. Unlike the heavier, smokier ouds from other regions, this oil offers a lighter, more refined profile that appeals to those who appreciate elegant, sophisticated fragrances. Perfect for those seeking a unique addition to their oud collection.`, price: 40, compare_at_price: null, category_slug: 'oud-oils', tags: 'philippine oud, agarwood', concentration: null, volume: '3ml', stock: 0, images: '["product-philippines-oud.webp"]', featured: 0 },
  { sku: 'MUSK-SAFFRON', name_ar: 'زيت مسك الزعفران في الكويت | عطر عربي ثابت طويل الأمد – البحر للعطور', name_en: 'Saffron Musk Oil Kuwait | Long-Lasting Arabic Perfume - Albahar Perfumes', description_ar: `استمتع برائحة دافئة وأنيقة مع زيت مسك الزعفران في الكويت من البحر للعطور، عطر مصمم لعشاق الروائح العربية الغنية والناعمة في نفس الوقت. تبدأ الرائحة بلمسة خفيفة من الزعفران المتوازن، ثم تمتزج مع المسك الأبيض لتمنحك عطراً راقياً يدوم طويلاً دون أن يكون قوياً بشكل مزعج.

تم تصميم هذا الزيت العطري في الكويت ليتناسب مع الأجواء الحارة، حيث يوفر ثباتاً جيداً مع إحساس ناعم وقريب من البشرة. تركيبته الخالية من الكحول تجعله مناسباً للاستخدام اليومي والمناسبات.

مثالي لمن يبحث عن مسك الزعفران في الكويت، شراء زيت مسك، عطر عربي يدوم طويلاً، وزيت عطري للجنسين في الكويت، حيث يمنحك حضوراً مميزاً وأنيقاً.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: الزعفران، المسك الأبيضالنوع: زيت عطري مركز (خالٍ من الكحول)

متوفر مع توصيل سريع داخل الكويت لتجربة عطرية فاخرة ومتوازنة.`, description_en: `Experience a warm and elegant fragrance with Saffron Musk in Kuwait from Albahar Perfumes, a perfume designed for lovers of rich yet soft Arabic scents. The fragrance opens with a light touch of balanced saffron, then blends with white musk to deliver a refined, long-lasting perfume that is not overwhelmingly strong. Designed for Kuwait's warm climate, it provides excellent longevity with a soft presence close to the skin. Its alcohol-free formula makes it suitable for daily wear and special occasions.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'saffron musk, premium musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-saffron-musk.webp","product-saffron-musk-hover.webp","product-saffron-musk-oil.webp","product-saffron-musk-best.webp"]', featured: 1 },
  { sku: 'MUSK-LAVENDER', name_ar: 'زيت لافندر مسك في الكويت | أفضل زيت مسك فاخر يدوم طويلاً – عطور البحر', name_en: 'Lavender Musk Oil in Kuwait | Best Luxury Long-Lasting Musk Oil - Albahar Perfumes', description_ar: `اشتري عطر لافندر مسك في الكويت الفاخر، أحد أفضل خيارات عطور في الكويت لعشاق الروائح الراقية والثابتة. يتميز هذا عطر يدوم طويلاً في الكويت بمزيج أنيق من نفحات اللافندر المنعشة والمسك الأبيض الغني، ليمنحك رائحة نظيفة، دافئة، وجذابة تدوم طوال اليوم.

إذا كنت تبحث عن أفضل عطر في الكويت، أو شراء عطر أونلاين في الكويت، أو عطر مسك يدوم طويلاً في الكويت، أو عطر فاخر في الكويت، فإن هذا العطر هو الخيار المثالي لك. تم تصميمه كـ عطر للجنسين في الكويت ليناسب الرجال والنساء، ويتميز بثبات قوي وفوحان ممتاز يناسب أجواء الكويت.

تمنحك مقدمة اللافندر إحساساً بالانتعاش والنقاء، بينما تضيف قاعدة المسك عمقاً ودفئاً يجعله من أفضل خيارات عطر لافندر في الكويت المتوفرة عبر الإنترنت. مثالي للاستخدام اليومي، العمل، والمناسبات الخاصة.

✔ عطر يدوم طويلاً في الكويت✔ أفضل عطر مسك في الكويت✔ عطر فاخر في الكويت✔ عطر رجالي ونسائي في الكويت✔ شراء عطر لافندر مسك أونلاين في الكويت

استمتع بتجربة فريدة مع عطر لافندر مسك الكويت المصمم لمن يبحث عن الجودة، الفخامة، والثبات العالي في عالم العطور الأصلية في الكويت.`, description_en: `Buy luxury Lavender Musk perfume in Kuwait, one of the best perfumes in Kuwait for lovers of refined and long-lasting fragrances. This long-lasting perfume features an elegant blend of fresh lavender notes and rich white musk, delivering a clean, warm, and attractive scent that lasts all day. Whether you are looking for the best perfume in Kuwait, to buy perfume online in Kuwait, long-lasting musk perfume in Kuwait, or luxury perfume in Kuwait, this is the perfect choice. Designed as a unisex perfume in Kuwait suitable for men and women.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'lavender musk, floral musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-lavender-musk.webp","product-lavender-musk-hover.webp","product-lavender-musk-2.webp"]', featured: 1 },
  { sku: 'MUSK-LEMON', name_ar: 'زيت مسك الليمون في الكويت – عطر يدوم طويلاً | البحر للعطور', name_en: 'Lemon Musk Oil in Kuwait | Albahar Perfumes | Long-Lasting', description_ar: `اشتري عطر ليمون مسك في الكويت، أحد أفضل العطور في الكويت لعشاق الروائح المنعشة والمميزة. يتميز هذا عطر يدوم طويلاً في الكويت بمزيج من الليمون المنعش والمسك الأبيض الناعم ليمنحك رائحة نظيفة، فاخرة، وثابتة طوال اليوم.

إذا كنت تبحث عن شراء عطر أونلاين في الكويت، أو أفضل عطر ليمون في الكويت، أو عطر مسك في الكويت، أو عطر فاخر في الكويت، أو عطور أصلية في الكويت، فإن هذا العطر هو الخيار المثالي.

تم تصميم هذا عطر ليمون مسك أو دو بارفيوم في الكويت ليتناسب مع أجواء الكويت، حيث يتميز بثبات قوي وفوحان مميز. تمنحك نفحات الليمون إحساساً بالانتعاش، بينما يضيف المسك لمسة دافئة وأنيقة، ليصبح من أفضل عطور المسك في الكويت للرجال والنساء.

سواء كنت تبحث عن عطر رجالي في الكويت، أو عطر نسائي في الكويت، أو عطر للجنسين في الكويت، فإن هذا العطر ينافس ضمن العطور الفاخرة في الكويت وأفضل العطور في سوق الكويت.

✔ أفضل عطر في الكويت✔ عطر يدوم طويلاً في الكويت✔ عطر مسك فاخر في الكويت✔ عطر ليمون أصلي في الكويت✔ شراء عطر أونلاين في الكويت

استمتع بالانتعاش والفخامة مع عطر ليمون مسك الكويت – متوفر حصرياً لدى البحر للعطور.`, description_en: `Buy Lemon Musk perfume in Kuwait, one of the best perfumes in Kuwait for lovers of fresh and distinctive scents. This long-lasting perfume blends refreshing lemon with soft white musk to deliver a clean, luxurious, and long-lasting fragrance all day. Whether you are looking to buy perfume online in Kuwait, the best lemon perfume in Kuwait, musk perfume in Kuwait, luxury perfume in Kuwait, or authentic perfumes in Kuwait, this is the perfect choice. Designed to suit Kuwait's climate with strong longevity and excellent projection.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'lemon musk, citrus musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-lemon-musk.webp","product-lemon-musk-hover.webp","product-lemon-musk-best.webp"]', featured: 1 },
  { sku: 'MUSK-POWDER', name_ar: 'زيت مسك باودر الكويت | عطور البحر', name_en: 'Powder Musk Oil Kuwait | Albahar Perfumes', description_ar: `اطلب زيت مسك بودر من عطور البحر — زيت عطري ناعم، نظيف، ويدوم طويلاً، محبوب في جميع أنحاء الكويت للجنسين. يمنحك هذا الزيت العطري مسك أبيض الخالي من الكحول رائحة بودرية ناعمة ودافئة تبقى على البشرة من 8 إلى 12 ساعة دون ثقل أو إزعاج.

مثالي لمناخ الكويت الدافئ، وصديق للبشرة، يناسب الاستخدام اليومي، العمل، السفر، والهدايا. نهايته البودرية الخفيفة تمنحك إحساساً بالنضارة والثقة طوال اليوم — رائحة عطر مسك عربي طويل الأمد في الكويت يحبها الرجال والنساء.

العلامة التجارية: عطور البحر المنشأ: الكويت النوتات: مسك بودر، مسك أبيض الجنس: للجنسين – رجال ونساء النوع: زيت عطري مركّز – خالٍ من الكحول الحجم: 12 مل مدة البقاء: 8–12 ساعة المناسبة: الاستخدام اليومي | العمل | السفر | الهدايا

🚚 توصيل سريع في الكويت – السالمية | حولي | الفروانية | الأحمدي | الجهراء 📦 الدفع عند الاستلام متاح | اطلب الآن`, description_en: `Order Powder Musk Oil from Albahar Perfumes — a soft, clean, long-lasting perfume oil loved across Kuwait for men and women. This alcohol-free white musk oil delivers a soft, warm, powdery scent that stays on the skin for 8 to 12 hours without heaviness. Perfect for Kuwait's warm climate, skin-friendly, suitable for daily wear, work, travel, and gifting. Its light powdery finish gives you a feeling of freshness and confidence all day — a long-lasting Arabic musk perfume in Kuwait loved by both men and women.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'powder musk, white musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-powder-musk.webp","product-powder-musk-hover.webp","product-powder-musk-3.webp"]', featured: 1 },
  { sku: 'MUSK-GREEN-APPLE', name_ar: 'زيت عطر التفاح الأخضر – عطور البحر الكويت', name_en: 'Green Apple Musk Oil - Albahar Perfumes Kuwait', description_ar: `زيت عطر التفاح الأخضر – عطور البحر الكويت

اطلب زيت عطر التفاح الأخضر والمسك من عطور البحر — عطر خفيف، منعش، يدوم طويلاً، محبوب في الكويت للجنسين. يفتح هذا الزيت العطري الخالي من الكحول بنوتات تفاح أخضر منعشة تستقر على قاعدة مسك أبيض ناعمة، لتمنحك رائحة فاكهية نظيفة تبقى على البشرة ساعات طويلة دون ثقل.

مثالي لمناخ الكويت الدافئ، وصديق للبشرة، يناسب الاستخدام اليومي، العمل، السفر، والهدايا. تصميمه المدمج يجعله سهل الحمل في أي وقت وأي مكان.

العلامة التجارية: عطور البحر

المنشأ: الكويت

النوتات: تفاح أخضر، مسك أبيض

 الجنس: للجنسين – رجال ونساء

النوع: زيت عطري مركّز – خالٍ من الكحول

مدة البقاء: 8–12 ساعة

المناسبة: الاستخدام اليومي | العمل | السفر | الهدايا

🚚 توصيل سريع في الكويت | 📦 الدفع عند الاستلام متاح`, description_en: `Green Apple Musk Perfume Oil from Albahar Perfumes — a light, fresh, long-lasting fragrance beloved in Kuwait for men and women. This alcohol-free perfume oil opens with crisp green apple notes settling on a soft white musk base, delivering a clean, fruity scent that lasts hours on the skin without being heavy. Perfect for Kuwait's warm climate, skin-friendly, suitable for daily wear, work, travel, and gifting. Its compact design makes it easy to carry anywhere.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'green apple musk, fruity musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-green-apple-musk.webp","product-green-apple-hover-1.webp","product-green-apple-hover-2.webp"]', featured: 0 },
  { sku: 'MUSK-FRUITY', name_ar: 'عطر المسك الفاكهي في الكويت – عطر فاكهي فاخر يدوم طويلاً للرجال والنساء | عطور البحر', name_en: 'Fruity Musk Oil Kuwait - Long Lasting Unisex | Albahar Perfumes', description_ar: `استمتع بالانتعاش والأناقة مع زيت المسك الفاكهي في الكويت – يدوم طويلاً للجنسين من البحر للعطور، وهو زيت عطري فاخر من البحر للعطور الكويت، المعروف بتقديم عطور أصلية تدوم طويلاً. يجمع هذا الزيت بين النفحات الفاكهية الغنية والمسك الأبيض الناعم ليمنحك رائحة ناعمة ومنعشة وأنيقة، مثالية للاستخدام اليومي.

تبدأ الرائحة بنفحات فاكهية منعشة تمنح إحساسًا فوريًا بالحيوية والانتعاش. وفي القلب تمتزج النوتات الزهرية مع المسك الأبيض النظيف لتعطي رائحة متوازنة وأنيقة. أما القاعدة فتستقر على نوتات خشبية دافئة مع لمسة مسك بودري ناعم، مما يمنح العطر ثباتًا يدوم طويلاً حتى في أجواء الكويت.

مثالي لمن يبحث عن زيت مسك في الكويت أو شراء زيت مسك أونلاين في الكويت أو أفضل زيت مسك فاكهي في الكويت أو زيت عطر عربي في الكويت، حيث يتميز بتركيبة مركزة وخالية من الكحول، مناسبة للرجال والنساء.

العلامة التجارية: البحر للعطوربلد المنشأ: الكويتالنوع: زيت عطريالجنس: للجنسين

تسوق الآن زيت المسك الأصلي في الكويت بأفضل الأسعار من البحر للعطور الكويت، واستمتع بتوصيل سريع وموثوق إلى جميع أنحاء الكويت.`, description_en: `Enjoy freshness and elegance with Fruity Musk Oil in Kuwait — long-lasting for men and women from Albahar Perfumes. This luxurious oil combines rich fruity notes with soft white musk to deliver a soft, fresh, and elegant scent perfect for daily use. The fragrance opens with refreshing fruity notes giving an instant feeling of vitality. The heart blends floral notes with clean white musk for a balanced, elegant scent. The base settles on warm woody notes for long-lasting performance.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'fruity musk, fruit musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-fruity-musk.webp","product-fruity-musk-hover-1.webp","product-fruity-musk-hover-2.webp"]', featured: 0 },
  { sku: 'MUSK-OUD', name_ar: 'زيت عود مسك في الكويت – عطر للجنسين يدوم طويلاً', name_en: 'Oud Musk Oil Kuwait - Long-Lasting Unisex Fragrance', description_ar: `اشتري عطر عود مسك في الكويت، أحد أفضل العطور في الكويت لعشاق الروائح الشرقية الفاخرة

يمتاز هذا زيت عطر العود مع المسك في الكويت بمزيج دافئ يجمع بين عمق العود الفاخر ونعومة المسك الأبيض، ليمنحك رائحة متوازنة وأنيقة تدوم طويلاً. تبدأ الرائحة بنفحات خشبية قوية من العود، ثم تهدأ تدريجياً لتظهر لمسة المسك النظيف الذي يضيف إحساساً بالهدوء والنعومة.

تم تصميم هذا الزيت العطري في الكويت ليكون مناسباً للاستخدام اليومي في الأجواء الحارة، بتركيبة خالٍ من الكحول تمنح ثباتاً جيداً دون أن تكون ثقيلة أو مزعجة. مناسب للرجال والنساء الذين يبحثون عن عطر يجمع بين الطابع العربي التقليدي واللمسة العصرية.

يناسب هذا العطر الباحثين عن عطر مسك عربي في الكويت، عطر عود يدوم طويلاً، زيت عطري للجنسين في الكويت، وعطر عربي أصلي.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: العود، المسك الأبيضالنوع: زيت عطري مركز

متوفر مع توصيل سريع داخل الكويت لتجربة عطرية ناعمة وأنيقة تدوم طوال اليوم.`, description_en: `Buy Oud Musk perfume in Kuwait, one of the best perfumes in Kuwait for lovers of luxurious oriental scents. This oud and musk oil features a warm blend combining the depth of luxury oud with the softness of white musk, delivering a balanced, elegant, long-lasting fragrance. The scent opens with strong woody oud notes, then gradually settles to reveal clean musk that adds a sense of calm and softness. Designed for Kuwait's warm climate with an alcohol-free formula that provides excellent longevity without being heavy.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'oud musk, woody musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-oud-musk.webp","product-oud-musk-hover.webp","product-oud-musk-3.webp"]', featured: 1 },
  { sku: 'MUSK-POMEGRANATE', name_ar: 'زيت مسك الرمان في الكويت – عطر نقي من البحر للعطور', name_en: 'Pomegranate Musk Oil Kuwait - Clean Fragrance by Albahar Perfumes', description_ar: `على عكس العطور الفاكهية الحلوة بشكل مبالغ فيه، يقدم زيت مسك الرمان في الكويت من البحر للعطور توازناً مثالياً. تضيف نوتة الرمان لمسة فاكهية خفيفة ومنعشة دون حدة، بينما يمنح المسك الأبيض نعومة ونقاء يجعل العطر مريحاً على البشرة.

في حين أن بعض العطور الفاكهية قد تكون ثقيلة أو تختفي بسرعة، يتميز هذا الزيت العطري بثبات أفضل مع رائحة ناعمة تبقى واضحة دون أن تكون قوية، مما يجعله مناسباً للاستخدام اليومي في أجواء الكويت.

خيار مناسب لمن يبحث عن عطر مسك فاكهي في الكويت بدون حلاوة زائدة أو قوة مزعجة، بل برائحة متوازنة وسهلة الاستخدام.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: الرمان، المسك الأبيضالنوع: زيت عطري خالٍ من الكحول

متوفر مع توصيل سريع داخل الكويت لمن يفضل رائحة فاكهية ناعمة ومريحة.`, description_en: `Unlike overly sweet fruity perfumes, Pomegranate Musk Oil in Kuwait from Albahar Perfumes offers a perfect balance. The pomegranate note adds a light, refreshing fruity touch without sharpness, while white musk provides softness and purity that makes the fragrance comfortable on the skin. While some fruity perfumes may be heavy or fade quickly, this oil offers better longevity with a soft, clear scent — making it suitable for daily use in Kuwait's climate.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'pomegranate musk, fruity musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-pomegranate-musk.webp","product-pomegranate-musk-hover-1.webp","product-pomegranate-musk-hover-2.webp"]', featured: 0 },
  { sku: 'MUSK-STRAWBERRY', name_ar: 'زيت مسك الفراولة في الكويت – عطر للجنسين يدوم طويلاً من البحر للعطور', name_en: 'Strawberry Musk Oil Kuwait - Long-Lasting Unisex Fragrance by Albahar Perfumes', description_ar: `اكتشف أفضل زيت مسك الفراولة في الكويت من البحر للعطور، عطر فاخر للجنسين محبوب في الكويت، مصمم لعشاق الروائح الحلوة والفواكه. يجمع هذا الزيت العطري في الكويت بين نوتات الفراولة الغنية والمسك الأبيض الناعم ليمنحك رائحة فاخرة، ناعمة وطويلة الثبات، مثالية للاستخدام اليومي والمناسبات.

يُعد هذا المسك الأصلي في الكويت خياراً مثالياً لمن يبحث عن شراء زيت عطري في الكويت، عطر زيتي فاكهي، وأفضل عطر عربي في الكويت. تم تصميمه ليتناسب مع الأجواء الحارة، مما يمنحك ثباتاً يدوم طوال اليوم. كما أن تركيبته الخالية من الكحول لطيفة على البشرة وتوفر تجربة عطرية راقية.

العلامة التجارية: البحر للعطورالنوتات العطرية: الفراولة، المسك الأبيضالجنس: للجنسين (رجال ونساء)المنشأ: الكويتالنوع: زيت عطري مركز (خالٍ من الكحول)

اطلب الآن واستمتع بـ توصيل سريع داخل الكويت، موثوق من عشاق العطور. يُعد من أكثر عطور المسك الفاكهية شهرة في الكويت، مثالي لمن يبحث عن رائحة حلوة، أنيقة وفاخرة تدوم طويلاً.`, description_en: `Discover the best Strawberry Musk Oil in Kuwait from Albahar Perfumes, a luxurious unisex fragrance beloved in Kuwait, designed for lovers of sweet and fruity scents. This perfume oil combines rich strawberry notes with soft white musk to deliver a luxurious, soft, long-lasting fragrance, perfect for daily wear and special occasions. This original musk in Kuwait is an ideal choice for those seeking perfume oil in Kuwait, fruity oil perfume, and the best Arabic perfume in Kuwait.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'strawberry musk, sweet musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-strawberry-musk.webp","product-strawberry-musk-hover-1.webp","product-strawberry-musk-hover-2.webp"]', featured: 0 },
  { sku: 'MUSK-VANILLA', name_ar: 'زيت عطر فانيلا مسك في الكويت – عطر فانيلا مسك حلو وفاخر من البحر للعطور', name_en: 'Vanilla Musk Oil Kuwait - Sweet Luxury Fragrance by Albahar Perfumes', description_ar: `استمتع بتوازن راقٍ بين الحلاوة والدفء مع زيت مسك الفانيليا في الكويت من البحر للعطور. يجمع هذا العطر بين نعومة الفانيليا والمسك الأبيض ليمنحك رائحة نظيفة ومريحة تدوم طوال اليوم دون أن تكون ثقيلة.

تم تصميم هذا الزيت العطري في الكويت ليتناسب مع الأجواء الحارة، حيث يوفر ثباتاً جيداً بتركيبة خفيفة خالٍ من الكحول تبقى قريبة من البشرة مع أثر عطري ناعم. مثالي لمن يبحث عن عطر فانيليا مسك في الكويت، عطر يومي للجنسين، أو رائحة عربية خفيفة ومتوازنة.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: الفانيليا، المسك الأبيضالنوع: زيت عطري مركز

متوفر مع توصيل سريع داخل الكويت ليكون خياراً عملياً لعطر يومي ناعم وحلو.`, description_en: `Enjoy a refined balance between sweetness and warmth with Vanilla Musk Oil in Kuwait from Albahar Perfumes. This fragrance combines the softness of vanilla with white musk to deliver a clean, comforting scent that lasts all day without being heavy. Designed for Kuwait's warm climate, it provides good longevity with a light, alcohol-free formula that stays close to the skin with a soft scent trail. Perfect for those seeking vanilla musk perfume in Kuwait, daily unisex fragrance, or a light balanced Arabic perfume.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'vanilla musk, sweet musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-vanilla-musk.webp","product-vanilla-musk-hover-1.webp","product-vanilla-musk-hover-2.webp","product-vanilla-musk-hover-3.webp"]', featured: 0 },
  { sku: 'MUSK-VANILLA-SPECIAL', name_ar: 'زيت مسك فانيلا الخاص – عطر للجنسين يدوم طويلاً من البحر للعطور', name_en: 'Musk Vanilla Special Oil - Long-Lasting Unisex Fragrance by Albahar Perfumes', description_ar: `اكتشف زيت مسك فانيلا الخاص – عطر للجنسين يدوم طويلاً من البحر للعطور، أحد أفضل زيوت العطور مبيعاً في الكويت. يجمع هذا العطر العربي الفاخر بين الفانيلا الحلوة والمسك الأبيض الناعم ليمنحك رائحة غنية وثابتة تناسب الرجال والنساء.

مثالي لمن يبحث عن عطر مسك في الكويت أو زيت مسك فانيلا الكويت أو عطر عربي يدوم طويلاً، حيث يتميز هذا الزيت بتركيبة مركزة وخالية من الكحول، مناسبة للاستخدام اليومي والمناسبات الخاصة. يوفر ثباتاً وفوحاناً قوياً يناسب أجواء الكويت.

العلامة التجارية: البحر للعطوربلد المنشأ: الكويتمكونات العطر: فانيلا، مسك أبيضالنوع: زيت عطريالجنس: للجنسين

اطلب الآن واستمتع بتوصيل سريع داخل الكويت. تسوق العطور العربية الأصلية أونلاين بأفضل الأسعار في الكويت.`, description_en: `Experience the enhanced richness of Musk Vanilla Special Oil in Kuwait from Albahar Perfumes. This premium blend takes the beloved vanilla musk combination to the next level with a more concentrated formula and deeper, warmer notes. The fragrance opens with rich vanilla sweetness balanced by clean white musk, creating a sophisticated scent that lingers beautifully on the skin. Perfect for those who appreciate a more luxurious interpretation of the classic vanilla musk profile.`, price: 15, compare_at_price: null, category_slug: 'perfume-oils', tags: 'vanilla musk special, premium', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-musk-vanilla-special.webp"]', featured: 0 },
  { sku: 'MUSK-PEACH', name_ar: 'زيت مسك الخوخ في الكويت – عطر للجنسين يدوم طويلاً من البحر للعطور', name_en: 'Peach Musk oil Kuwait - Long-Lasting Unisex Fragrance by Albahar Perfumes', description_ar: `استمتع بلمسة فاكهية منعشة مع مسك الخوخ في الكويت من البحر للعطور، عطر خفيف وأنيق مناسب للاستخدام اليومي. تبدأ الرائحة بنفحات الخوخ الناعمة والعصيرية، وتمتزج بانسيابية مع المسك الأبيض لتمنحك عطراً متوازناً، خفيفاً ويدوم طويلاً.

تم تصميم هذا الزيت العطري في الكويت ليتناسب مع الأجواء الدافئة، حيث يبقى واضحاً دون أن يكون قوياً أو مزعجاً. تركيبته الخالية من الكحول لطيفة على البشرة وتساعد على ثبات الرائحة بشكل طبيعي. خيار مثالي لمن يبحث عن عطر مسك فاكهي في الكويت، عطر يومي للجنسين، أو رائحة عربية ناعمة بلمسة عصرية.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: الخوخ، المسك الأبيضالنوع: زيت عطري مركز

متوفر مع توصيل سريع داخل الكويت ليمنحك رائحة فاكهية نظيفة ومميزة كل يوم.`, description_en: `Enjoy a refreshing fruity touch with Peach Musk Oil in Kuwait from Albahar Perfumes — a light, elegant fragrance perfect for daily wear. The scent opens with soft, juicy peach notes, blending seamlessly with white musk to deliver a balanced, light, long-lasting perfume. Designed for Kuwait's warm climate, it remains clear without being overpowering. Its alcohol-free formula is gentle on the skin and helps the fragrance last naturally.`, price: 10, compare_at_price: null, category_slug: 'perfume-oils', tags: 'peach musk, fruity musk', concentration: 'oil', volume: OIL_BASE_VOLUME_LABEL, stock: 100, images: '["product-peach-musk.webp","product-peach-musk-hover.webp","product-peach-musk-hover-2.webp"]', featured: 0 },
  { sku: 'PERF-MYSTERY', name_ar: 'عطر مايستري في الكويت – عطر فاخر للرجال والنساء | البحر للعطور', name_en: 'Buy Mystery Perfume Kuwait - Albahar Perfumes', description_ar: `Discover Mystery by Albahar Perfumes, a refined expression of elegance and depth, crafted for those who appreciate luxury perfumes in Kuwait. This unisex fragrance opens with fresh apple, padma, and citronellal, creating a luminous first impression.

At its heart, jasmine, anise aldehyde, and rosewood unfold with soft sophistication, while the base reveals a warm blend of amber, oud, and iso e super for a long-lasting, sensual trail.

Perfect for personal wear and special occasions, Mystery defines modern luxury with timeless character.

🛒 Available Online & In Store Across Kuwait

🚚 Delivery within 24 hours to All Kuwait

Brand: ALBAHAR PERFUMES COMPANY

Type: Extrait De Perfume

Size: 50ml

Gender: Unisex

Origin: Kuwait

✨ A signature of mystery, elegance, and lasting impression.`, description_en: `A luxury surprise fragrance — Mystery Perfume in Kuwait from Albahar Perfumes. This premium EDP offers an element of discovery with a carefully crafted blend that could be any of our signature fragrances. Perfect for those who enjoy spontaneity and surprise. Each bottle contains a premium long-lasting perfume, making it an exciting gift option or a personal treat. The element of mystery adds to the experience of discovering your new signature scent.`, price: 78, compare_at_price: null, category_slug: 'perfumes', tags: 'mystery perfume, luxury', concentration: 'EDP', volume: '50ml', stock: 50, images: '["product-mystery-perfume-1.jpg","product-mystery-perfume-2.jpg"]', featured: 0 },
  { sku: 'PERF-DISCOVERY', name_ar: 'مجموعة ديسكفري من البحر للعطور – مجموعة عطور فاخرة مصغرة | الكويت', name_en: 'Buy Albahar Perfumes Discovery Set Kuwait - Luxury Mini Perfume Set', description_ar: `Buy Albahar Perfumes Discovery Set in Kuwait, a luxury mini perfume collection crafted for those who want to explore premium fragrances. This perfume set includes five signature scents – Signature, Mystery, Joy, Heritage, and Culture, offering a complete fragrance experience in one elegant box.

Designed for both men and women, this unisex perfume set in Kuwait features long-lasting and high-quality fragrances, making it perfect for daily wear, travel, or gifting. Each scent is carefully crafted to deliver a unique blend of freshness, elegance, and depth, ideal for those searching for the best perfume set in Kuwait.

If you’re looking to buy perfume set online in Kuwait, this discovery set is perfect for customers searching for mini perfume set in Kuwait, luxury perfume gift set in Kuwait, original perfumes in Kuwait, and perfume delivery in Kuwait.

✔ 5 Premium Fragrances (5x5ml)

✔ Long-lasting luxury scents

✔ Perfect for travel & gifting

🛒 Available Online & In Store Across Kuwait – Easy and secure shopping

🚚 Delivery within 24 hours All Kuwait – Fast doorstep delivery

Brand: ALBAHAR PERFUMES COMPANY

Size: 5x5ml

Gender: Unisex (Men & Women)

Origin: Kuwait

Availability: Online & In Store — All Kuwait

✨ Choose Albahar Discovery Set – one of the best luxury mini perfume sets in Kuwait for a complete fragrance experience.`, description_en: `Buy Albahar Perfumes Discovery Set in Kuwait, a luxury mini perfume collection crafted for those who want to explore premium fragrances before committing to a full bottle. This set features concentrated perfume oils that showcase the diversity of Albahar's fragrance range — from warm oriental ouds to fresh floral musks. Perfect for perfume enthusiasts, as a gift, or for travel. Each mini allows you to experience the quality and longevity of Albahar Perfumes.`, price: 25, compare_at_price: null, category_slug: 'perfumes', tags: 'discovery set, gift set', concentration: 'EDP', volume: 'set', stock: 30, images: '["product-discovery-set-1.jpg","product-discovery-set-2.jpg","product-discovery-set-3.jpg"]', featured: 0 },
  { sku: 'PERF-HERITAGE', name_ar: 'عطر هيريتج من البحر للعطور – أفضل عطر عود فاخر يدوم طويلاً | الكويت', name_en: 'Buy Heritage Perfume Kuwait by Albahar Perfumes - Best Luxury Long Lasting Oud Fragrance', description_ar: `Heritage Perfumes in Kuwait by Albahar Perfumes is a luxury perfume in Kuwait designed for those who appreciate bold, elegant, and long-lasting scents. This unisex perfume Kuwait is ideal for both men and women, perfect for personal use and special occasions.

The fragrance opens with fresh notes of orange, dew fruit, and rosewood, creating a vibrant start. The heart reveals carnation, tulip, and linalyl acetate, adding a smooth floral touch. The base features leather, nagarmotha, and benzoin, making it a long lasting perfume in Kuwait with a rich and powerful finish.

If you’re looking to buy perfume online Kuwait, Heritage Perfumes Kuwait is perfect for those searching for best perfume in Kuwait, original perfume Kuwait, premium fragrance Kuwait, and perfume delivery Kuwait.

✔ Long-lasting fragrance

✔ Best perfume for men and women in Kuwait

✔ Premium quality fragrance

🛒 Available Online & In Store Across Kuwait – Easy and secure shopping

🚚Delivery within 24 hours All Kuwait – Fast doorstep delivery

Brand: ALBAHAR PERFUMES COMPANY

Type: Eau De Toilette

Size: 50ml

Gender: Unisex (Men & Women)

Origin: Kuwait

Availability: Online & In Store — All Kuwait

✨ Choose HERITAGE Perfumes – one of the best long lasting perfumes in Kuwait with a bold, elegant, and luxurious scent.`, description_en: `Buy Heritage Perfume in Kuwait by Albahar Perfumes — the best luxury long-lasting oud fragrance inspired by Kuwaiti tradition and heritage. This premium EDP combines classic oud notes with modern sophistication, creating a timeless fragrance that honors the rich perfume culture of the Gulf. The scent opens with rich woody oud balanced by warm oriental spices, settling into a smooth, elegant base that lasts throughout the day. Perfect for those who appreciate the connection between fragrance and cultural heritage.`, price: 41, compare_at_price: null, category_slug: 'perfumes', tags: 'heritage, oud perfume, luxury', concentration: 'EDP', volume: '50ml', stock: 50, images: '["product-heritage-perfume-1.jpg","product-heritage-perfume-2.jpg","product-heritage-perfume-3.jpg"]', featured: 0 },
  { sku: 'PERF-JOY', name_ar: 'عطر جوي من البحر للعطور – عطر فاخر للجنسين يدوم طويلاً | الكويت', name_en: 'Buy Joy Perfume Kuwait by AlBahar Perfumes - Best Long Lasting Luxury Unisex Oud Fragrance', description_ar: `Buy luxury perfume in Kuwait – Joy Perfume by Albahar Perfumes is a long lasting unisex perfume in Kuwait designed for men and women who love fresh, elegant, and premium fragrances. This best perfume in Kuwait is perfect for daily wear and special occasions.

The fragrance opens with refined notes of rosewood, fennel sweet, and linden blossom, creating a fresh and slightly aromatic impression. The heart features romandolide, amyl salicylate, safraleine, and ionone alpha, adding a smooth floral-musky depth. The base is enriched with iso e super and oud maleki, delivering a long lasting oud perfume in Kuwait with a warm, modern, and elegant finish.

If you’re looking to buy perfume online Kuwait, Joy Perfume Kuwait is ideal for those searching for best perfume in Kuwait, original perfume Kuwait, affordable luxury perfume Kuwait, daily wear perfume Kuwait, and perfume delivery Kuwait.

✔ Long-lasting fragrance

✔ Perfect for personal & daily wear

✔ Premium unisex scent

🛒 Available Online & In Store Across Kuwait – Easy and secure shopping

🚚 Delivery within 24 hours All Kuwait – Fast doorstep delivery

Brand: ALBAHAR PERFUMES COMPANY

Type: Eau De Toilette

Size: 50ml

Gender: Unisex (Men & Women)

Origin: Kuwait

Availability: Online & In Store — All Kuwait

✨ Choose JOY Perfume – one of the best long lasting perfumes in Kuwait with a fresh, smooth, and elegant scent.`, description_en: `Buy Joy Perfume in Kuwait by Albahar Perfumes — the best long-lasting luxury unisex oud fragrance designed to uplift and delight. This premium EDP features a bright, joyful blend of floral notes with warm oud, creating an uplifting and elegant scent suitable for any occasion. The fragrance opens with cheerful top notes that give way to a heart of luxurious florals, settling on a base of warm oud and musk. Perfect for those who want a fragrance that expresses happiness and sophistication.`, price: 35, compare_at_price: null, category_slug: 'perfumes', tags: 'joy perfume, floral oud', concentration: 'EDP', volume: '50ml', stock: 50, images: '["product-joy-perfume-1.jpg","product-joy-perfume-2.jpg"]', featured: 0 },
  { sku: 'PERF-SIGNATURE', name_ar: 'عطر سيجنتشر من البحر للعطور – عطر فاخر للجنسين يدوم طويلاً | الكويت', name_en: 'Signature Perfume Kuwait | Long Lasting Unisex Fragrance | Albahar Perfumes', description_ar: `Signature Perfume Kuwait – Long Lasting Luxury Unisex Fragrance | Albahar Perfumes

Experience refined elegance with Signature Perfume Kuwait by Albahar Perfumes Kuwait, a premium long lasting perfume in Kuwait crafted for those who appreciate smooth, modern, and luxurious scents. Designed for men and women (unisex), this fragrance is perfect for special occasions.

Expertly made in Kuwait, this luxury fragrance Kuwait features a sophisticated blend of notes. It opens with fresh and uplifting Padma, Apple, and Lemongrass, followed by a rich heart of Cardamom, Tulip, and Gardenia, and settles into a warm base of Hedione, Patchouli, and Tonka Beans, delivering a smooth and long lasting fragrance in Kuwait’s climate.

Formulated with high-quality perfume oils, this premium Arabian perfume Kuwait ensures excellent projection, lasting performance, and a skin-friendly experience. The elegant bottle design adds a touch of luxury, making it ideal for personal use and gifting.

📌 Product Details

Brand: ALBAHAR PERFUMES COMPANY

Type: Perfume

Size: 50ml

Gender: Unisex (Men & Women)

Origin: Kuwait

Availability: Online & In Store — All Kuwait

🛒 Available Online & In Store Across Kuwait – Easy and secure shopping

🚚Delivery within 24 hours All Kuwait – Fast doorstep delivery

✨ Choose Signature – one of the best long lasting perfumes in Kuwait with a smooth, elegant, and luxurious scent.`, description_en: `Signature Perfume in Kuwait from Albahar Perfumes — our most luxurious creation. This long-lasting unisex fragrance represents the pinnacle of our perfumery artistry. Carefully composed with the finest ingredients, this premium EDP offers a distinctive scent that is both memorable and sophisticated. The fragrance features a complex blend of oriental and contemporary notes, creating a unique signature scent that sets you apart. Perfect for those who demand the very best in fragrance craftsmanship.`, price: 105, compare_at_price: null, category_slug: 'perfumes', tags: 'signature, luxury perfume, premium', concentration: 'EDP', volume: '50ml', stock: 30, images: '["product-signature-perfume-1.jpg","product-signature-perfume-2.jpg"]', featured: 0 },
  { sku: 'ROSE-ISTANBUL', name_ar: 'عطر ورد إسطنبول في الكويت – عطر زهري فاخر يدوم طويلاً | البحر للعطور', name_en: 'Istanbul Rose Oil Kuwait - Fresh Floral by Albahar Perfumes', origin: 'Turkey', description_ar: `Buy Istanbul Rose Perfume in Kuwait by Albahar Perfumes — a luxurious, long-lasting fragrance crafted for lovers of elegant floral scents. This rose perfume in Kuwait blends the beauty of Turkish rose notes with a rich, smooth base, giving you a soft, romantic, and captivating scent that lasts all day.

If you are looking for the best rose perfume in Kuwait, or want to buy perfume online in Kuwait, or need a long-lasting floral fragrance, or a luxury perfume in Kuwait, then this perfume is the perfect choice. Designed as a unisex perfume in Kuwait, it suits both men and women with strong longevity and excellent projection—perfect for Kuwait’s climate.

The fresh rose top notes bring a feeling of elegance and purity, while the deep base adds warmth and richness, making it one of the best floral perfume options in Kuwait available online. Ideal for daily wear, work, and special occasions.

✔ Long-lasting perfume in Kuwait✔ Best rose perfume in Kuwait✔ Luxury perfume in Kuwait✔ Unisex perfume in Kuwait✔ Buy Istanbul Rose perfume online in Kuwait

Enjoy a unique fragrance experience with Istanbul Rose Kuwait by Albahar Perfumes, crafted for those who seek quality, elegance, and long-lasting performance in the world of luxury perfumes.`, description_en: `Experience the romance of Istanbul Rose Oil in Kuwait from Albahar Perfumes — a long-lasting rose perfume crafted for lovers of fine floral fragrances. This premium Turkish rose oil captures the essence of authentic Ottoman rose gardens with its rich, velvety floral character. The fragrance opens with fresh rose petals, unfolding into a heart of soft, powdery florals with a hint of warm spice. Perfect for those seeking premium rose oil in Kuwait, Turkish rose perfume, or a long-lasting floral fragrance for daily wear and special occasions.`, price: 30, compare_at_price: null, category_slug: 'flower-oils', tags: 'rose, turkish rose, flower oil', concentration: 'oil', volume: '3ml', stock: 50, images: '["product-istanbul-rose.webp"]', featured: 0 },
  { sku: 'ROSE-KASHANI', name_ar: 'زيت ورد كاشاني في الكويت – عطر زهري ناعم من البحر للعطور', name_en: 'Kashani Rose Oil Kuwait - Soft Floral Fragrance by Albahar Perfumes', origin: 'Iran', description_ar: `يقدم ورد كاشاني في الكويت من البحر للعطور رائحة وردية ناعمة وخفيفة بلمسة بودرية بسيطة، مما يجعله مختلفاً عن العطور الوردية الثقيلة. يتميز هذا العطر بطابع نظيف وسهل الاستخدام اليومي، مناسب لمن يفضل الروائح الهادئة والأنيقة.

تبدأ الرائحة بنفحات وردية لطيفة ومتوازنة دون حلاوة زائدة أو حدة، ثم تتحول تدريجياً إلى رائحة ناعمة قريبة من البشرة تدوم لساعات. هذا يجعله خياراً مناسباً لمن يبحث عن عطر ورد زيتي في الكويت يمنح إحساساً طبيعياً ومريحاً طوال اليوم.

تم تصميم هذا الزيت العطري في الكويت ليتناسب مع الأجواء الحارة، حيث يمنح ثباتاً جيداً دون أن يكون قوياً أو مزعجاً. مثالي لمن يبحث عن ورد كاشاني في الكويت، عطر زهري ناعم، عطر عربي خفيف، أو عطر للجنسين يدوم طويلاً.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: ورد كاشانيالنوع: زيت عطري مركز (خالٍ من الكحول)

متوفر مع توصيل سريع داخل الكويت لتجربة عطرية ناعمة وأنيقة.`, description_en: `Discover Kashani Rose Oil in Kuwait from Albahar Perfumes — a soft, elegant floral fragrance that captures the essence of Persian rose gardens. This premium flower oil features a delicate powdery floral scent with subtle sweet undertones, offering a gentle and refined rose experience. Unlike heavy rose perfumes, Kashani rose oil is light, elegant, and comfortable for daily wear while still providing excellent longevity. Perfect for those who appreciate the timeless beauty of rose fragrances with a softer, more delicate touch.`, price: 25, compare_at_price: null, category_slug: 'flower-oils', tags: 'rose, kashani, flower oil', concentration: 'oil', volume: '3ml', stock: 50, images: '["product-kashani-rose.webp"]', featured: 0 },
  { sku: 'ROSE-TAIFI', name_ar: 'زيت ورد طائفي في الكويت – عطر زهري يدوم طويلاً من البحر للعطور', name_en: 'Taifi Rose Oil Kuwait - Long-Lasting Floral Fragrance by Albahar Perfumes', origin: 'Saudi Arabia', description_ar: `يقدم ورد طائفي في الكويت من البحر للعطور تجربة عطرية أكثر عمقاً وتميزاً مقارنة بالعطور الوردية التقليدية. يتميز هذا العطر بطابع وردي غني مع لمسة حلاوة خفيفة، مما يمنحه رائحة متوازنة، ناعمة وطويلة الثبات على البشرة.

هذا الزيت العطري في الكويت مناسب للأجواء الحارة، حيث يمنحك حضوراً هادئاً وواضحاً دون أن يكون قوياً أو حاداً. تركيبته الزيتية تساعد على ثبات الرائحة لفترة أطول مع إحساس مريح وقريب من البشرة.

مثالي لمن يبحث عن ورد طائفي في الكويت، عطر ورد زيتي، عطر عربي فاخر، عطر ورد يدوم طويلاً، وعطر للجنسين في الكويت، حيث يجمع بين النعومة والفخامة في نفس الوقت.

العلامة التجارية: البحر للعطورالمنشأ: الكويتالنوتات: ورد الطائفالنوع: زيت عطري مركز (خالٍ من الكحول)

متوفر مع توصيل سريع داخل الكويت لتجربة عطرية أنيقة وخالدة.`, description_en: `Experience the legendary Taifi Rose Oil in Kuwait from Albahar Perfumes — a long-lasting floral fragrance that embodies the essence of Saudi Arabia's famous rose fields. Taifi roses, grown in the high-altitude mountains of Taif, are renowned for their rich, sweet floral character with honeyed undertones. This premium oil captures that distinctive fragrance perfectly, offering a luxurious rose experience that lasts for hours. Ideal for those who appreciate the finest rose oils in the world, perfect for daily wear and special occasions.`, price: 30, compare_at_price: null, category_slug: 'flower-oils', tags: 'rose, taifi, saudi rose', concentration: 'oil', volume: '3ml', stock: 50, images: '["product-taifi-rose.webp"]', featured: 0 },
  { sku: 'CHAAR-ROYAL', name_ar: 'جار هندي ملكي – عود طبيعي فاخر في الكويت | البحر للعطور', name_en: 'Indian Royal Oud Char in Kuwait | AlBahar Perfumes', origin: 'India', description_ar: `جار هندي ملكي عود طبيعي في الكويت – عود فاخر أصلي | البحر للعطور

استمتع بالفخامة الحقيقية مع جار هندي ملكي عود طبيعي في الكويت، وهو اختيار مميز من أجود أنواع خشب العود الهندي الطبيعي لعشاق الروائح الشرقية الأصيلة. يتميز هذا العود برائحة خشبية عميقة، دافئة وطويلة الثبات تمنح المكان أجواء فاخرة ومميزة.

في البحر للعطور في الكويت نقدم لكم العود الأصلي جار هندي ملكي المعروف بقوة رائحته، بطء احتراقه، وجودته العالية الغنية بالراتنج الطبيعي. مثالي للاستخدام اليومي، المناسبات الخاصة، رمضان، الأعراس والمجالس.

🌿 لماذا تختار جار هندي ملكي؟

✔ عود هندي طبيعي 100%✔ رائحة عود قوية وطويلة الثبات✔ عود فاخر عالي الجودة في الكويت✔ مناسب للمنزل والمكتب والمجالس✔ مثالي للاستخدام مع الفحم والمباخر✔ رائحة شرقية فاخرة محبوبة في الكويت

إذا كنت تبحث عن:أفضل عود في الكويت،خشب عود فاخر في الكويت،عود هندي طبيعي أصلي،عود بخور فاخر في الكويت،

فإن جار هندي ملكي هو الخيار الأمثل لك.

اطلب الآن من البحر للعطور وتمتع بخدمة توصيل سريعة داخل الكويت.`, description_en: `Experience true luxury with Royal Indian Chaar natural oud wood in Kuwait from Albahar Perfumes — a premium selection of the finest natural Indian agarwood for lovers of authentic oriental scents. This oud features a deep, warm woody fragrance with excellent longevity, giving the space a luxurious and distinctive atmosphere. At Albahar Perfumes in Kuwait, we offer genuine Royal Indian Chaar oud known for its strong projection, slow burn, and high resin-rich quality. Perfect for daily use, special occasions, Ramadan, weddings, and majlis gatherings.`, price: 25, compare_at_price: 20, category_slug: 'incense', tags: 'royal chaar, indian agarwood, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-royal-indian-chaar.jpg"]', featured: 1 },
  { sku: 'BAK-THAI-TRAT', name_ar: 'بخور ترات تايلندي في الكويت – بخور فاخر من البحر للعطور', name_en: 'Thai Trat Incense in Kuwait - Premium Incense by Albahar Perfumes', origin: 'Thailand', description_ar: `هل تبحث عن شراء بخور فاخر في الكويت؟يقدم بخور ترات تايلندي من البحر للعطور مزيجاً تقليدياً مميزاً برائحة ناعمة تميل إلى الحلاوة مع لمسة خشبية مستوحاة من العطور التايلندية.

عند استخدامه، ينتشر العطر بشكل متوازن ودافئ في المكان، مما يجعله مناسباً للاستخدام اليومي في المنزل أو المجالس. وعلى عكس أنواع العود الثقيلة، يتميز هذا البخور برائحة أخف وأكثر راحة دون أن تكون قوية أو مزعجة.

تم تصميم هذا المزيج ليتناسب مع ذوق المستخدمين في الكويت، وهو مثالي لمن يبحث عن بخور في الكويت، شراء بخور، بخور تقليدي، بخور يدوم طويلاً، وعطر منزلي فاخر.

يتميز بثباته وتطوره التدريجي أثناء الاستخدام، مما يخلق أجواء هادئة وأنيقة في المكان.

العلامة التجارية: البحر للعطورالنوع: بخور تقليدي (مزيج عطري)الطابع: عطر مستوحى من النمط التايلندي

متوفر مع توصيل سريع داخل الكويت لتجربة عطرية مميزة.`, description_en: `Looking for premium incense in Kuwait? Thai Trat Incense from Albahar Perfumes offers a distinctive traditional blend with a soft, slightly sweet scent with woody undertones inspired by Thai perfumery. When burned, the fragrance spreads evenly and warmly throughout the space, making it suitable for daily use at home or in the majlis. Unlike heavy oud types, this incense has a lighter, more comfortable scent without being strong or overwhelming. Perfect for those seeking incense in Kuwait, traditional incense, and premium quality incense.`, price: 25, compare_at_price: null, category_slug: 'incense', tags: 'thai trat, incense, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-thai-trat-incense.jpg"]', featured: 1 },
  { sku: 'BAK-SANDAL', name_ar: 'خشب الصندل في الكويت – بخور طبيعي فاخر من البحر للعطور', name_en: 'Sandalwood in Kuwait - Premium Natural Incense by Albahar Perfumes', description_ar: `هل تبحث عن شراء خشب الصندل في الكويت؟يقدم خشب الصندل من البحر للعطور بخوراً طبيعياً فاخراً يتميز برائحة خشبية دافئة وغنية تدوم طويلاً.

عند حرقه، يطلق خشب الصندل رائحة كريمية خشبية ناعمة تخلق أجواء هادئة وفاخرة. يُستخدم بكثرة في الكويت كـ بخور منزلي ومجالس وبخور تقليدي فاخر.

على عكس العطور الصناعية، يتميز الصندل الطبيعي برائحة أعمق وأطول ثباتاً مع تطور تدريجي أثناء الاستخدام.

مثالي لمن يبحث عن خشب الصندل في الكويت، شراء صندل، بخور صندل، وبخور عود فاخر في الكويت.

العلامة التجارية: البحر للعطورالمنشأ: خشب الصندل الطبيعيالنوع: بخور خشبي فاخر

متوفر مع توصيل سريع داخل الكويت.`, description_en: `Looking for sandalwood in Kuwait? Sandalwood from Albahar Perfumes offers a premium natural incense with a warm, rich woody scent that lasts. When burned, sandalwood releases a creamy, woody fragrance that creates a calm and luxurious atmosphere. Widely used in Kuwait as a home incense, majlis incense, and traditional luxury incense. Unlike synthetic fragrances, natural sandalwood offers deeper, longer-lasting scent with gradual evolution during use.`, price: 20, compare_at_price: null, category_slug: 'incense', tags: 'sandalwood, incense, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-sandalwood.jpg"]', featured: 1 },
  { sku: 'BAK-VIET-WOOD', name_ar: 'بخور فيتنامي في الكويت – خشب عطري فاخر | البحر للعطور', name_en: 'Vietnamese Char Kuwait - Premium Incense Wood | Albahar Perfumes', origin: 'Vietnam', description_ar: `اشتري العود الفيتنامي الفاخر في الكويت من البحر للعطور واستمتع بفخامة خشب البخور الطبيعي المصمم خصيصاً لعشاق العود الأصيل. مستوحى من ثقافة العطور الشرقية التقليدية، يطلق هذا العود الفيتنامي رائحة خشبية عميقة مع دفء دخاني ناعم ليمنح المنزل والمجالس الكويتية أجواء هادئة وفاخرة.

عند تسخين خشب العود ببطء، تنبعث طبقات غنية من الحلاوة الراتنجية الطبيعية والنفحات الدخانية الراقية لتمنح رائحة تدوم طويلاً يعشقها محبو البخور والعود الفيتنامي. كما أن تركيبته المتوازنة تجعله مثالياً لمن يبحث عن عود فيتنامي في الكويت، خشب عود فاخر، بخور طبيعي، ورائحة منزلية عربية فاخرة.

وعلى عكس أنواع البخور المعطرة بشكل قوي، يقدم العود الفيتنامي رائحة طبيعية أكثر نعومة وثباتاً على الأقمشة والأثاث دون أن تكون مزعجة. مثالي لاستقبال الضيوف، الاسترخاء المسائي، جلسات رمضان، وتعطير المنزل الفاخر.

تم تصميم هذا العود الفاخر لعشاق العطور الشرقية الأصيلة ليجمع بين الفخامة والدفء والثبات الطويل في تجربة عطرية راقية داخل الكويت.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطور

نوع المنتج: خشب عود فيتنامي فاخر

النوتات العطرية: عود خشبي، دفء دخاني، حلاوة راتنجية

أسلوب الاحتراق: احتراق بطيء وخشب بخور طبيعي

مناسب لـ: المجالس، الضيافة، الاسترخاء، تعطير المنزل الفاخر

مثالي لـ: عشاق العود والبخور الفاخر

👉 اطلب الآن واستمتع برائحة العود الفيتنامي الأصيل طويلة الثبات في الكويت.`, description_en: `Buy premium Vietnamese oud wood in Kuwait from Albahar Perfumes and experience the luxury of natural incense wood specially crafted for lovers of authentic oud. Inspired by traditional oriental perfume culture, this Vietnamese oud releases a deep woody scent with soft smoky warmth, creating a calm and luxurious atmosphere in homes and Kuwaiti majlis. When heated slowly, rich layers of natural resinous sweetness and refined smoky notes emerge, delivering a long-lasting fragrance beloved by incense and Vietnamese oud enthusiasts. Its balanced composition makes it perfect for those seeking Vietnamese oud in Kuwait, natural incense, and premium incense.`, price: 20, compare_at_price: null, category_slug: 'incense', tags: 'vietnamese oud, wood, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-vietnamese-char.jpg"]', featured: 0 },
  { sku: 'BAK-SIUFEE', name_ar: 'سيوفي هندي - بخور سيوفي هندي في الكويت – بخور فاخر | البحر للعطور', name_en: 'Siufee Hindi Incense Kuwait - Premium Incense | Albahar Perfumes', origin: 'India', description_ar: `هل تبحث عن شراء بخور في الكويت؟يقدم بخور سيوفي هندي من البحر للعطور بخوراً تقليدياً فاخراً في الكويت لعشاق الروائح العميقة والثابتة.

يمنحك هذا البخور رائحة دافئة وغنية مع لمسة حلاوة خفيفة، مما يجعله مثالياً للاستخدام في المنزل والمجالس والمناسبات. وهو مناسب لمن يبحث عن بخور في الكويت، شراء بخور في الكويت، أفضل بخور في الكويت، بخور فاخر، وبخور عربي.

تم تصميمه ليتناسب مع ذوق المستخدمين في الكويت، حيث يتميز بفوحان قوي وثبات طويل، مما يجعله خياراً مثالياً لمن يبحث عن بخور يدوم طويلاً في الكويت وبخور تقليدي فاخر.

تفاصيل المنتج:العلامة التجارية: البحر للعطورالنوع: بخور تقليديالرائحة: دافئة وغنية مع لمسة حلوةالاستخدام: المنزل، المجالس، المناسبات

إذا كنت تبحث عن أفضل بخور في الكويت فهذا المنتج خيار مثالي.👉 اطلب الآن مع توصيل سريع داخل الكويت.`, description_en: `Looking for premium incense in Kuwait? Siufee Hindi Incense from Albahar Perfumes offers a traditional premium incense in Kuwait for lovers of deep, long-lasting scents. This incense delivers a warm, rich fragrance with a touch of soft sweetness, making it ideal for use at home, in the majlis, and at special events. Suitable for those seeking incense in Kuwait, the best incense in Kuwait, premium incense, and Arabic incense. Designed to suit Kuwaiti tastes with strong projection and excellent longevity.`, price: 12, compare_at_price: null, category_slug: 'incense', tags: 'siufee, hindi, incense', concentration: null, volume: 'per piece', stock: 0, images: '["product-siufee-hindi-incense.jpg"]', featured: 0 },
  { sku: 'BAK-MOOREY-DIGGA', name_ar: 'دقّة موري هندي – بخور تقليدي فاخر في الكويت | البحر للعطور', name_en: 'Indian Moorey Digga - Premium Traditional Incense Kuwait | Albahar Perfumes', origin: 'India', description_ar: `بعض العطور لا تمنح رائحة فقط… بل تغيّر أجواء المكان بالكامل.

بخور مورّي ديغا الهندي في الكويت من Albahar Perfumes هو أحد أنواع البخور التقليدية النادرة التي تحول أي مكان فوراً إلى أجواء عربية فاخرة ودافئة.

من لحظة التبخير، يرتفع دخان عطري كثيف برائحة خشبية عميقة ممزوجة بنفحات ترابية وراتنجية قوية، ليمنحك إحساساً بالفخامة والأصالة والدفء الشرقي.

تم تصميم هذا البخور لمن يبحث عن بخور في الكويت، بخور هندي، بخور عود قوي، بخور عربي تقليدي، وبخور يدوم طويلاً، حيث يُستخدم بكثرة في المجالس الكويتية التي تعتبر العطر جزءاً من كرم الضيافة.

على عكس البخور الحديث المعطر، يعتمد هذا النوع على الأصالة والقوة الطبيعية، حيث يملأ المكان برائحة دخانية قوية تدوم لفترة طويلة.

🧾 مميزات المنتج

✔ بخور هندي تقليدي مصنوع يدوياً✔ رائحة دخانية خشبية قوية✔ يملأ المكان فوراً✔ مثالي للمجالس واستقبال الضيوف✔ أداء احتراقي طويل`, description_en: `Some fragrances don't just give you a scent — they transform the entire atmosphere. Moorey Digga Indian Incense in Kuwait from Albahar Perfumes is one of those rare traditional incense types that instantly transforms any space into a warm, luxurious Arabic setting. From the moment it burns, a thick aromatic smoke rises with a deep woody fragrance blended with earthy and strong resinous notes, giving you a feeling of luxury, authenticity, and oriental warmth.`, price: 12, compare_at_price: null, category_slug: 'incense', tags: 'moorey digga, indian incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-indian-moorey-digga.jpg"]', featured: 0 },
  { sku: 'BAK-CHAAR-GARO', name_ar: 'بخور تشار غارو هيلز في الكويت – بخور فاخر | البحر للعطور', name_en: 'Chaar Garo Hills Incense Kuwait - Premium Incense | Albahar Perfumes', origin: 'India', description_ar: `استمتع بتراث العطور الشرقية مع بخور تشار غارو هيلز في الكويت من Albahar Perfumes، وهو بخور هندي فاخر صُمم لعشاق الروائح العربية التقليدية. يتميز هذا البخور برائحة عود دخانية عميقة ممزوجة بنفحات خشبية دافئة ولمسات ترابية خفيفة، ليمنحك تجربة عطرية منزلية فاخرة وأنيقة.

مثالي لمن يبحث عن بخور في الكويت، بخور عود، بخور هندي، بخور فاخر، وبخور يدوم طويلاً، حيث يساعد على تحسين أجواء المنزل والمجالس والمناسبات الخاصة.

يُعتبر بخور تشار غارو هيلز من الأنواع المميزة في الكويت بسبب قوته وثباته العالي، مما يجعله مثالياً لاستقبال الضيوف وإضفاء طابع عربي فاخر على المكان.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: بخور فاخر (عود للتبخير)المنشأ: الهند (تشار غارو هيلز)الرائحة: عود دخاني، خشبي، حلاوة ترابيةالاستخدام: المنزل / المجالس / الضيافةطريقة الاحتراق: احتراق بطيءالفوحان: قوي وممتلئ للمكانمناسب لـ: المنزل والمناسبات`, description_en: `Enjoy the heritage of oriental perfumery with Chaar Garo Hills Incense in Kuwait from Albahar Perfumes — a premium Indian incense designed for lovers of traditional Arabic scents. This incense features a deep smoky oud fragrance blended with warm woody notes and light earthy touches, delivering a luxurious home fragrance experience. Perfect for those seeking incense in Kuwait, oud incense, Indian incense, premium incense, and long-lasting incense. Chaar Garo Hills is especially valued in Kuwait for its strength and longevity.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'chaar garo hills, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-chaar-garo-hills.jpg"]', featured: 0 },
  { sku: 'BAK-BALI-MORI', name_ar: 'بخور بالي موري هندي في الكويت – بخور فاخر | البحر للعطور', name_en: 'Indian Bali Mori Incense Kuwait - Premium Incense | Albahar Perfumes', origin: 'India', description_ar: `أضف لمسة من الفخامة الشرقية إلى منزلك مع بخور بالي موري الهندي في الكويت من Albahar Perfumes، وهو بخور فاخر صُمم لعشاق رائحة العود الدخانية والأجواء العربية الأصيلة. مصنوع من خلطات بخور هندية عالية الجودة تمنح المكان رائحة خشبية دافئة ممزوجة بحلاوة ترابية ودخان شرقي غني.

تم تصميم هذا البخور خصيصاً لمن يبحث عن بخور في الكويت، بخور هندي، بخور فاخر، بخور عود، وبخور يدوم طويلاً، حيث يقدم تجربة عطرية فاخرة تناسب أجواء المجالس الكويتية والضيافة العربية التقليدية.

وعلى عكس أنواع البخور العادية، يمنح هذا البخور الفاخر انتشاراً أقوى ورائحة أكثر أناقة تدوم لفترة طويلة وتملأ المكان بجو شرقي فاخر، مما يجعله مثالياً للمنازل والمجالس واستقبال الضيوف والمناسبات الخاصة.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: بخور فاخرالمنشأ: الهندالرائحة: عود دخاني، خشبي، حلاوة ترابية، شرقيةالاستخدام: المنزل / المجالس / الضيافةطريقة الاحتراق: احتراق بطيءالفوحان: قوي وممتلئ للمكانمناسب لـ: عشاق العطور العربية التقليدية`, description_en: `Add a touch of oriental luxury to your home with Indian Bali Mori Incense in Kuwait from Albahar Perfumes — a premium incense designed for lovers of smoky oud scents and authentic Arabic atmospheres. Made from high-quality Indian incense blends, it gives the space a warm woody fragrance blended with earthy sweetness and rich oriental smoke. Designed specifically for those seeking incense in Kuwait, Indian incense, premium incense, oud incense, and long-lasting incense.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'bali mori, indian incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-bali-mori-incense.jpg"]', featured: 0 },
  { sku: 'BAK-JORAH-ROYAL', name_ar: 'جوره رويال هندي في الكويت | أعواد بخور هندية أصلية – البحر للعطور', name_en: 'Jorah Royal Hindi Kuwait | Original Indian Incense Sticks - Albahar Perfumes', origin: 'India', description_ar: `اكتشف فخامة جورة رويال هندي في الكويت من Albahar Perfumes، أعواد بخور هندية فاخرة صُممت لعشاق رائحة العود التقليدية القوية. مصنوع من عود هندي عالي الجودة ممزوج بنفحات زعفران دافئة ورائحة دخانية غنية، ليمنح المكان أجواء عربية فاخرة مثالية للمجالس والمنازل والمناسبات الخاصة.

هذا البخور مثالي لمن يبحث عن بخور في الكويت، أعواد بخور هندية، بخور عود فاخر، وبخور عربي يدوم طويلاً، حيث يقدم تجربة عطرية أعمق وأكثر أصالة مقارنة بالعديد من أنواع البخور التجارية المتوفرة في الكويت.

وعلى عكس بعض أنواع البخور الصناعية الخفيفة، يركز هذا المنتج على قوة العود الطبيعي، وفوحان الدخان القوي، وثبات الرائحة لفترة طويلة بما يناسب الذوق الكويتي الفاخر. 

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesالنوع: أعواد بخور هندية فاخرةالمنشأ: ناغالاند – الهندالرائحة: عود دخاني، زعفران، خشبي شرقيالاستخدام: المجالس / المنزل / الضيافةالأداء: قوي ويدوم طويلاً`, description_en: `Discover the luxury of Jorah Royal Hindi in Kuwait from Albahar Perfumes — premium Indian incense sticks designed for lovers of strong traditional oud scents. Made from high-quality Indian oud blended with warm saffron notes and rich smoky fragrance, it creates a luxurious Arabic atmosphere perfect for majlis, homes, and special occasions. This incense is ideal for those seeking incense in Kuwait, Indian incense sticks, premium oud incense, and long-lasting Arabic incense.`, price: 35, compare_at_price: 28, category_slug: 'incense', tags: 'jorah royal, hindi incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-jorah-royal-hindi.jpg"]', featured: 1 },
  { sku: 'BAK-VIET-CHIPS', name_ar: 'بخور فيتنامي (تشيبس) في الكويت – بخور فاخر | البحر للعطور', name_en: 'Vietnamese Chips Incense Kuwait - Premium Bukhoor | Albahar Perfumes', origin: 'Vietnam', description_ar: `بخور فيتنامي (تشيبس) في الكويت – بخور فاخر | البحر للعطور

دافئ. ناعم. يدوم طويلاً.

مصمم لعشاق الروائح الراقية، يقدم بخور فيتنامي (تشيبس) تجربة عطرية غنية ومريحة مستوحاة من الخلطات الشرقية التقليدية. تنبعث منه رائحة خشبية ناعمة وعميقة، متوازنة مع لمسة حلاوة خفيفة تدوم بشكل جميل في المكان.

مثالي للاستخدام اليومي والمناسبات الخاصة، حيث يخلق هذا البخور الفاخر أجواء ترحيبية وأنيقة في منزلك أو مجلسك أو مكان عملك. سواء كنت تبحث عن بخور فاخر في الكويت أو بخور يدوم طويلاً أو عطر شرقي فاخر، فإن هذا المزيج يقدم تجربة ناعمة ولا تُنسى.

تم اختياره بعناية ليمنحك تجربة يمكن الاستمتاع بها مراراً وتكراراً، ويعكس الجودة الموثوقة لـ البحر للعطور في الكويت. ومع توصيل سريع في جميع أنحاء الكويت، أصبح الاستمتاع بعطر فاخر أسهل من أي وقت مضى.

خيار كلاسيكي — ناعم، أنيق، ومميز بثقة.

🔹 تفاصيل المنتج

العلامة التجارية: البحر للعطور

المنشأ: فيتنام

النوع: بخور فاخر

وصف الرائحة: دافئة، خشبية، ناعمة

المناسبة: يومي ومناسبات خاصة

الجنس: للجنسين

الاستخدام: المنزل / المجلس / الاسترخاء

التوصيل: توصيل سريع في جميع أنحاء الكويت`, description_en: `Vietnamese Chips Incense in Kuwait — premium incense from Albahar Perfumes. Warm. Soft. Long-lasting. Designed for lovers of refined fragrances, Vietnamese chips offer a rich, comforting aromatic experience inspired by traditional oriental blends. It emits a soft, deep woody scent balanced with a touch of subtle sweetness that lingers beautifully in the space. Perfect for daily use and special occasions, creating welcoming and elegant atmospheres in your home, majlis, or workplace.`, price: 7, compare_at_price: null, category_slug: 'incense', tags: 'vietnamese chips, oud chips', concentration: null, volume: 'per piece', stock: 100, images: '["product-vietnamese-chips.jpg"]', featured: 0 },
  { sku: 'BAK-GEESHAR', name_ar: 'قشر هندي في الكويت – بخور تقليدي فاخر | البحر للعطور', name_en: 'Geeshar Hindi Kuwait - Premium Indian Incense Blend | Albahar Perfumes', origin: 'India', description_ar: `استمتع بفخامة العطور الشرقية التقليدية مع جيشار هندي في الكويت من Albahar Perfumes، وهو خليط بخور هندي فاخر صُمم لعشاق رائحة العود الدخانية القوية والأجواء العربية الأصيلة. يجمع هذا البخور بين النفحات الخشبية العميقة والدخان الراتنجي الدافئ ليمنحك تجربة عطرية قوية تدوم طويلاً وتناسب المجالس الكويتية والمنازل الفاخرة.

تم تصميم هذا البخور لمن يبحث عن بخور هندي في الكويت، بخور فاخر، بخور عود، وعطور عربية تدوم طويلاً، حيث يقدم رائحة أكثر عمقاً وأصالة مقارنة بالعديد من أنواع البخور التجارية المتوفرة في السوق الكويتي.

وعلى عكس بعض أنواع البخور الصناعية الخفيفة التي تختفي سريعاً، يركز جيشار هندي على العمق الدخاني الطبيعي والفوحان القوي والطابع الشرقي الأصيل الذي يفضله عشاق العود التقليدي في الكويت.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: خليط بخور هندي فاخرالمنشأ: الهندالرائحة: عود دخاني، خشبي، راتنجي، شرقيالاستخدام: المجالس / المنزل / الضيافةطريقة الاحتراق: بخور تقليديالفوحان: قوي ويدوم طويلاًمناسب لـ: عشاق العطور العربية`, description_en: `Enjoy the luxury of traditional oriental perfumery with Geeshar Hindi in Kuwait from Albahar Perfumes — a premium Indian incense blend designed for lovers of strong smoky oud scents and authentic Arabic atmospheres. This incense combines deep woody notes with warm resinous smoke, delivering a powerful, long-lasting aromatic experience suitable for Kuwaiti majlis and luxury homes. Designed for those seeking Indian incense in Kuwait, premium incense, oud incense, and long-lasting Arabic home fragrances.`, price: 7, compare_at_price: null, category_slug: 'incense', tags: 'geeshar, hindi, incense', concentration: null, volume: 'per piece', stock: 0, images: '["product-geeshar-hindi.jpg"]', featured: 0 },
  { sku: 'BAK-LAOS-CHIPS', name_ar: 'رقائق عود لاوسي في الكويت – بخور عود فاخر | عطور البحر', name_en: 'Laos Wood Chips in Kuwait - Premium Oud Incense | Albahar Perfumes', origin: 'Laos', description_ar: `هل تبحث عن شراء رقائق عود لاوس في الكويت؟ يقدم لك البحر للعطور عوداً طبيعياً فاخراً يتميز برائحة عميقة وثبات ممتاز. عند حرقه، يطلق هذا العود رائحة خشبية دافئة مع لمسة دخانية خفيفة تضفي أجواء هادئة وفاخرة في المكان.

بالمقارنة مع أنواع البخور الأخف، يتميز عود لاوس بقوة رائحته وطول مدة احتراقه، مما يجعله مناسباً للاستخدام المنزلي والمناسبات. تتطور الرائحة تدريجياً لتملأ المكان بعطر عود ناعم دون أن يكون حاداً أو مزعجاً.

مثالي لمن يبحث عن شراء عود في الكويت، سعر عود لاوس، بخور فاخر، ورقائق عود طبيعي أصلي، حيث يجمع بين الجودة والأداء العالي.

العلامة التجارية: البحر للعطورالمنشأ: عود لاوسالنوع: رقائق عود طبيعية (للاستخدام كبخور)

متوفر مع توصيل سريع داخل الكويت لتجربة عطرية أصيلة.`, description_en: `Looking for Laos oud chips in Kuwait? Albahar Perfumes offers premium natural oud with deep fragrance and excellent longevity. When burned, this oud releases a warm woody scent with a light smoky touch, creating a calm and luxurious atmosphere. Compared to lighter incense types, Laos oud offers stronger projection and longer burn time, making it suitable for home use and special occasions. The fragrance develops gradually to fill the space with a soft oud scent without being sharp or overwhelming.`, price: 9, compare_at_price: null, category_slug: 'incense', tags: 'laos chips, oud chips', concentration: null, volume: 'per piece', stock: 100, images: '["product-laos-oud-chips.jpg"]', featured: 0 },
  { sku: 'BAK-SUMBAWA', name_ar: 'سومباوا بخور في الكويت | عود أصلي طويل الأمد – البحر للعطور', name_en: 'Sumbawa Incense Kuwait | Original Long Lasting Oud Incense - Albahar Perfumes', origin: 'Indonesia', description_ar: `بخور سومباوا في الكويت من Albahar Perfumes صُمم لعشاق البخور التقليدي القوي بدلاً من العطور الحديثة الخفيفة. يتميز بدخان عود غني ونفحات خشبية عميقة وطابع شرقي فاخر مستوحى من أجواء المجالس الكويتية التقليدية.

مثالي لمن يبحث عن بخور في الكويت، بخور عود قوي، بخور فاخر، وبخور عربي يدوم طويلاً، حيث يمنح المكان رائحة قوية وأكثر أصالة مقارنة بالعديد من أنواع البخور التجارية.

تساعد تركيبته البطيئة الاحتراق على نشر دخان عطري كثيف يدوم لفترة طويلة، مما يجعله مثالياً لاستقبال الضيوف والمجالس وتعطير المنازل.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesالنوع: بخور عود فاخرالرائحة: دخانية، خشبية، شرقيةالأداء: قوي ويدوم طويلاًمناسب لـ: المجالس والمنازل والضيافة`, description_en: `Sumbawa Incense in Kuwait from Albahar Perfumes is designed for lovers of strong traditional incense rather than light modern perfumes. It features rich oud smoke, deep woody notes, and a luxurious oriental character inspired by traditional Kuwaiti majlis atmospheres. Perfect for those seeking strong oud incense in Kuwait, premium incense, and long-lasting Arabic incense, delivering a more powerful and authentic scent compared to many commercial incense products. Its slow-burning formula produces thick aromatic smoke that lasts.`, price: 18, compare_at_price: null, category_slug: 'incense', tags: 'sumbawa, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-sumbawa-incense.jpg"]', featured: 0 },
  { sku: 'BAK-SRI-ADAMS', name_ar: 'بخور سريلانكي آدامز في الكويت | عود أصلي طويل الأمد – البحر للعطور', name_en: 'Sri Lankan Adams Incense Kuwait | Original Long Lasting Oud - Albahar Perfumes', origin: 'Sri Lanka', description_ar: `تبدأ الفخامة الحقيقية بالعمق والدفء والأصالة — وهذا ما يقدمه بخور سريلانكا آدامز في الكويت من Albahar Perfumes.

يمنحك هذا البخور الفاخر رائحة عود دخانية ناعمة ممزوجة بعمق خشبي غني ولمسات شرقية دافئة، ليخلق أجواء أنيقة مستوحاة من طقوس العطور العربية التقليدية. يتميز بعطر فاخر ومتوازن دون أن يكون قوياً بشكل مزعج، مما يجعله مثالياً للاستخدام اليومي والمناسبات الخاصة.

تم تصميمه لمن يبحث عن بخور في الكويت، بخور عود يدوم طويلاً، بخور فاخر، وعطور منزلية عربية فاخرة، حيث يوفر انتشاراً عطرياً ناعماً يملأ المكان بثبات يدوم لساعات.

وعلى عكس بعض أنواع البخور التجارية التي تعتمد على الروائح الصناعية الحلوة، يركز هذا البخور على الطابع الطبيعي للعود والفوحان الهادئ والهوية الشرقية الأصيلة التي يفضلها عشاق المجالس الكويتية.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesالنوع: بخور عود فاخرالطابع: مستوحى من العود السريلانكيالرائحة: عود دخاني، خشبي، شرقي دافئالاستخدام: المجالس / المنزل / الضيافةالأداء: فوحان أنيق وثبات طويلمناسب لـ: عشاق العطور العربية الفاخرة`, description_en: `True luxury begins with depth, warmth, and authenticity — and that is what Sri Lankan Adams Incense in Kuwait from Albahar Perfumes delivers. This premium incense offers a soft smoky oud scent blended with rich woody depth and warm oriental touches, creating an elegant atmosphere inspired by traditional Arabic perfumery rituals. Featuring a balanced, luxurious fragrance without being overpowering, it is perfect for daily use and special occasions alike. Designed for those seeking incense in Kuwait, long-lasting oud incense, premium incense, and luxury home fragrances.`, price: 25, compare_at_price: null, category_slug: 'incense', tags: 'sri lankan, adams, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-sri-lankan-adams.jpg"]', featured: 0 },
  { sku: 'BAK-SILANI', name_ar: 'سيلايني ديغا بخور في الكويت | عود أصلي فاخر – البحر للعطور', name_en: 'Silani Digga Incense Kuwait | Original Oud Incense - Albahar Perfumes', origin: 'India', description_ar: `استمتع بفخامة العطور الشرقية الأصيلة مع بخور سيلاني ديغا في الكويت من Albahar Perfumes، وهو بخور عود فاخر صُمم لعشاق الروائح الدخانية العميقة والأجواء العربية التقليدية. يمنحك هذا البخور الفاخر رائحة خشبية قوية ممزوجة بنفحات راتنجية دافئة ودخان شرقي غني ليخلق أجواء عطرية أنيقة تدوم طويلاً.

تم تصميم هذا البخور لمن يبحث عن بخور في الكويت، بخور عود، بخور فاخر، بخور عربي، وعطر عود يدوم طويلاً، حيث يقدم تجربة عطرية أقوى وأكثر فخامة مقارنة بالعديد من أنواع البخور العادية المتوفرة في السوق الكويتي.

تساعد تركيبته البطيئة الاحتراق على نشر دخان عطري غني يملأ المكان بأجواء شرقية فاخرة، مما يجعله مثالياً للمجالس والضيافة وتعطير المنازل.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: بخور عود فاخرالرائحة: عود دخاني، خشبي، راتنجي، شرقيالاستخدام: المنزل / المجالس / الضيافةطريقة الاحتراق: احتراق بطيءالفوحان: قوي وممتلئ للمكانالثبات: يدوم طويلاًمناسب لـ: عشاق العطور العربية التقليدية`, description_en: `Enjoy the luxury of authentic oriental perfumery with Silani Digga Incense in Kuwait from Albahar Perfumes — premium oud incense crafted for lovers of deep smoky scents and traditional Arabic atmospheres. This premium incense delivers a strong woody fragrance blended with warm resinous notes and rich oriental smoke, creating an elegant, long-lasting aromatic experience. Designed for those seeking incense in Kuwait, oud incense, premium incense, Arabic incense, and long-lasting oud fragrance — offering a stronger, more luxurious experience compared to regular incense products available in the Kuwaiti market.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'silani digga, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-silani-digga.webp"]', featured: 0 },
  { sku: 'BAK-PHIL-LEYTE', name_ar: 'فلبيني - فيليبين ليتي عود خشب في الكويت – بخور فاخر | البحر للعطور', name_en: 'Philippine Leyte Oud Wood Kuwait - Premium Incense | Albahar Perfumes', origin: 'Philippines', description_ar: `اكتشف فخامة العطور الشرقية الأصيلة مع خشب عود ليتي الفلبيني في الكويت من Albahar Perfumes، وهو بخور عود فاخر صُمم لعشاق رائحة العود الخشبية العميقة والأجواء العربية الفاخرة. مستوحى من طقوس تبخير العود التقليدية، يمنحك هذا العود الفاخر رائحة دخانية دافئة ممزوجة بعمق ترابي غني وطابع شرقي أنيق.

تم تصميم هذا المنتج لمن يبحث عن خشب عود في الكويت، بخور فاخر، بخور عود فاخر، وبخور عربي يدوم طويلاً، حيث يقدم تجربة عطرية قوية وفاخرة تناسب أجواء المجالس الكويتية والضيافة العربية الراقية.

وعلى عكس أنواع البخور العادية، ينتج هذا العود الفاخر دخاناً طبيعياً أغنى وفوحاناً أقوى مع رائحة ناعمة تدوم لفترة طويلة، وهو ما يفضله عشاق العود التقليدي في الكويت.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: خشب عود فاخر للتبخيرالطابع: مستوحى من عود ليتي الفلبينيالرائحة: عود دخاني، خشبي، ترابي، شرقيالاستخدام: المجالس / المنزل / الضيافةطريقة الاحتراق: خشب عود طبيعيالفوحان: قوي وأنيقالثبات: يدوم طويلاًمناسب لـ: عشاق العطور العربية الفاخرة`, description_en: `Discover the luxury of authentic oriental perfumery with Philippine Leyte Oud Wood in Kuwait from Albahar Perfumes — premium oud incense designed for lovers of deep woody oud scents and luxurious Arabic atmospheres. Inspired by traditional oud burning rituals, this premium wood delivers a warm smoky fragrance blended with rich earthy depth and elegant oriental character. Designed for those seeking oud wood in Kuwait, premium incense, luxury oud incense, and long-lasting Arabic incense — offering a powerful, luxurious aromatic experience perfect for Kuwaiti majlis and Arabic hospitality.`, price: 45, compare_at_price: null, category_slug: 'incense', tags: 'philippine leyte, oud wood', concentration: null, volume: 'per piece', stock: 100, images: '["product-philippine-leyte.jpg"]', featured: 0 },
  { sku: 'BAK-MOROCCAN', name_ar: 'بخور مغربي في الكويت | عود فاخر أصلي طويل الأمد – البحر للعطور', name_en: 'Moroccan Incense Kuwait | Original Long Lasting Oud Incense - Albahar Perfumes', origin: 'Morocco', description_ar: `أضف لمسة من الفخامة الشرقية إلى أجواء منزلك مع البخور المغربي في الكويت من Albahar Perfumes، وهو بخور عود فاخر صُمم لعشاق الروائح الدخانية الغنية والأجواء العربية الفاخرة. مستوحى من تقاليد العطور المغربية الكلاسيكية، يجمع هذا البخور بين العمق الخشبي الدافئ والدخان الشرقي الناعم ليمنحك تجربة عطرية أنيقة تدوم طويلاً.

مثالي لمن يبحث عن بخور في الكويت، بخور مغربي، بخور عود، بخور عربي فاخر، وعطور منزلية تدوم طويلاً، حيث يقدم هذا البخور توازناً مثالياً بين القوة والفخامة.

وعلى عكس أنواع البخور التجارية العادية، يركز البخور المغربي على العمق الطبيعي للعود والفوحان الناعم والطابع الشرقي الغني الذي يفضله عشاق المجالس الكويتية.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: بخور عود فاخرالرائحة: عود دخاني، خشبي، شرقي دافئالاستخدام: المجالس / المنزل / الضيافةطريقة الاحتراق: احتراق بطيءالفوحان: قوي وأنيقالثبات: يدوم طويلاًمناسب لـ: عشاق العطور التقليدية والفاخرة`, description_en: `Add a touch of oriental luxury to your home with Moroccan Incense in Kuwait from Albahar Perfumes — premium oud incense designed for lovers of rich smoky scents and luxurious Arabic atmospheres. Inspired by classic Moroccan perfume traditions, this incense combines warm woody depth with soft oriental smoke for an elegant, long-lasting aromatic experience. Perfect for those seeking incense in Kuwait, Moroccan incense, oud incense, premium Arabic incense, and long-lasting home fragrances. Unlike commercial incense products, Moroccan incense focuses on the natural depth of oud with refined projection and rich oriental character.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'moroccan, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-moroccan-incense.jpg"]', featured: 0 },
  { sku: 'BAK-MALINO', name_ar: 'مالينو بخور في الكويت | عود أصلي طويل الأمد – البحر للعطور', name_en: 'Malino Incense Kuwait | Original Long Lasting Oud Incense - Albahar Perfumes', origin: 'Indonesia', description_ar: `ارتقِ بتجربتك العطرية مع بخور مالينو في الكويت من Albahar Perfumes، وهو بخور عود فاخر صُمم لعشاق الدفء الشرقي والرائحة الدخانية الأنيقة التي تدوم طويلاً. يمنحك هذا البخور الفاخر رائحة خشبية غنية ممزوجة بدخان عود ناعم وعمق راتنجي خفيف ليخلق أجواءً عربية راقية وفاخرة.

مثالي لمن يبحث عن بخور في الكويت، بخور عود يدوم طويلاً، بخور فاخر، بخور عربي مميز، وعطور منزلية فاخرة، حيث تم تصميم بخور مالينو ليمنحك فوحاناً قوياً مع لمسة ناعمة وأنيقة تناسب الذوق الكويتي الراقي.

وعلى عكس العديد من أنواع البخور التجارية التي تعتمد على الروائح الحلوة القوية، يركز بخور مالينو على التوازن بين غنى العود والفوحان الأنيق والطابع الشرقي النظيف الذي يبقى مريحاً طوال اليوم.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: بخور عود فاخرالرائحة: عود دخاني، خشبي، راتنجي، شرقيالاستخدام: المجالس / المنزل / الضيافةطريقة الاحتراق: احتراق بطيءالفوحان: أنيق ويدوم طويلاًمناسب لـ: عشاق العطور العربية الفاخرة`, description_en: `Elevate your aromatic experience with Malino Incense in Kuwait from Albahar Perfumes — premium oud incense designed for lovers of oriental warmth and elegant smoky scents that last. This premium incense delivers a rich woody fragrance blended with soft oud smoke and light resinous depth, creating a refined, luxurious Arabic atmosphere. Perfect for those seeking long-lasting oud incense in Kuwait, premium incense, and distinctive Arabic home fragrances. Malino incense offers strong projection with a soft, elegant touch suited to refined Kuwaiti tastes.`, price: 35, compare_at_price: null, category_slug: 'incense', tags: 'malino, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-malino-incense.jpg"]', featured: 0 },
  { sku: 'BAK-INDIAN-MOOREY', name_ar: 'بخور موري الهندي في الكويت – بخور فاخر | البحر للعطور', name_en: 'Indian Moorey Incense in Kuwait - Premium Bukhoor | Albahar Perfumes', origin: 'India', description_ar: `جريء. حلو. جذاب بعمق.

مستوحى من غنى العطور الهندية التقليدية، يقدم بخور موري الهندي تجربة عطرية قوية ولا تُنسى. تبدأ الرائحة بحلاوة ناعمة، تليها قاعدة ترابية عميقة تمنح المكان حضوراً دافئاً وثابتاً يدوم طويلاً.

تم تصميم هذا البخور لعشاق الروائح الشرقية الفاخرة، وهو مثالي للاستخدام اليومي والمناسبات الخاصة. سواء تم استخدامه في المنزل أو المجلس أو أي مساحة شخصية، فإنه يعزز الأجواء بلمسة ناعمة ومريحة وفاخرة. يُستخدم البخور منذ القدم للاسترخاء والطقوس الروحية وخلق بيئة هادئة ومريحة.

إذا كنت تبحث عن بخور فاخر في الكويت أو بخور يدوم طويلاً أو رائحة هندية أصلية، فإن بخور موري مصمم ليمنحك تجربة راقية ولا تُنسى.

تم اختياره بعناية ويعكس جودة موثوقة، حيث تقدم لك البحر للعطور في الكويت عطراً يجمع بين الأصالة والأناقة العصرية. ومع توصيل سريع في جميع أنحاء الكويت، يصبح عطرك المثالي دائماً في متناول يدك.

خيار مميز — جريء، دافئ، ولا يُنسى.

🔹 تفاصيل المنتج

العلامة التجارية: البحر للعطور

المنشأ: الهند

النوع: بخور فاخر

مكونات العطر: حلو، ترابي، دافئ

المناسبة: يومي ومناسبات خاصة

الحجم: 12 جرام

الجنس: للجنسين

الاستخدام: المنزل / المجلس / الاسترخاء

التوصيل: توصيل سريع في جميع أنحاء الكويت`, description_en: `Bold. Sweet. Deeply captivating. Inspired by the richness of traditional Indian perfumery, Indian Moorey Incense delivers a powerful, unforgettable aromatic experience. The fragrance opens with soft sweetness followed by a deep earthy base that gives the space a warm, lasting presence. Designed for lovers of luxury oriental scents, perfect for daily use and special occasions. Whether used at home, in the majlis, or any personal space, it enhances the atmosphere with a soft, comforting, luxurious touch.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'indian moorey, incense', concentration: null, volume: 'per piece', stock: 0, images: '["product-indian-moorey-incense.webp"]', featured: 0 },
  { sku: 'BAK-BABY-CHAAR', name_ar: 'بيبي تشار بخور في الكويت | بخور فاخر طويل الأمد – البحر للعطور', name_en: 'Baby Char Incense Kuwait | Premium Long Lasting Incense - Albahar Perfumes', origin: 'India', description_ar: `بخور بيبي شار في الكويت من البحر للعطور هو بخور شرقي فاخر صُمم لعشاق روائح العود الغنية بلمسة ناعمة وأنيقة. مستوحى من طقوس البخور العربية التقليدية ليمنح المنزل والمجالس الكويتية أجواء دافئة وفاخرة تدوم طويلاً.

عند استخدامه، تبدأ طبقات العود الخشبي العميق مع النفحات الدخانية الناعمة والتوابل الخفيفة بالانتشار تدريجياً في الأجواء، لتمنح رائحة متوازنة وفاخرة بدون أن تكون قوية بشكل مزعج. مما يجعله مثالياً لتعطير المنزل، استقبال الضيوف، الاسترخاء، والمناسبات الخاصة.

تم تطوير بيبي شار خصيصاً للأشخاص الذين يبحثون عن بخور فاخر في الكويت، بخور عود يدوم طويلاً، وبخور عربي أصيل. كما تتميز رائحته بثبات ناعم على الأقمشة والأثاث لتترك لمسة شرقية راقية محبوبة في الكويت ودول الخليج.

سواء تم استخدامه في المساء أو قبل الاجتماعات أو خلال أوقات الاسترخاء، فإن بخور بيبي شار يمنح المكان أجواء هادئة وفاخرة مستوحاة من التراث العربي الأصيل.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطور

نوع المنتج: بخور عود فاخر

النوتات العطرية: عود خشبي، دخان دافئ، توابل ناعمة

طابع الرائحة: ناعمة، غنية، تدوم طويلاً

مناسب لـ: المجالس، الضيافة، تعطير المنزل، المناسبات

الاستخدام: الاستخدام اليومي والجلسات الفاخرة

👉 خيار فاخر لمن يبحث عن بخور أصيل يدوم طويلاً في الكويت.`, description_en: `Baby Chaar Incense in Kuwait from Albahar Perfumes is a premium oriental incense designed for lovers of rich oud scents with a soft, elegant touch. Inspired by traditional Arabic incense rituals, it gives homes and Kuwaiti majlis a warm, luxurious atmosphere that lasts. When used, layers of deep woody oud with soft smoky notes and light spices spread gradually through the air, delivering a balanced, luxurious fragrance without being overpowering. Perfect for home fragrance, guest reception, relaxation, and special occasions.`, price: 12, compare_at_price: null, category_slug: 'incense', tags: 'baby chaar, incense sticks', concentration: null, volume: 'per piece', stock: 100, images: '["product-baby-chaar.jpg"]', featured: 0 },
  { sku: 'BAK-BABY-JORAH', name_ar: 'بخور بيبي جورا الهندي في الكويت – عود فاخر طويل الثبات | البحر للعطور', name_en: 'Baby Jura Indian Incense Kuwait - Long-Lasting Oud | Albahar Perfumes', origin: 'India', description_ar: `بخور بيبي جورا الهندي في الكويت من البحر للعطور صُمم لعشاق البخور الشرقي التقليدي بروائحه العميقة والأنيقة. مستوحى من أساليب البخور الهندي الأصيلة المحبوبة في الخليج، ليمنح المكان رائحة عود غنية تجمع بين الدفء والفخامة والراحة.

عند استخدامه، ينتشر دخان خشبي ناعم مع لمسات خفيفة من الحلاوة والتوابل، ليخلق أجواء راقية في المنزل والمجالس والمناسبات. كما أن تركيبته المتوازنة تجعله مثالياً لمن يبحث عن بخور في الكويت، شراء بخور، بخور هندي، بخور عود، وبخور يدوم طويلاً.

وعلى عكس أنواع البخور الثقيلة، يتميز بيبي جورا برائحة أكثر نعومة وثباتاً تدوم في الأجواء وعلى الأقمشة لفترة طويلة. وهو مستوحى من ثقافة البخور العربية التقليدية، مما يجعله مثالياً للضيافة والاسترخاء وتعطير المنزل.

🧾 تفاصيل المنتج

العلامة التجارية: البحر للعطورنوع المنتج: بخور هندي تقليديالرائحة: عود، خشبي، توابل ناعمة، حلاوة خفيفةالثبات: رائحة ناعمة تدوم طويلاًالاستخدام: المجالس، المنزل، المناسبات، الضيافةمناسب لـ: الاستخدام اليومي والمناسبات الخاصة

👉 خيار فاخر لمن يبحث عن بخور أصيل يدوم طويلاً في الكويت.`, description_en: `Baby Jorah Indian Incense in Kuwait from Albahar Perfumes is designed for lovers of traditional oriental incense with deep, elegant scents. Inspired by authentic Indian incense methods beloved in the Gulf, it gives the space a rich oud fragrance combining warmth, luxury, and comfort. When burned, a soft woody smoke spreads with light touches of sweetness and spice, creating a refined atmosphere at home, in the majlis, and at special events. Its balanced composition makes it ideal for those seeking incense in Kuwait, Indian incense, oud incense, and long-lasting incense.`, price: 12, compare_at_price: null, category_slug: 'incense', tags: 'baby jorah, incense sticks', concentration: null, volume: 'per piece', stock: 100, images: '["product-baby-jorah.jpg"]', featured: 0 },
  { sku: 'BAK-VISA-MURI', name_ar: 'بخور فيزا موري هندي في الكويت – أفضل بخور هندي أصلي طويل الثبات | دخون فاخر للمجلس والمنزل بأسعار مميزة من البحر للعطور الكويت', name_en: 'Indian Visa Mori Incense in Kuwait - Long-Lasting Luxury | Albahar Perfumes', origin: 'India', description_ar: `اشتري عطر فيزا موري هندي في الكويت من البحر، وجهتك الموثوقة لشراء العطور الأصلية والفاخرة في الكويت. يُعد فيزا موري هندي من أفضل خيارات العطور الهندية في الكويت والمثالي للباحثين عن عطر طويل الثبات في الكويت ورائحة هندية أصلية فاخرة بسعر مناسب.

إذا كنت تبحث عن:

أفضل عطر هندي في الكويت

شراء عطر هندي أونلاين الكويت

عطر هندي أصلي في الكويت

عطر شرقي فاخر في الكويت

عطر طويل الثبات للرجال والنساء في الكويت

سعر عطر هندي في الكويت

عطر فاخر بسعر مناسب في الكويت

عطر للجنسين في الكويت

فإن عطر فيزا موري هندي من البحر في الكويت هو الخيار المثالي لك.

يتميز هذا العطر برائحة غنية تجمع بين الفخامة الهندية التقليدية واللمسة العصرية الأنيقة، مما يجعله مناسباً للاستخدام اليومي، العمل، المناسبات، الأعراس، تجمعات رمضان، والهدايا.

عند طلبك من البحر في الكويت ستحصل على:

✔ عطر أصلي 100% في الكويت✔ أفضل سعر عطر هندي في الكويت✔ توصيل سريع داخل الكويت✔ جودة عالية وثبات قوي✔ متجر عطور موثوق في الكويت

استمتع اليوم بواحد من أكثر العطور الهندية طلباً في سوق الكويت.`, description_en: `Buy Visa Muri Indian perfume in Kuwait from Albahar Perfumes, your trusted destination for authentic luxury fragrances in Kuwait. Visa Muri Indian is one of the best Indian perfume choices in Kuwait, ideal for those seeking long-lasting perfume with authentic Indian luxury at a reasonable price. This fragrance features a rich blend combining traditional Indian luxury with a modern elegant touch, making it suitable for daily wear, work, occasions, weddings, Ramadan gatherings, and gifts.`, price: 22, compare_at_price: null, category_slug: 'incense', tags: 'visa muri, indian perfume', concentration: null, volume: 'per piece', stock: 100, images: '["product-visa-muri.webp"]', featured: 0 },
  { sku: 'BAK-KINAM', name_ar: 'كينام صيني - عود كينام صيني في الكويت – عود فاخر | البحر للعطور', name_en: 'Chinese Kinam Agarwood Kuwait - Premium Oud | Albahar Perfumes', origin: 'China', description_ar: `استمتع بفخامة عود الكينام الصيني في الكويت من Albahar Perfumes، وهو عود طبيعي فاخر صُمم لعشاق العود الفاخر في الكويت. يشتهر هذا العود بعمقه الخشبي الغني ورائحته الدخانية الناعمة وطابعه الراتنجي الدافئ، ويُعتبر من أكثر أنواع العود الشرقي طلباً لدى عشاق العطور الفاخرة.

تم تحسين هذا العود خصيصاً لمن يبحث عن عود فاخر في الكويت، عود طبيعي، عود صيني، عطر عود فاخر، وأجاروود أصيل يدوم طويلاً، حيث يمنحك تجربة عطرية عربية راقية مستوحاة من أجواء المجالس الكويتية والعطور الشرقية الفاخرة.

وعلى عكس العديد من أنواع العود التجارية التي تحتوي على روائح صناعية حادة، يتميز عود الكينام الصيني بطابع طبيعي أكثر نعومة وفوحان دخاني أنيق مع عمق خشبي فاخر يدوم لفترة طويلة.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesنوع المنتج: عود أجاروود طبيعي فاخرالطابع: عود كينام صينيالرائحة: خشبية، دخانية، راتنجية، شرقيةالأداء: قوي وأنيق ويدوم طويلاًالاستخدام: المجالس / الاستخدام الشخصي / تعطير المنزلمناسب لـ: عشاق العود الفاخر والعطور العربية`, description_en: `Experience the luxury of Chinese Kinam agarwood in Kuwait from Albahar Perfumes — a premium natural oud crafted for lovers of fine agarwood in Kuwait. Known for its rich woody depth and soft smoky fragrance with warm resinous character, Kinam is one of the most sought-after oriental oud types among fragrance enthusiasts. Enhanced specifically for those seeking premium oud in Kuwait, natural agarwood, Chinese Kinam, and authentic long-lasting oud fragrance, delivering a refined Arabic aromatic experience inspired by Kuwaiti majlis atmospheres.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'kinam, chinese agarwood', concentration: null, volume: 'per piece', stock: 100, images: '["product-chinese-kinam.webp"]', featured: 0 },
  { sku: 'BAK-JURA-SUPER', name_ar: 'بخور جورا هندي دبل سوبر في الكويت – بخور فاخر | البحر للعطور', name_en: 'Indian Jura Double Super Incense Kuwait - Premium Incense | Albahar Perfumes', origin: 'India', description_ar: `بخور يورا دبل سوبر الهندي في الكويت من Albahar Perfumes هو بخور فاخر عالي الجودة صُمم لعشاق الروائح الشرقية القوية في الكويت. يتميز برائحة عود دخانية عميقة مع طابع خشبي غني ودفء راتنجي يملأ المكان فوراً.

هذا البخور مثالي لمن يبحث عن بخور في الكويت، بخور هندي، بخور عود قوي، بخور يدوم طويلاً، وبخور عربي فاخر، حيث يوفر فوحاناً أقوى ورائحة أكثر ثباتاً مقارنة بأنواع البخور العادية.

مثالي للمجالس والضيافة والاستخدام اليومي في المنزل، ليمنحك أجواء عربية فاخرة برائحة عود عميقة ونقية.

🧾 تفاصيل المنتج

العلامة التجارية: Albahar Perfumesالنوع: بخور هندي فاخرالدرجة: دبل سوبرالرائحة: عود دخاني، خشبي، راتنجيالاستخدام: المجالس / المنزل / الضيافةالأداء: قوي ويدوم طويلاً`, description_en: `Indian Jura Double Super Incense in Kuwait from Albahar Perfumes is a premium high-quality incense designed for lovers of strong oriental scents in Kuwait. It features a deep smoky oud fragrance with rich woody character and warm resinous notes that fill the space immediately. This incense is perfect for those seeking incense in Kuwait, Indian incense, strong oud incense, long-lasting incense, and premium Arabic incense, offering stronger projection and longer-lasting fragrance compared to regular incense types.`, price: 13, compare_at_price: null, category_slug: 'incense', tags: 'jura double super, indian incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-indian-jura-double-super.webp"]', featured: 0 },
  { sku: 'BAK-ZAWAYA', name_ar: 'بخور زاوية الهندي في الكويت – بخور فاخر | البحر للعطور', name_en: 'Indian Zawaya Incense in Kuwait - Luxury Bukhoor | Albahar Perfumes', origin: 'India', description_ar: `بخور زاوية الهندي في الكويت – بخور فاخر | البحر للعطور

دفء الزعفران. حلاوة ناعمة. عمق يدوم طويلاً.

مزيج راقٍ مستوحى من العطور الهندية التقليدية، تم تصميم بخور زاوية الهندي ليمنحك تجربة بخور غنية وناعمة تدوم طويلاً في الكويت. تبدأ الرائحة بلمسة دافئة من الزعفران، متوازنة بلطف مع حلاوة خفيفة ونفحات خشبية عميقة بطابع هندي تدوم بشكل أنيق في الأجواء.

تم تصميم هذا البخور ليناسب الاستخدام اليومي والمناسبات الخاصة، حيث يخلق أجواء هادئة وأنيقة في منزلك أو مجلسك أو مساحتك الخاصة. سواء كنت تبحث عن بخور فاخر في الكويت أو بخور خشبي يدوم طويلاً أو عطر شرقي فاخر، فإن بخور زاوية يقدم تجربة عطرية كلاسيكية تجمع بين الراحة والرقي.

تم اختياره بعناية ليمنحك تجربة يمكن الاستمتاع بها مراراً وتكراراً، ويعكس الجودة المميزة لـ البحر للعطور في الكويت، حيث يجمع بين الأصالة والفخامة والتطور العصري. ومع توصيل سريع في جميع أنحاء الكويت، يصبح عطرك المثالي أقرب إليك دائماً.

خيار كلاسيكي — دافئ، أنيق، وجريء بثقة.

🔹 تفاصيل المنتج

العلامة التجارية: البحر للعطور

المنشأ: الكويت

النوع: بخور فاخر (خشب)

مكونات العطر: الزعفران، حلاوة ناعمة، نفحات خشبية هندية

المناسبة: يومي ومناسبات خاصة

الحجم: 12 جرام

الجنس: للجنسين

الاستخدام: المبخرة / المنزل / المجلس

التوصيل: توصيل سريع في جميع أنحاء الكويت`, description_en: `Zawaya Indian Incense in Kuwait from Albahar Perfumes. Warm saffron. Soft sweetness. Long-lasting depth. A refined blend inspired by traditional Indian perfumery, Zawaya incense is designed to deliver a rich, soft, long-lasting burning experience in Kuwait. The fragrance opens with a warm touch of saffron, gently balanced with soft sweetness and deep woody notes with an Indian character that lingers elegantly in the air. Designed for daily use and special occasions, creating a calm, elegant atmosphere at home, in the majlis, or your personal space.`, price: 14, compare_at_price: null, category_slug: 'incense', tags: 'zawaya, indian incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-zawaya-incense.webp"]', featured: 0 },
  { sku: 'BAK-MOOREY', name_ar: 'بخور موري هندي في الكويت – بخور فاخر | البحر للعطور', name_en: 'Indian Moorey Incense Kuwait - Premium Incense | Albahar Perfumes', origin: 'India', description_ar: `بخور موري هندي فاخر من البحر للعطور في الكويت. مزيج بخور هندي تقليدي يقدم عطراً دافئاً وغنيّاً وحلواً بعمق ترابي أصيل. مثالي لتجمعات المجالس والاستخدام المنزلي اليومي.

• الرائحة: دافئ، حلو، ترابي
• المنشأ: الهند
• المناسبة: مجلس، منزلي، يومي
• الحجم: ١٢ جم بخور
• الجنس: للجنسين

التوصيل: توصيل سريع في جميع أنحاء الكويت`, description_en: `Premium Indian Moorey Incense in Kuwait from Albahar Perfumes. A traditional Indian incense blend offering a warm, rich, and sweet fragrance with earthy depth. Perfect for majlis gatherings and home use.`, price: 15, compare_at_price: null, category_slug: 'incense', tags: 'moorey, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-indian-moorey-incense.webp"]', featured: 0 },
  { sku: 'BAK-QAWWIYAI', name_ar: 'بخور كاوياي تايلندي في الكويت – بخور فاخر | البحر للعطور', name_en: 'Qawwiyai Incense Kuwait - Premium Incense | Albahar Perfumes', description_ar: `مزيج عطري فاخر من قلب الغابة الساحرة 🌸💛🔥

من غابات قواييي بجنوب تايلند، بخور ١٢ جم من البحر يجمع بين حلاوة ناعمة، بخور شرقي أصيل، زهور راقية، ولمسة زعفران دافية. مثالي للمناسبات الخاصة والأجواء اللي تحتاج لمسة فخامة.

• 
رائحة البخور: حلو، بخور، زعفران، زهري

• 
المنطقة: قواييي – جنوب تايلند

• 
المناسبة: مناسبات خاصة

• 
الحجم: ١٢ جم

• 
الجنس: للجنسين

ريحة شرقية ناعمة تعيش وتترك أثر ما يُنسى.`, description_en: `A luxurious aromatic blend from the heart of the enchanted forest. From the Qawwiyai forests of Southern Thailand, this 12g incense from Albahar Perfumes combines soft sweetness, authentic oriental incense, elegant florals, and a warm touch of saffron. Perfect for special occasions and atmospheres that need a touch of luxury. The scent profile: sweet, incense, saffron, floral. Region: Qawwiyai — Southern Thailand. A soft oriental scent that lingers and leaves an unforgettable impression.`, price: 25, compare_at_price: null, category_slug: 'incense', tags: 'qawwiyai, incense', concentration: null, volume: 'per piece', stock: 100, images: '["product-qawwiyai-incense.jpg"]', featured: 0 },
  { sku: 'OUD-TRAD', name_ar: 'زيت عود ترادر من البحر للعطور – عطر عود براشين تايلاندي مقطر فاخر للرجال والنساء | الكويت', name_en: 'Trad Oud Oil from Al Bahar Perfumes - Luxurious Distilled Thai Prachin Oud Perfume for Men and Women | Kuwait', origin: 'Thailand', description_ar: `زيت عود ترادر من البحر للعطور | أفضل عطر عود تايلاندي طبيعي مقطر فاخر للرجال والنساء في الكويت

تبحث عن أفضل زيت عود طبيعي في الكويت؟ تعرّف على زيت عود ترادر من البحر للعطور الكويت — العطر الذي يمثل جمال تايلاند. مصنوع من أجود الزيوت المقطرة في براشين وترادر — منطقتين من أكثر مناطق تايلاند شهرةً في صناعة العطور.

🏅 لماذا البحر للعطور هي العلامة الأكثر ثقة في الكويت:
✔ أكثر علامة عطور فاخرة موثوقة في الكويت
✔ منتجات عود أصلية وحقيقية 100%
✔ أسرع توصيل عود في نفس اليوم الكويت
✔ ضمان الرضا — سعادتك أولويتنا القصوى

💎 لماذا تحب الكويت زيت عود ترادر:
✔ أفضل زيت عود طبيعي الكويت — منعش، خشبي وعميق
✔ أفضل عطر عود طبيعي طويل الأمد الكويت
✔ أفضل عطر عود للجنسين الكويت — مثالي للرجال والنساء
✔ أفضل عطر فاخر بسعر مناسب الكويت

🌊 رحلة العطر:
👃 النوتات العليا → افتتاح براشين الطبيعي المنعش
💛 النوتات الوسطى → انتقال ترادر الخشبي الدافئ
🖤 النوتات الأساسية → أثر عود طبيعي عميق

📦 اطلب الآن – توصيل سريع لجميع مناطق الكويت`, description_en: `Trad Oud Oil from Albahar Perfumes — the best natural distilled Thai agarwood oil for men and women in Kuwait. Made from premium distilled oils from Prachin and Trad — two of Thailand's most renowned fragrance regions. This exceptional oud oil opens with a fresh, natural note of Prachin and transitions gently into a warm woody scent from Trad — creating a fresh, comfortable, and naturally luxurious fragrance perfect for daily wear.

🎯 Perfect for Kuwait lifestyle: ideal for hot weather, office wear, daily use, and special occasions. Light, refreshing, and long-lasting.

Product Details:
- Type: Premium Natural Thai Oud Oil
- Brand: Albahar Perfumes
- Scent Profile: Fresh, Natural, Woody
- Gender: Unisex
- Origin: Thailand – Prachin & Trad
- Longevity: 6–12 hours on skin

🛒 Add to cart now | 🚚 Same-day delivery | 💯 100% Authentic | ⭐ Most trusted brand in Kuwait`, price: 30, compare_at_price: null, category_slug: 'oud-oils', tags: 'trad oud, thai oud, distilled oud, natural oud', concentration: null, volume: '3ml', stock: 50, images: '["product-trad-oud.webp"]', featured: 0 },
  { sku: 'PERF-WOODY', name_ar: 'عطر خشبي في الكويت – عطر عود فاخر | البحر للعطور', name_en: 'Woody Perfume Kuwait - Premium Oud Fragrance | Albahar Perfumes', description_ar: `يسرنا الترحيب بك في أول محلات يفتتحها خبراء العطور للتسوق أونلاين، شركة البحر للعطور توفر لك نطاق رحيب من روائح الغابات الاستوائية.

المقادير: اصفهان، عود، البتشول وخشب الصندل

الصانع: البحر للعطور
دولة: الكويت
الجنس: نسائي
الحجم: ١٠٠مل`, description_en: `Welcome to Albahar Perfumes — your gateway to a wide range of tropical forest fragrances in Kuwait. Woody Perfume captures the essence of lush woodlands with a blend of ispahan, oud, patchouli, and sandalwood. A feminine, long-lasting fragrance designed for women who love the depth and warmth of woody oriental scents. Perfect for daily wear and special evenings.`, price: 18, compare_at_price: null, category_slug: 'perfumes', tags: 'woody perfume, floral', concentration: 'EDP', volume: '100ml', stock: 50, images: '[]', featured: 0 },
  { sku: 'PERF-SWEETISH', name_ar: 'عطر سوتيش في الكويت – عطر حلو يدوم طويلاً | البحر للعطور', name_en: 'Sweetish Perfume Kuwait - Long-Lasting Sweet Fragrance | Albahar Perfumes', description_ar: `يسرنا الترحيب بك في أول محلات يفتتحها خبراء العطور للتسوق أونلاين، شركة البحر للعطور توفر لك نطاق رحيب من روائح الغابات الاستوائية.

المقادير: الياسمين / الخزامى / الزنبق / الزهور البيضاء / النرجس

الصانع: البحر للعطور
دولة: الكويت
الجنس: للجنسين
الحجم: ١٠٠مل`, description_en: `Sweetish Perfume from Albahar Perfumes — a delightful blend of jasmine, lavender, lily, white flowers, and narcissus. This unisex fragrance captures the sweetness of tropical gardens with a soft, romantic touch. Perfect for daily wear in Kuwait's warm climate, this long-lasting EDP offers a fresh, sweet, and elegant scent that appeals to both men and women.`, price: 16, compare_at_price: null, category_slug: 'perfumes', tags: 'sweetish perfume, floral, sweet', concentration: 'EDP', volume: '100ml', stock: 50, images: '[]', featured: 0 },
  { sku: 'PERF-ROYAL-OUD', name_ar: 'عطر العود الملكي في الكويت – عطر عود فاخر | البحر للعطور', name_en: 'Royal Oud Intense Kuwait - Premium Oud Perfume | Albahar Perfumes', description_ar: `يسرنا الترحيب بك في أول محلات يفتتحها خبراء العطور للتسوق أونلاين. البحر للعطور توفر لك نطاق رحيب من العبير الآسيوي.

عطر زيت عود الترات الطبيعي

الصانع: البحر للعطور
دولة: الكويت
الجنس: للجنسين
الحجم: ٥٠مل`, description_en: `Royal Oud Intense by Albahar Perfumes — a premium unisex fragrance that captures the rich, woody essence of natural Trat oud oil. This intense perfume offers a deep, luxurious Asian-inspired scent profile perfect for those who appreciate bold, long-lasting oriental fragrances. Ideal for special occasions and evening wear in Kuwait.`, price: 33, compare_at_price: null, category_slug: 'perfumes', tags: 'royal oud, intense, oriental', concentration: 'EDP', volume: '50ml', stock: 50, images: '[]', featured: 0 },
  { sku: 'BAK-JHURAH', name_ar: 'بخور جورا هندي دبل سوبر في الكويت – بخور فاخر | البحر للعطور', name_en: 'Indian Jorah II Super Incense Kuwait - Premium Incense | Albahar Perfumes', origin: 'India', description_ar: `منعش. حلو. تقليدي.

من أعماق غابات ناجالاند الكثيفة في الهند، يجمع بخور جورا هندي دبل سوبر بين لمسات من قشر الليمون، حلاوة البخور الناعمة، ونغمات هندية ترابية أصيلة. بخور للجنسين خفيف لكنه غني — مثالي للاستخدام اليومي مع لمسة من الأناقة.

رائحة ناعمة ومريحة تستقبل السلام في أي مكان.

• روائح العطر: قشر الليمون، بخور حلو، ترابي هندي
• المنشأ: غابة ناجالاند – الهند
• المناسبة: يومي
• الحجم: ١٢ جم بخور
• الجنس: للجنسين

تقليد يومي يلتقي بالفخامة اللطيفة — مألوف، مرحب، ونقي.`, description_en: `Fresh. Sweet. Traditional. From the dense Nagaland jungles of India, Jhurrah Hindi Double Super brings together hints of lemon zest, soft incense sweetness, and earthy Hindi undertones. This unisex incense is light yet rich — perfect for daily use while still holding a note of elegance. A smooth, comforting scent that welcomes peace into any space.`, price: 13, compare_at_price: null, category_slug: 'incense', tags: 'jhurah, hindi double super', concentration: null, volume: 'per piece', stock: 100, images: '["product-jhurah-hindi.webp"]', featured: 0 },
  { sku: 'SVC-SAFETY', name_ar: 'صحيفة بيانات السلامة', name_en: 'Safety Data Sheet Service', description_ar: `الأساس القانوني لتركيبة عطرك.

 خدمتنا في ورقة بيانات السلامة (SDS) تضمن لك الالتزام بالقوانين، وتحافظ على سلامة منتجك، وتجهزك للتصدير من خلال تقرير مفصل عن المكونات والمخاطر في عطرك أو منتجك المعطر.

 شنو يشمل التقرير:

• ✅ تقرير SDS كامل (أكثر من ١٠ أقسام) حسب معايير GHS الدولية

• ✅ يشمل المخاطر، تركيبة المواد، ومعلومات السُمّية

• ✅ تعليمات الإسعافات الأولية، التخزين، مكافحة الحريق، والتعامل مع الانسكابات

• ✅ طرق الاستخدام الآمن وتقليل التعرّض للمخاطر

• ✅ ملف جاهز للتصدير بصيغة PDF

🎯 مين يحتاج هالخدمة:

• أصحاب العطور ومصانع تركيب الروائح

• صانعين الشموع، الدفيوزر، ورشاشات الغرف

• البراندات الخاصة (Private Label) والمصانع اللي تشتغل بنظام OEM

• المصدّرين والشركات اللي تبيع B2B

🌟 ليش مهم:

• مطلوب قانونياً لتوزيع وصناعة المنتج بشكل آمن

• يحمي فريقك، عملاءك، وسمعة البراند

• يوفّر عليك مشاكل الجمارك أو مخالفات الالتزام

• يعطي منتجك مصداقية وثقة أكبر عند الزبائن`, description_en: `The legal foundation for your fragrance formulation. Our Safety Data Sheet (SDS) service ensures regulatory compliance, product safety, and export readiness through a detailed report covering ingredients and hazards in your perfume or scented product. The report includes a complete SDS with 10+ sections according to international GHS standards, covering hazards, material composition, toxicity information, first aid instructions, storage, fire fighting, spill handling, safe usage methods, and exposure reduction — all in a ready-to-export PDF format.`, price: 30, compare_at_price: null, category_slug: 'services', tags: 'safety data sheet, sds, compliance', concentration: null, volume: 'document', stock: 999, images: '["service-safety-sheet.webp"]', featured: 0 },
  { sku: 'SVC-ALLERGEN', name_ar: 'تقرير الإعلان عن المواد المسببة للحساسية', name_en: 'Allergen Declaration Report Service', description_ar: `شفافية كاملة عشان تحافظ على سلامة منتجاتك العطرية.

إحنا نساعد أصحاب العطور يحددون ويصرّحون بالمكونات اللي ممكن تسبب حساسية، عشان يلتزمون بالقوانين ويكسبون ثقة الزباين.

🧾 شنو يشمل التقرير:

✅ تقرير رسمي حسب قوانين الاتحاد الأوروبي و IFRA والكوزماتيك

✅ قائمة بالمكونات المسببة للحساسية (مثل الليمونين، السيتـرال، اللينالول) مع نسبتها الدقيقة

✅ معتمد للتصريح، السلامة، والتصدير

✅ تنسيق بسيط وسهل للفهم والتقييم

🎯 موجه لِـ:

• ماركات العطور ومستحضرات التجميل

• مشاريع الصابون، العناية بالبشرة، والشموع

• الشركات اللي تصدّر وتحتاج أوراق اعتماد

🌟 ليش مهم؟

• مطلوب قانونياً في أغلب الدول (خصوصاً أوروبا)

• يحمي المستهلكين اللي عندهم تحسس

• يمنع عنك الغرامات أو رفض المنتجات عند التصدير

• يزيد من ثقة الزبون بمنتجك واحترافيتك`, description_en: `Complete transparency to keep your fragrance products safe. We help perfume businesses identify and declare potential allergens to comply with regulations and earn customer trust. The report includes an official declaration according to EU, IFRA, and cosmetics regulations, listing allergenic ingredients (such as limonene, citral, linalool) with their precise percentages — certified for declaration, safety, and export in a simple, easy-to-understand format.`, price: 30, compare_at_price: null, category_slug: 'services', tags: 'allergen declaration, compliance', concentration: null, volume: 'document', stock: 999, images: '["service-allergen.webp"]', featured: 0 },
  { sku: 'SVC-IFRA', name_ar: 'شهادة IFRA', name_en: 'IFRA Certificate Service', description_ar: `✅ شهادة رسمية بالتوافق مع معايير IFRA (التعديل رقم (٥١))

✅ نسب الاستخدام الآمن للعطور، الشموع، الصوابون، البخاخات وغيرها

✅ تقرير PDF يوضح النسب المسموح فيها حسب نوع المنتج

✅ معتمد للتصدير وكسب ثقة العملاء والأسواق العالمية

🎯 منو يستفيد من الخدمة؟

ماركات العطور والمصممين المستقلين

صناع منتجات التجميل

صناع الشموع، الصابون، واللوشينات

🌟 ليش مهمة؟

تحمي الزبائن من التحسس أو التهيّج

تعزز الثقة بينك وبين العملاء والمحلات

ضرورية للتصدير والدخول للأسواق الكبيرة`, description_en: `An official IFRA compliance certificate (Amendment 51) covering safe usage ratios for perfumes, candles, soaps, sprays, and more. Includes a PDF report showing permitted percentages according to product type, certified for export and building customer trust in global markets. Essential for protecting consumers from allergies and irritation, building trust with customers and retailers, and required for export to major markets.`, price: 30, compare_at_price: null, category_slug: 'services', tags: 'ifra, certificate, compliance', concentration: null, volume: 'document', stock: 999, images: '["service-ifra.webp"]', featured: 0 },
  { sku: 'SVC-GHS', name_ar: 'ملصق GHS', name_en: 'GHS Label Service', description_ar: `خلك ملتزم وخلك آمن.

نوفر لك ملصقات GHS الرسمية والمتوافقة للمنتجات العطرية والتجميلية عشان تلتزم بمعايير السلامة العالمية بكل سهولة.

🧾 شنو يشمل:

✅ ملصق تحذير متوافق مع نظام GHS العالمي

✅ يشمل كلمات تنبيه، رموز تحذير، وعبارات احترازية

✅ يغطي مشاكل الجلد/العين، التحسس، والمخاطر البيئية

✅ جاهز بصيغة PDF للطباعة أو الاستخدام على التغليف

🎯 منو يحتاج هالخدمة؟

أصحاب العطور، ماركات التجميل، ومصنّعين البراندات الخاصة

المصدّرين والمركّبين اللي يستخدمون مكونات معتمدة من IFRA

🌟 ليش مهمة:

مطلوبة للشحن الدولي والجمارك

تحمي المستخدمين والعاملين من أي ضرر

تعزز مصداقيتك والتزامك بالأنظمة الرسمية`, description_en: `Stay compliant and stay safe. We provide official GHS-compliant labels for fragrance and cosmetic products so you can meet international safety standards with ease. The label includes warning pictograms, signal words, precautionary statements, covering skin/eye hazards, allergies, and environmental risks — ready in PDF format for printing or packaging use. Required for international shipping and customs, protects users and workers, and enhances your credibility.`, price: 20, compare_at_price: null, category_slug: 'services', tags: 'ghs label, compliance', concentration: null, volume: 'document', stock: 999, images: '["service-perfume-label.webp"]', featured: 0 },
  { sku: 'SVC-CLP', name_ar: 'ملصق CLP EU', name_en: 'CLP EU Label Service', description_ar: `خل ملصقاتك تعكس أمانك واحترافيتك.

إحنا نصمملك ملصقات CLP المتوافقة مع قوانين الاتحاد الأوروبي، لعطورك، شمعاتك، الدفيوزرات، والبخاخات — عشان تضمن إن منتجاتك تلتزم بلوائح التحذير والسلامة الأوروبية.

شنو يشمل:

✅ ملصق CLP جاهز بصيغة PDF مع عبارات التحذير المطلوبة

✅ رموز تحذيرية، كلمات تنبيه، وتصريح بالمكونات

✅ تعليمات السلامة للعين والجلد + تحذيرات بيئية

✅ مناسب لكل المنتجات العطرية المباعة في الاتحاد الأوروبي

🎯 مثالي لـ:

• ماركات العطور المنزلية (الشموع، الدفيوزرات، بخاخات الغرف)

• صانعين العطور اللي يصدّرون لأوروبا

• أصحاب البراندات الخاصة ومصانع الـOEM

🌟 ليش تحتاجها:

• إلزامية للبيع في سوق الاتحاد الأوروبي

• تقلل من مخاطر المشاكل القانونية أو رفض الشحنات

• تعزز ثقة الزبون من خلال ملصق شفاف وواضح`, description_en: `Make your labels reflect your safety and professionalism. We design CLP-compliant labels according to EU regulations for your perfumes, candles, diffusers, and sprays — ensuring your products meet European warning and safety requirements. Includes a CLP label in PDF format with required warning statements, hazard pictograms, signal words, ingredient declarations, safety instructions for eyes and skin, and environmental warnings — perfect for home fragrance brands exporting to Europe.`, price: 20, compare_at_price: null, category_slug: 'services', tags: 'clp, eu label, compliance', concentration: null, volume: 'document', stock: 999, images: '["service-eu-label.webp"]', featured: 0 },
]

interface VariantSeed {
  product_sku: string
  name_ar: string
  name_en: string
  price: number
  stock: number
  sku: string
}

const VARIANTS: VariantSeed[] = (() => {
  function make(sku: string, basePrice: number, sz: string, maxSize: number, skuPrefix: string, startStock = 50): VariantSeed[] {
    const sizes = [1, 3, 5, 10].filter((n) => n <= maxSize)
    const discount = sz === 'SIUF' ? 0 : 1
    return sizes.map((n) => ({
      product_sku: sku,
      name_ar: `${n} قطعة`,
      name_en: `${n} piece${n > 1 ? 's' : ''}`,
      price: discount ? Math.round(basePrice * n * (0.85 + n * 0.03)) : { 1: 12, 3: 30, 5: 49, 10: 90 }[n]!,
      stock: n === 1 ? startStock : startStock,
      sku: `${skuPrefix}-${n}`,
    }))
  }
  return [
    ...make('BAK-SIUFEE', 12, 'SIUF', 10, 'SIUF', 0),
    ...make('BAK-GEESHAR', 7, '', 10, 'GEES'),
    ...make('BAK-INDIAN-MOOREY', 15, '', 10, 'INDM'),
    ...make('CHAAR-ROYAL', 25, '', 10, 'CHAAR-R'),
    ...make('BAK-THAI-TRAT', 25, '', 10, 'THAIT'),
    ...make('BAK-SANDAL', 20, '', 10, 'SAND'),
    ...make('BAK-VIET-WOOD', 20, '', 10, 'VIETW'),
    ...make('BAK-MOOREY-DIGGA', 12, '', 10, 'MOORD'),
    ...make('BAK-CHAAR-GARO', 15, '', 10, 'CHG'),
    ...make('BAK-BALI-MORI', 15, '', 10, 'BALI'),
    ...make('BAK-JORAH-ROYAL', 35, '', 10, 'JORR'),
    ...make('BAK-VIET-CHIPS', 7, '', 10, 'VIETC'),
    ...make('BAK-JHURAH', 9, '', 10, 'JHUR'),
    ...make('BAK-BLACK-CAMPHOR', 20, '', 10, 'BCAM'),
    ...make('BAK-ORIENTAL-SWEET', 9, '', 10, 'OSWT'),
    ...make('BAK-ORIENTAL-FLOWER', 9, '', 10, 'OFLW'),
    ...make('BAK-FRAGRANCE', 10, '', 10, 'FRAG'),
    ...make('BAK-ROYAL', 25, '', 10, 'ROYA'),
    ...make('BAK-SHABAB', 10, '', 10, 'SHAB'),
    ...make('BAK-DAWOODI', 25, '', 10, 'DAWO'),
    ...make('BAK-EMARATI-MERFOUGA', 8, '', 10, 'EMAR'),
    ...make('BAK-MIHBARI-SOMALI', 20, '', 10, 'MIHB'),
    ...make('BAK-ISLAND', 15, '', 10, 'ISLA'),
    ...make('BAK-ROYAL-INCENCE', 12, '', 10, 'ROYI'),
    ...make('BAK-KASHMIRI', 30, '', 10, 'KASH'),
    ...make('BAK-ASELY', 10, '', 10, 'ASEL'),
    ...make('BAK-SNOWFLAKE', 40, '', 10, 'SNOW'),
    ...make('BAK-CHOCOLATE', 10, '', 10, 'CHOC'),
  ]
})()

const OIL_VARIANTS: VariantSeed[] = (() => {
  // Size options for perfume oil products, generated by the shared policy in
  // variant-policy.ts (SKU convention and stock included).
  return PRODUCTS.filter((p) => p.category_slug === 'perfume-oils').flatMap((p) =>
    oilVariantRows(p).map((v) => ({
      product_sku: p.sku,
      name_ar: v.name_ar,
      name_en: v.name_en,
      price: v.price,
      stock: v.stock,
      sku: v.sku,
    })),
  )
})()

export function seedDatabase(): void {
  const db = getDb()
  const count = db.prepare('SELECT COUNT(*) as count FROM products').get() as { count: number }
  if (count.count > 0) {
    console.warn('DB already seeded, skipping.')
    return
  }

  const insertCategory = db.prepare('INSERT INTO categories (name_ar, name_en, slug) VALUES (?, ?, ?)')
  const insertProduct = db.prepare(`INSERT INTO products (sku, name_ar, name_en, description_ar, description_en, price, compare_at_price, category_id, tags, concentration, volume, stock, images, slug, featured) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const insertVariant = db.prepare('INSERT INTO product_variants (product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?)')
  const getCategoryId = db.prepare('SELECT id FROM categories WHERE slug = ?')
  const getProductId = db.prepare('SELECT id FROM products WHERE sku = ?')

  const tx = db.transaction(() => {
    for (const cat of CATEGORIES) {
      insertCategory.run(cat.name_ar, cat.name_en, cat.slug)
    }

    const usedSlugs = new Set<string>()
    for (const p of PRODUCTS) {
      const cat = getCategoryId.get(p.category_slug) as { id: number } | undefined
      if (!cat) throw new Error(`Category slug '${p.category_slug}' not found for product ${p.sku}`)
      let slug = slugify(p.name_en)
      if (usedSlugs.has(slug)) slug += '-' + p.sku.toLowerCase()
      usedSlugs.add(slug)
      insertProduct.run(p.sku, p.name_ar, p.name_en, p.description_ar, p.description_en, p.price, p.compare_at_price, cat.id, p.tags, p.concentration, p.volume, p.stock, p.images, slug, p.featured)
    }

    for (const v of [...VARIANTS, ...OIL_VARIANTS]) {
      const prod = getProductId.get(v.product_sku) as { id: number }
      if (prod) {
        insertVariant.run(prod.id, v.name_ar, v.name_en, v.price, v.stock, v.sku)
      }
    }
  })

  tx()
  console.warn(`Seeded ${CATEGORIES.length} categories, ${PRODUCTS.length} products, ${VARIANTS.length + OIL_VARIANTS.length} variants.`)

  const adminEmail = process.env.ADMIN_EMAIL
  const adminPassword = process.env.ADMIN_PASSWORD
  if (!adminEmail || !adminPassword) {
    console.warn('ADMIN_EMAIL or ADMIN_PASSWORD not set. Skipping admin user seed.')
    return
  }
  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail)
  if (!existingAdmin) {
    const hash = bcrypt.hashSync(adminPassword, 10)
    db.prepare('INSERT INTO users (email, password_hash, name_ar, name_en, role) VALUES (?, ?, ?, ?, ?)').run(adminEmail, hash, 'البحر للعطور', 'Al Bahar Perfumes', 'admin')
    console.warn('Admin user seeded.')
  }
}
