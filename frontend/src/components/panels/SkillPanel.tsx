import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Button } from 'antd'
import type { SkillKind, SkillOutcome, SkillPayload } from '../../services/skills'
import { SkillResult, SkillEmpty } from './SkillResult'

export type { SkillKind, SkillPayload }

interface Props {
  kind: SkillKind
  title: string
  desc: string
  action?: string
  children: ReactNode
  onSubmit?: (payload: SkillPayload, onStep: (s: string) => void) => Promise<SkillOutcome>
}

/**
 * 规范 §6 的统一骨架：H1 26px/700 + 13px 说明 + 右侧蓝色主操作 + 白底卡片区。
 * onSubmit 现在真的打后端（services/skills.ts：上传 → POST /api/chat SSE），结果交给 SkillResult 结构化渲染。
 */
export default function SkillPanel({ kind, title, desc, action = '提交', children, onSubmit }: Props) {
  const [outcome, setOutcome] = useState<SkillOutcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!onSubmit) return
    const data = new FormData(e.currentTarget)
    const fields: Record<string, string> = {}
    const files: Record<string, File> = {}
    data.forEach((value, key) => {
      if (value instanceof File) {
        if (value.name) files[key] = value
      } else {
        fields[key] = String(value)
      }
    })
    setSubmitted(true)
    setBusy(true)
    setOutcome(null)
    setStep('准备请求…')
    try {
      setOutcome(await onSubmit({ fields, files }, setStep))
    } catch (err) {
      setOutcome({
        ok: false, steps: [], uploads: {}, text: '', report: null, elapsed: 0,
        error: { detail: String((err as Error)?.message || err), hint: '前端未捕获的异常，请把浏览器控制台报错反馈给管理员。' },
      })
    } finally {
      setBusy(false)
      setStep('')
    }
  }

  return (
    <form className="panel" onSubmit={handleSubmit}>
      <header className="panel-head">
        <div>
          <h1 className="panel-h1">{title}</h1>
          <p className="panel-desc">{desc}</p>
        </div>
        <Button type="primary" htmlType="submit" loading={busy}>{action}</Button>
      </header>

      <div className="panel-body">
        <div className="card">{children}</div>
        {busy && (
          <div className="card skill-result">
            <div className="result-label">执行中</div>
            <div className="muted">{step || '等待后端响应…'}</div>
          </div>
        )}
        {!busy && outcome && (
          <div className="card skill-result">
            <SkillResult kind={kind} outcome={outcome} />
          </div>
        )}
        {!busy && !outcome && !submitted && (
          <div className="card skill-result">
            <SkillEmpty hint="填写上方参数后点击右上角按钮，真实接口返回的结果会出现在这里。" />
          </div>
        )}
      </div>
    </form>
  )
}

interface DropProps {
  name: string
  accept: string
  title: string
  hint: string
}

function FileDrop({ name, accept, title, hint }: DropProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [over, setOver] = useState(false)

  const take = (files: FileList | null) => {
    const first = files && files.length ? files[0] : null
    if (!first) return
    const dt = new DataTransfer()
    dt.items.add(first)
    if (inputRef.current) inputRef.current.files = dt.files
    setFileName(first.name)
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        name={name}
        accept={accept}
        style={{ display: 'none' }}
        onChange={e => take(e.target.files)}
      />
      <div
        role="button"
        tabIndex={0}
        className={'skill-drop' + (over ? ' is-over' : '')}
        onClick={() => inputRef.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click() }}
        onDragOver={e => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files) }}
      >
        <div className="skill-drop-title">{fileName || title}</div>
        <div className="skill-drop-hint">{fileName ? '已选择，点击可重新选择' : hint}</div>
      </div>
    </div>
  )
}

/** 六个入口各自的上传区与参数（都是真实可交互控件，提交时进入 FormData） */
export function SkillBody({ kind }: { kind: SkillKind }) {
  if (kind === 'resume') {
    return (
      <div className="skill-body">
        <FileDrop name="file" accept=".pdf,.docx,.doc,.txt,.md" title="上传简历" hint="点击或拖拽 PDF / Word / TXT / MD 文件到此处" />
        <div className="skill-fields">
          <label className="field">
            <span className="field-label">目标岗位</span>
            <input className="inp" name="position" placeholder="例如：后端开发实习生" />
          </label>
        </div>
      </div>
    )
  }

  if (kind === 'audio') {
    return (
      <div className="skill-body">
        <FileDrop name="file" accept=".mp3,.wav,.m4a" title="上传面试录音" hint="点击或拖拽 mp3 / wav / m4a 文件到此处" />
        <div className="skill-fields">
          <label className="field">
            <span className="field-label">面试岗位</span>
            <input className="inp" name="position" placeholder="例如：Java 后端开发" />
          </label>
        </div>
      </div>
    )
  }

  if (kind === 'question') {
    return (
      <div className="skill-body">
        <FileDrop name="file" accept=".pdf,.docx,.doc,.txt,.md" title="上传简历" hint="出题会依据简历内容与知识库" />
        <div className="skill-fields">
          <label className="field">
            <span className="field-label">难度</span>
            <select className="inp" name="difficulty" defaultValue="medium">
              <option value="easy">简单</option>
              <option value="medium">中等</option>
              <option value="hard">困难</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">题目数量</span>
            <select className="inp" name="count" defaultValue="5">
              <option value="5">5 道</option>
              <option value="8">8 道</option>
              <option value="10">10 道</option>
            </select>
          </label>
        </div>
      </div>
    )
  }

  if (kind === 'letter') {
    return (
      <div className="skill-body">
        <FileDrop name="file" accept=".pdf,.docx,.doc,.txt,.md" title="上传简历" hint="求职信会匹配简历中的项目与技能" />
        <div className="skill-fields">
          <label className="field">
            <span className="field-label">目标岗位</span>
            <input className="inp" name="position" placeholder="例如：AI 应用开发工程师" />
          </label>
          <label className="field">
            <span className="field-label">目标公司</span>
            <input className="inp" name="company" placeholder="可选" />
          </label>
        </div>
      </div>
    )
  }

  if (kind === 'salary') {
    return (
      <div className="skill-body">
        <div className="skill-fields">
          <label className="field">
            <span className="field-label">城市</span>
            <input className="inp" name="city" placeholder="例如：杭州" />
          </label>
          <label className="field">
            <span className="field-label">岗位</span>
            <input className="inp" name="position" placeholder="例如：前端开发" />
          </label>
          <label className="field">
            <span className="field-label">工作年限</span>
            <input className="inp" name="years" placeholder="例如：应届 / 2 年" />
          </label>
        </div>
      </div>
    )
  }

  return (
    <div className="skill-body">
      <label className="field">
        <span className="field-label">背景描述</span>
        <textarea className="inp" name="background" rows={5} placeholder="专业、实习经历、想去的方向、目前卡点" />
      </label>
      <div className="skill-fields">
        <label className="field">
          <span className="field-label">目标岗位</span>
          <input className="inp" name="position" placeholder="例如：数据分析师" />
        </label>
      </div>
    </div>
  )
}
