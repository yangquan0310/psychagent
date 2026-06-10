/**
 *业务类型定义 ——前后端共享的领域模型
 * v0.2.0 demo范围：open-ended 实验
 */

export type ExperimentKind = 'open-ended' | 'likert' | 'multi-choice'

export interface Experiment {
 id: string
 name: string
 description: string | null
 kind: ExperimentKind
 prompt_template: string
 hermes_skill: string
 is_active: boolean
 created_at: string
 updated_at: string
}

export interface Subject {
 id: string
 anonymous_id: string
 demographics: Record<string, unknown> | null
 created_at: string
}

export type ResponseStatus = 'pending' | 'submitted' | 'ai-responded' | 'failed'

export interface Response {
 id: string
 experiment_id: string
 subject_id: string
 content: string
 status: ResponseStatus
 ai_reply: string | null
 created_at: string
 updated_at: string
}

/**
 *提交作答请求体（POST /api/v1/responses）
 * 用 anonymous_id 而非 subject_id —— gateway 内部 upsert 被试
 */
export interface SubmitResponseBody {
 experiment_id: string
 anonymous_id: string
 content: string
}

/**
 *提交作答响应 ——同步返回 AI 回复
 */
export interface SubmitResponseResult {
 response_id: string
 ai_reply: string | null
 status: ResponseStatus
 model: string | null
 latency_ms: number | null
}

/**
 * Hermes Gateway错误
 */
export interface HermesErrorBody {
 error: string
 message?: string
}
