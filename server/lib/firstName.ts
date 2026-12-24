// Shoppers see a reviewer's first name only. When a second word could be a family
// name, leave it out: "Abdul" is a safe answer and "Abdul Mutairi" is not.
const titles = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'eng', 'prof', 'د', 'م', 'ا', 'دكتور', 'دكتوره', 'مهندس', 'مهندسه'])
const servant = new Set(['عبد', 'abd', 'abdul', 'abdel', 'abdal', 'abdur', 'abdu'])
const kunya = new Set(['ابو', 'ابا', 'ابي', 'بو', 'ام'])
const faith = new Set(['نور', 'صلاح', 'علاء', 'شمس', 'بهاء', 'عماد', 'جمال', 'سيف', 'زين', 'حسام', 'كمال', 'عز', 'تاج', 'محيي', 'محي'].map(fold))
const article = /^(?:al|el|ar|ur|ul|as|ad|ed|er|es|az)$/
const divine = new Set(`الله الرحمن الرحيم الملك القدوس السلام المؤمن المهيمن العزيز الجبار الخالق البارئ المصور الغفار القهار الوهاب
  الرزاق الفتاح العليم القابض الباسط الرافع المعز السميع البصير الحكيم العدل اللطيف الخبير الحليم العظيم الغفور الشكور العلي الكبير
  الحفيظ الحسيب الجليل الكريم الرقيب المجيب الواسع الودود المجيد الباعث الشهيد الحق الوكيل القوي المتين الولي الحميد المحيي الحي
  القيوم الواجد الماجد الواحد الاحد الصمد القادر المقتدر المقدم الاول الاخر الظاهر الباطن المتعال البر التواب المنعم العفو الرؤوف
  الغني المغني النافع النور الهادي البديع الباقي الوارث الرشيد الصبور الاله الناصر الستار المحسن المطلب النبي الرسول
  allah lah rahman rahmaan rehman rahim raheem malik quddus salam salaam mumin muhaymin aziz azeez jabbar khaliq khalek bari ghaffar qahhar
  wahab wahhab razzaq razaq razzak fattah alim aleem basit baset rafi samad sami samee samie basir baseer hakim hakeem latif lateef khabir halim haleem
  azim azeem ghafur ghafoor ghafour shakur shakoor ali kabir hafiz hafeez hasib haseeb jalil jaleel karim kareem raqib mujib mojeeb wasi wadud wadood
  majid majeed shahid haqq haq wakil matin wali hamid hameed muhyi hayy hai qayyum qayyoom wahid ahad qadir qader kader muqtadir awwal zahir mutaal
  barr tawwab tawab munim moneim monem afuw rauf raouf ghani mughni nafi nur noor hadi badi baqi warith rashid rasheed sabur sabour ilah nasser nasir sattar
  muhsin mohsen muttalib nabi rasul rasool`.split(/\s+/).map(fold))

// Compare spellings without vowel marks, tatweel, hamza seats or letter case.
function fold(word: string) {
  return word.normalize('NFD').replace(/[\p{M}\u0640'’]/gu, '').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase()
}

function attribute(word: string) {
  return divine.has(word) || divine.has(word.replace(/^(?:al|el|ar|ur|ul|as|ad|az)/, ''))
}

/** The first name in an account name, or null when it holds no usable name. */
export function firstName(account: string | null): string | null {
  // An address is not a name.
  if (!account || account.includes('@')) return null
  // Hyphens, invisible characters and a capital inside a word can also join two names.
  const words = account.normalize('NFC').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .split(/[^\p{L}\p{M}\u0640'’]+|\p{DI}+/u).filter(word => /\p{L}/u.test(word))
  if (words.length > 1 && titles.has(fold(words[0]))) words.shift()
  const [first = '', second = '', third = ''] = words.map(fold)
  // Checkout stores these for a guest who gave no name.
  if (!first || (words.length === 1 && (first === 'guest' || first === 'ضيف'))) return null
  const take = (count: number) => words.slice(0, count).join(' ')
  if (servant.has(first)) {
    const count = attribute(second) ? 2 : article.test(second) && attribute(third) ? 3 : 1
    // In Latin letters "Abdul Rahman" can also be a first and a family name.
    return take(first === 'عبد' || words.length > count ? count : 1)
  }
  // "Father of" and "mother of" are not names on their own.
  if (kunya.has(first)) return (first === 'ابو' && second === 'بكر') || (first === 'ام' && second === 'كلثوم') ? take(2) : null
  return take(second === 'الله' || (second === 'الدين' && faith.has(first)) || (second === 'الهدي' && first === 'نور') ? 2 : 1)
}
