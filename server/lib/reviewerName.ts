// Compare Arabic words without vowel marks or hamza seats, and any word without letter case.
const plain = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '').replace(/ة$/u, 'ه').toLowerCase()
// Titles, "father of", "mother of" and a detached article are not first names. شيخة and سيد without ال are.
const notFirst = new Set(`dr mr mrs ms miss eng prof sir sheikh shaikh al el ال ابو ام دكتور دكتوره الدكتور الدكتوره
  مهندس مهندسه المهندس المهندسه استاذ استاذه الاستاذ الاستاذه شيخ الشيخ الشيخه السيد السيده`.split(/\s+/))
// Without this, "Smith Jr" would show the family name as a first name.
const suffix = new Set('jr jnr junior sr snr senior ii iii iv vi vii viii md phd mba msc bsc esq جونيور الابن'.split(' '))
// Letters of one script. NFC already joins Latin accents to their letters, and Arabic keeps its vowel marks.
const latin = /^(?:(?=\p{sc=Latin})[\p{Lu}\p{Ll}]['’-]?)+$/u
const arabic = /^(?:(?=\p{sc=Arabic})\p{Lo}[\u064b-\u0655\u0670]*['’-]?)+$/u

/** "Faisal M." for a clear account name, or null. The full name must never leave the server. */
export function reviewerName(account: string): string | null {
  const name = account.normalize('NFC')
  // Look-alike spaces and commas change under NFKC. Invisible characters can join two names.
  if (name !== account.normalize('NFKC') || /\p{DI}/u.test(name)) return null
  const words = name.split(' ').filter(Boolean)
  if (!words.every(word => latin.test(word)) && !words.every(word => arabic.test(word))) return null
  while (words.length && suffix.has(plain(words[words.length - 1]))) words.pop()
  // عبد is half of a first name, so the next word belongs to it.
  const size = words.length && plain(words[0]) === 'عبد' ? 2 : 1
  if (words.length <= size || notFirst.has(plain(words[0]))) return null
  const first = words.slice(0, size).map(word => name === name.toUpperCase() ? word.toLowerCase() : word)
  // These words are shown in full, so a hyphen or an inner capital could reveal a joined family name.
  if (!first.every(word => /^\p{L}\p{M}*(?:[\p{Ll}\p{Lo}]\p{M}*)+$/u.test(word))) return null
  const family = words[words.length - 1].replace(/[\u064b-\u0655\u0670]/gu, '')
    .replace(/^(?:al-|ال-?)/iu, '').replace(/^[Aa]l(?=\p{Lu})/u, '').match(/\p{L}/gu)
  // With one letter, the initial would be the whole family name.
  if (!family || family.length < 2) return null
  return `${first.join(' ').replace(/^\p{L}/u, letter => letter.toUpperCase())} ${family[0].toUpperCase()}.`
}
