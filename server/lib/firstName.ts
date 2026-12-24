// Shoppers see a reviewer's first name only. When a second word could be a family
// name, leave it out: "Abdul" is a safe answer and "Abdul Mutairi" is not.
const titles = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'eng', 'prof', 'د', 'م', 'ا', 'دكتور', 'دكتوره', 'مهندس', 'مهندسه'])
const servant = new Set(['عبد', 'abd', 'abdul', 'abdel', 'abdal', 'abdur', 'abdu'])
const parent = new Set(['ابو', 'ابا', 'ابي', 'بو', 'ام', 'abu', 'abo', 'bu', 'umm', 'um', 'om'])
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
  const name = (account ?? '').normalize('NFC').replace(/\p{Cf}/gu, '').trim()
  // Checkout stores these for a guest who gave no name. An address is not a name either.
  if (/^(?:guest|ضيف)$/iu.test(name) || name.includes('@')) return null
  // Hyphens separate words too, because some accounts join both names with one.
  const words = name.split(/[^\p{L}\p{M}\u0640'’]+/u).filter(word => /\p{L}/u.test(word))
  if (words.length > 1 && titles.has(fold(words[0]))) words.shift()
  if (!words.length) return null
  const [first, second = '', third = ''] = words.map(fold)
  const take = (count: number) => words.slice(0, count).join(' ')
  if (servant.has(first)) return take(attribute(second) ? 2 : article.test(second) && attribute(third) ? 3 : 1)
  if (parent.has(first)) return take(article.test(second) ? 3 : 2)
  if (/^(?:الله|الدين|الهدي|(?:al|el|ed)d(?:in|een|ine))$/.test(second)) return take(2)
  if (article.test(second) && /^d(?:in|een|ine)$/.test(third)) return take(3)
  return take(1)
}
