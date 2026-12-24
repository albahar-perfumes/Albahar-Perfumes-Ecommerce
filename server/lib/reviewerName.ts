// Titles, "father of", "mother of" and a detached article are not first names.
const notFirst = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'eng', 'prof', 'al', 'el', 'دكتور', 'دكتوره', 'مهندس', 'مهندسه', 'ابو', 'ام', 'ال'])
const plain = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '').replace('ة', 'ه').toLowerCase()
// One script, with nothing else but spaces, hyphens and apostrophes.
const latin = /^(?:(?=\p{sc=Latin})[\p{Lu}\p{Ll}]|[\p{M} '’-])+$/u
const arabic = /^(?:(?=\p{sc=Arabic})\p{Lo}|[\p{M} '’-])+$/u

/** "Faisal M." for a clear account name, or null. The full name must never leave the server. */
export function reviewerName(account: string): string | null {
  const name = account.normalize('NFC')
  // Look-alike spaces and commas change under NFKC. Invisible characters can join two names.
  if (name !== account.normalize('NFKC') || /\p{DI}/u.test(name) || !(latin.test(name) || arabic.test(name))) return null
  const words = name.split(' ').filter(Boolean)
  // عبد is half of a first name, so the next word belongs to it.
  const size = words.length && plain(words[0]) === 'عبد' ? 2 : 1
  if (words.length <= size || notFirst.has(plain(words[0]))) return null
  const first = words.slice(0, size).map(word => name === name.toUpperCase() ? word.toLowerCase() : word)
  // These words are shown in full, so a hyphen or an inner capital could reveal a joined family name.
  if (!first.every(word => /^\p{L}\p{M}*(?:[\p{Ll}\p{Lo}]\p{M}*)+$/u.test(word))) return null
  const initial = words[words.length - 1].replace(/^(?:al-|ال-?(?=\p{L}{2}))/iu, '').replace(/^[Aa]l(?=\p{Lu})/u, '').match(/\p{L}/u)
  return initial && `${first.join(' ').replace(/^\p{L}/u, letter => letter.toUpperCase())} ${initial[0].toUpperCase()}.`
}
