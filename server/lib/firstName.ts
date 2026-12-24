// Shoppers see a reviewer's first name only. Anything that could be a family name is
// left out, so the rule is one word, plus the Arabic first names that take two.
const pairs = (first: string, second: string) => first.split(/\s+/).flatMap(a => second.split(/\s+/).map(b => fold(`${a} ${b}`)))
const compounds = new Set([
  ...pairs('عبد', `الله الرحمن الرحيم الملك القدوس السلام المؤمن المهيمن العزيز الجبار الخالق البارئ المصور الغفار القهار الوهاب
    الرزاق الفتاح العليم القابض الباسط الرافع المعز السميع البصير الحكيم العدل اللطيف الخبير الحليم العظيم الغفور الشكور العلي الكبير
    الحفيظ الحسيب الجليل الكريم الرقيب المجيب الواسع الودود المجيد الباعث الشهيد الحق الوكيل القوي المتين الولي الحميد المحيي الحي
    القيوم الواجد الماجد الواحد الأحد الصمد القادر المقتدر المقدم الأول الآخر الظاهر الباطن المتعال البر التواب المنعم العفو الرؤوف
    الغني المغني النافع النور الهادي البديع الباقي الوارث الرشيد الصبور الإله الناصر الستار المحسن المطلب النبي الرسول`),
  ...pairs('هبة ضيف عطا فتح نصر جار خلف سعد رزق حبيب آية جاد فضل خير منة لطف دخيل أمة', 'الله'),
  ...pairs('نور صلاح علاء شمس بهاء عماد جمال سيف زين حسام كمال عز تاج محيي محي', 'الدين'),
  ...pairs('نور', 'الهدى'), ...pairs('أبو', 'بكر'), ...pairs('أم', 'كلثوم'),
])
// A title can stand before a family name alone, and "father of" is not a name by itself.
const unusable = new Set(`guest dr mr mrs ms miss eng prof sir sheikh shaikh al el bin bint ibn الشيخ الشيخة شيخ الحاج الحاجة دكتور دكتورة الدكتور الدكتورة مهندس مهندسة المهندس المهندسة
  أستاذ أستاذة الأستاذ الأستاذة السيد السيدة أبو أبا أبي بو أم ابن بن بنت آل`.split(/\s+/).map(fold))

// Compare spellings without vowel marks, tatweel, hamza seats or letter case.
function fold(text: string) {
  return text.normalize('NFD').replace(/[\p{M}\u0640'’]/gu, '').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase()
}

/** The first name in an account name, or null when it holds no usable name. */
export function firstName(account: string | null): string | null {
  // Compatibility forms include full-width commas and joined Arabic letters.
  const name = (account ?? '').normalize('NFKC')
  // Accept only what a plain name needs. A comma of any kind can put the family name first, and an address is not a name.
  if (/[^\p{Lu}\p{Ll}\p{Lo}\p{M}\p{DI}\p{Pd}\s\u0640.'’]/u.test(name)) return null
  // Hyphens, invisible characters, an inner capital or a change of script can also join two names.
  // So can a missing space after ة or ى, which only end a word.
  const words = name.replace(/(\p{Ll}\p{M}*)(?=['’]*\p{Lu})|(\p{Lu})(?=\p{Lu}\p{Ll})|([ةى]\p{M}*)(?=\p{L})/gu, '$& ')
    .split(/[^\p{L}\p{M}\u0640'’]+|\p{DI}+|(?<=\p{sc=Arabic}\p{M}*)(?=\p{sc=Latin})|(?<=\p{sc=Latin}\p{M}*)(?=\p{sc=Arabic})/u)
    .filter(word => /\p{L}/u.test(word))
  const [first = '', second = ''] = words.map(fold)
  if (compounds.has(`${first} ${second}`)) return words.slice(0, 2).join(' ')
  // One letter is an initial or a title such as "د.". Checkout stores "ضيف" for a guest who gave no name.
  if ([...first].length < 2 || unusable.has(first) || (first === 'ضيف' && words.length === 1)) return null
  return words[0]
}
