import api from './api'

export type SkillKind = 'resume' | 'audio' | 'question' | 'letter' | 'salary' | 'career'

export interface SkillPayload {
  fields: Record<string, string>
  files: Record<string, File>
}

export interface ChatEvent {
  type: string
  agent?: string
  step?: string
  message?: string
  report?: any
}

export interface SkillError {
  detail: string
  hint: string
  status?: number
}

export interface SkillOutcome {
  ok: boolean
  steps: string[]
  uploads: Record<string, any>
  text: string
  report: any
  elapsed: number
  error?: SkillError
}

export class SkillHttpError extends Error {
  status: number
  detail: string
  constructor(status: number, detail: string) {
    super('HTTP ' + status)
    this.name = 'SkillHttpError'
    this.status = status
    this.detail = detail
  }
}

const BASE = () => String(api.defaults.baseURL || '').replace(/\/$/, '')

/** 上传入口：后端只有 POST /api/upload/resume 与 POST /api/upload/audio 两个真实路由 */
async function uploadOnce(kind: 'resume' | 'audio', file: File) {
  const form = new FormData()
  form.append('file', file)
  const res = await api.post(kind === 'audio' ? '/upload/audio' : '/upload/resume', form)
  return res.data as Record<string, any>
}

/** POST /api/chat 是 SSE，逐条回传 routing/progress/result/error */
export async function chatStream(body: Record<string, any>, onEvent: (e: ChatEvent) => void) {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), 180000)
  try {
    const res = await fetch(BASE() + '/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('token') || '') },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new SkillHttpError(res.status, detail || res.statusText)
    }
    const sessionId = res.headers.get('X-Session-Id') || undefined
    if (!res.body) throw new SkillHttpError(res.status, '响应没有可读流')
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    let report: any = null
    let errorMsg = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (const line of decoder.decode(value, { stream: true }).split('\n')) {
        if (!line.startsWith('data:')) continue
        const raw = line.slice(5).trim()
        if (!raw || raw === '[DONE]') continue
        let obj: ChatEvent
        try { obj = JSON.parse(raw) } catch { continue }
        onEvent(obj)
        if (obj.type === 'result') {
          text = obj.message || text
          report = obj.report ?? null
        } else if (obj.type === 'error') {
          errorMsg = obj.message || '后端返回 error 事件'
        }
      }
    }
    return { text, report, sessionId, error: errorMsg }
  } finally {
    window.clearTimeout(timer)
  }
}

function mapStatus(status: number, detail: string): SkillError {
  if (status === 401) return { status, detail: '登录已过期（401 Unauthorized）', hint: '请退出后重新登录再试。' }
  if (status === 500) {
    return { status, detail: '服务端 500：' + (detail.slice(0, 120) || 'Internal Server Error'), hint: '技能执行链路是 POST /api/chat，它在进入 agent 之前先读写 Redis 会话历史；Redis 未启动时该接口必然 500。启动 Redis 后重试即可，前端无需改动。' }
  }
  return { status, detail: '服务端返回 ' + status + '：' + (detail.slice(0, 160) || '无响应体'), hint: '请稍后重试；若持续失败，把状态码与接口名反馈给管理员。' }
}

export function describeError(err: unknown): SkillError {
  if (err instanceof SkillHttpError) return mapStatus(err.status, err.detail)
  const e = err as any
  if (e?.response?.status) {
    const body = typeof e.response.data === 'string' ? e.response.data : JSON.stringify(e.response.data || {})
    const detail = (() => { try { return JSON.parse(body).detail || body } catch { return body } })()
    return mapStatus(e.response.status, String(detail))
  }
  if (e?.name === 'AbortError' || e?.code === 'ECONNABORTED') return { detail: '请求超时（180s）', hint: '模型链路较慢或后端异常，请稍后重试。' }
  return { detail: '网络错误：无法连接后端 ' + BASE(), hint: '确认后端 http://localhost:8001 已启动、登录状态未过期。' }
}

function pick(fields: Record<string, string>, key: string) {
  return (fields[key] || '').trim()
}

const DIFFICULTY: Record<string, string> = { easy: '简单', medium: '中等', hard: '困难' }

/** 一句话需求 + 附件：message 就是 master_agent 的意图入口 */
function buildRequest(kind: SkillKind, payload: SkillPayload, attachments: any[]) {
  const f = payload.fields
  const position = pick(f, 'position')
  const company = pick(f, 'company')
  if (kind === 'resume') {
    return { message: '评估这份简历' + (position ? '，目标岗位：' + position : ''), attachments }
  }
  if (kind === 'audio') {
    return { message: '分析这段面试录音' + (position ? '，面试岗位：' + position : ''), attachments }
  }
  if (kind === 'question') {
    const level = DIFFICULTY[pick(f, 'difficulty') || 'medium']
    return { message: '结合简历生成 ' + (pick(f, 'count') || '5') + ' 道' + level + '难度的面试题' + (position ? '，目标岗位：' + position : ''), attachments }
  }
  if (kind === 'letter') {
    return { message: '写一封求职信，目标岗位：' + position + (company ? '，目标公司：' + company : ''), attachments }
  }
  if (kind === 'salary') {
    return { message: '薪资参考：' + pick(f, 'city') + ' ' + position + ' ' + pick(f, 'years') + ' 年经验', attachments }
  }
  return { message: '职业规划：' + pick(f, 'background') + (position ? '（目标岗位：' + position + '）' : ''), attachments }
}

/** 六个技能的统一执行体：上传（有文件时）→ POST /api/chat → 归一化成 SkillOutcome */
export async function runSkill(kind: SkillKind, payload: SkillPayload, onStep: (s: string) => void): Promise<SkillOutcome> {
  const started = Date.now()
  const steps: string[] = []
  const uploads: Record<string, any> = {}
  const push = (s: string) => { steps.push(s); onStep(s) }
  try {
    const attachments: any[] = []
    const file = payload.files.file
    if (file) {
      const asAudio = kind === 'audio'
      push('上传文件到 ' + (asAudio ? 'POST /api/upload/audio' : 'POST /api/upload/resume') + ' …')
      const up = await uploadOnce(asAudio ? 'audio' : 'resume', file)
      uploads.file = up
      attachments.push({ type: asAudio ? 'audio' : 'resume', file_path: up.file_path, ...(up.resume_id ? { resume_id: up.resume_id } : {}) })
      push('上传完成：' + file.name)
    }
    const meta: Record<string, string> = { type: 'meta' }
    for (const k of ['position', 'company', 'city', 'years', 'background', 'difficulty', 'count']) {
      const v = (payload.fields[k] || '').trim()
      if (v) meta[k] = v
    }
    if (Object.keys(meta).length > 1) attachments.push(meta)
    const req = buildRequest(kind, payload, attachments)
    push('请求 POST /api/chat（SSE）：' + req.message)
    const { text, report, error } = await chatStream(req, e => {
      if (e.type === 'routing' && e.agent) push('路由到 ' + e.agent)
      else if (e.type === 'progress' && e.message) push(e.message)
    })
    if (error) {
      push('后端回了 error 事件')
      return { ok: false, steps, uploads, text: '', report: null, elapsed: Date.now() - started, error: { detail: error, hint: '这是后端在 SSE 里显式回了 error 事件（例如意图识别不可用或 agent 执行失败），不是网络问题。' } }
    }
    push('收到结果')
    return { ok: true, steps, uploads, text, report, elapsed: Date.now() - started }
  } catch (err) {
    return { ok: false, steps, uploads, text: '', report: null, elapsed: Date.now() - started, error: describeError(err) }
  }
}
