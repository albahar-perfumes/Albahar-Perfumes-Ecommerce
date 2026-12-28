/** The messages for a refused new password, in English. The client translates them. */
export const passwordErrors = {
  short: 'Password must be at least 8 characters',
  long: 'Shorten your password. The limit is 72 English letters or 36 Arabic letters.',
}

/**
 * Why a new password is refused. The browser and the server both use this, so they always agree.
 * An emoji such as 😀 counts as one character. bcrypt ignores everything after 72 bytes, so two longer passwords can
 * open the same account.
 */
export function passwordProblem(password: string): keyof typeof passwordErrors | null {
  if ([...password].length < 8) return 'short'
  return new TextEncoder().encode(password).length > 72 ? 'long' : null
}
