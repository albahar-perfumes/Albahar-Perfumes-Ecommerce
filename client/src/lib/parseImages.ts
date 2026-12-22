export function parseImages(raw: string | string[] | null | undefined): string[] {
  if (Array.isArray(raw)) return [...raw]
  if (typeof raw === 'string') {
    try {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) return arr.filter((file): file is string => typeof file === 'string' && !!file.trim())
    } catch { /* fall through to split */ }
    return raw.split(',').map((s) => s.trim()).filter(Boolean)
  }
  return []
}
