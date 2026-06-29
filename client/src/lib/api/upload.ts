import { fetchApi } from './core'

export async function uploadImages(files: FileList | File[], signal?: AbortSignal): Promise<string[]> {
  const formData = new FormData()
  for (let i = 0; i < files.length; i++) {
    formData.append('images', files[i])
  }
  return fetchApi<string[]>('/admin/upload', { method: 'POST', body: formData }, signal)
}
