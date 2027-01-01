import bcrypt from 'bcrypt'

let last: Promise<unknown> = Promise.resolve()

/**
 * bcrypt uses Node's four shared threads, and nearly every request needs one to look for a public file.
 * One password at a time leaves the others free when many people sign in.
 */
function queued<T>(job: () => Promise<T>) {
  const result = last.then(job)
  last = result.catch(() => {})
  return result
}

export const hashPassword = (password: string) => queued(() => bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS) || 10))
export const comparePassword = (password: string, hash: string) => queued(() => bcrypt.compare(password, hash))
