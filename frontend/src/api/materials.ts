// project materials CRUD
// 注意：kind 来自 backend 校验表 —— 'text'|'image'|'audio'|'video'|'json'
// 走 lib/apiFetch（统一 fetch + Bearer + 错误抛出）
import { apiFetch } from '@/lib/apiClient'

export type MaterialKind = 'text' | 'image' | 'audio' | 'video' | 'json'

export interface Material {
  id: string
  project_id: string
  kind: MaterialKind
  name: string
  has_content: boolean
  has_file: boolean
  meta: Record<string, unknown>
  created_at: string
}

export interface MaterialDetail {
  material: Material
  content?: string
}

export function listMaterials(projectId: string): Promise<{ materials: Material[] }> {
  return apiFetch<{ materials: Material[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/materials`,
    { method: 'GET' },
  )
}

export function getMaterial(
  projectId: string,
  mid: string,
): Promise<MaterialDetail> {
  return apiFetch<MaterialDetail>(
    `/api/projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(mid)}`,
    { method: 'GET' },
  )
}

/** 上传一个 material —— multipart/form-data: file + name + kind */
export function uploadMaterial(
  projectId: string,
  params: { name: string; kind: MaterialKind; file: File },
): Promise<{ material: Material }> {
  const form = new FormData()
  form.append('file', params.file)
  form.append('name', params.name)
  form.append('kind', params.kind)
  return apiFetch<{ material: Material }>(
    `/api/projects/${encodeURIComponent(projectId)}/materials`,
    { method: 'POST', body: form },
  )
}

export function deleteMaterial(projectId: string, mid: string): Promise<void> {
  return apiFetch<void>(
    `/api/projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(mid)}`,
    { method: 'DELETE' },
  )
}
