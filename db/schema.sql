-- =============================================================
-- experiment-app — 数据库初始化脚本（v0.2.0 demo）
-- =============================================================
-- 设计原则（AGENTS.md 数据分层）：
-- * 被试数据隔离：所有 PII-风险数据放 subject_data schema
-- *匿名化：DB 里只存 subject_id（UUID），不存姓名/邮箱/IP
-- * 可追溯：所有 AI 调用落库（时间/输入摘要/输出/模型/被试关联）
-- * 可复现：实验元数据 + prompt模板全留底
-- *状态字段：responses 加 status跟踪调用生命周期
-- * hermes_skill：每个实验关联 Hermes skill（便于多 skill路由）
-- =============================================================

-- 被试数据专用 schema（隔离，便于单独备份/导出/销毁）
CREATE SCHEMA IF NOT EXISTS subject_data;

-- -------------------------------------------------------------
-- 表1: experiments —— 实验元数据（研究者设计）
-- demo 期只放 "open-ended" 一种题型，后续可扩展 likert / multi-choice
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subject_data.experiments (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 name TEXT NOT NULL UNIQUE,
 description TEXT,
 --题型：open-ended / likert / multi-choice（demo 只用 open-ended）
 kind TEXT NOT NULL DEFAULT 'open-ended'
 CHECK (kind IN ('open-ended', 'likert', 'multi-choice')),
 --提示词模板 —— 把被试的作答用 {response} 占位插入
 prompt_template TEXT NOT NULL,
 --关联的 Hermes skill（demo 期固定 psych-experiment）
 hermes_skill TEXT NOT NULL DEFAULT 'psych-experiment',
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 表2: subjects —— 被试（匿名，UUID标识）
-- demo 期不需要知情同意表单（v0.2.0 demo演示用），
--后续 v0.3.0 加 consent_at / consent_version
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subject_data.subjects (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 --匿名 ID：前端 localStorage 里也存一份，便于历史拉取
 anonymous_id TEXT NOT NULL UNIQUE,
 -- 可选：年龄/性别等聚合统计字段（demo暂不采集）
 demographics JSONB,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 表3: responses —— 被试作答（一道题 = 一条记录）
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subject_data.responses (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 experiment_id UUID NOT NULL REFERENCES subject_data.experiments(id) ON DELETE CASCADE,
 subject_id UUID NOT NULL REFERENCES subject_data.subjects(id) ON DELETE CASCADE,
 -- 被试的原始作答（文本）
 content TEXT NOT NULL,
 --状态：pending → submitted → ai-responded → failed
 status TEXT NOT NULL DEFAULT 'pending'
 CHECK (status IN ('pending', 'submitted', 'ai-responded', 'failed')),
 -- AI 的回复（response阶段写回）
 ai_reply TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_responses_experiment
 ON subject_data.responses(experiment_id);
CREATE INDEX IF NOT EXISTS idx_responses_subject
 ON subject_data.responses(subject_id);
CREATE INDEX IF NOT EXISTS idx_responses_created
 ON subject_data.responses(created_at DESC);

-- -------------------------------------------------------------
-- 表4: ai_calls —— AI 调用审计（每次 hermes 调用一条记录）
-- 用于：可追溯 /行为分析 /后续模型替换对比
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subject_data.ai_calls (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 response_id UUID NOT NULL REFERENCES subject_data.responses(id) ON DELETE CASCADE,
 -- Hermes session ID（便于在 Hermes侧定位原始会话）
 hermes_session_id TEXT,
 --使用的模型（如 qwen3:8b / gpt-4o / claude-sonnet-4-5）
 model TEXT,
 --发送给 hermes 的 prompt（截断存，避免超长）
 prompt_excerpt TEXT,
 -- hermes 的输出（截断存）
 output_excerpt TEXT,
 -- 调用耗时（毫秒）
 latency_ms INTEGER,
 --错误信息（如果有）
 error TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_calls_response
 ON subject_data.ai_calls(response_id);

-- -------------------------------------------------------------
-- updated_at 自动维护 trigger
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION subject_data.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
 NEW.updated_at = NOW();
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_experiments_updated ON subject_data.experiments;
CREATE TRIGGER trg_experiments_updated
 BEFORE UPDATE ON subject_data.experiments
 FOR EACH ROW EXECUTE FUNCTION subject_data.set_updated_at();

DROP TRIGGER IF EXISTS trg_responses_updated ON subject_data.responses;
CREATE TRIGGER trg_responses_updated
 BEFORE UPDATE ON subject_data.responses
 FOR EACH ROW EXECUTE FUNCTION subject_data.set_updated_at();

-- -------------------------------------------------------------
-- demo种子数据 —— 一条 "开放式问卷" 实验
-- 让 demo 起容器后就能跑通完整闭环
-- -------------------------------------------------------------
INSERT INTO subject_data.experiments (name, description, kind, prompt_template, hermes_skill)
VALUES (
 'demo-open-ended',
 'v0.2.0 demo：开放式问卷。被试自由作答，Hermes 用 psych-experiment skill给予共情反馈。',
 'open-ended',
 E'#角色\n你是研究助手，负责对被试的开放式作答给出共情、鼓励性的简短反馈（不超过200 字）。\n\n# 被试作答\n{response}\n\n# 输出\n- 不要复述被试的话\n- 不要给诊断或治疗建议\n- 用中文，语气温暖',
 'psych-experiment'
)
ON CONFLICT (name) DO NOTHING;
