import { useState } from 'react'
import type { SkillKind, SkillOutcome } from '../../services/skills'

/** 规范 §6 状态语义：绿 >=80 / 黄 60-79 / 红 <60 */
function tone(v: number) {
  return v >= 80 ? 'is-green' : v >= 60 ? 'is-yellow' : 'is-red'
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const v = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div className="score">
      <div className="score-head">
        <span className="score-label">{label}</span>
        <span className={'score-num ' + tone(v)}>{v}</span>
      </div>
      <div className="score-track"><span className={'score-fill ' + tone(v)} style={{ width: v + '%' }} /></div>
    </div>
  )
}

function KV({ k, v }: { k: string; v: string }) {
  return <div className="kv"><span className="kv-key">{k}</span><span>{v}</span></div>
}

function QCard({ q }: { q: any }) {
  const level = q.difficulty === 'hard' ? 'is-red' : q.difficulty === 'easy' ? 'is-green' : 'is-yellow'
  return (
    <div className="result-card">
      <div className="row" style={{ marginBottom: 6 }}>
        {q.difficulty && <span className={'tag ' + level}>{q.difficulty}</span>}
        {q.type && <span className="tag">{q.type}</span>}
        {typeof q.accuracy === 'number' && <span className={'tag ' + tone(q.accuracy)}>得分 {q.accuracy}</span>}
      </div>
      <div className="result-text">{q.question}</div>
      {q.feedback && <div className="muted" style={{ marginTop: 4 }}>{q.feedback}</div>}
      {Array.isArray(q.key_points) && q.key_points.length > 0 && (
        <div className="muted" style={{ marginTop: 4 }}>要点：{q.key_points.join(' · ')}</div>
      )}
    </div>
  )
}

/** 未知结构的兜底渲染：原语进 kv，对象进卡片，字符串数组进要点 */
function GenericReport({ report }: { report: any }) {
  if (report === null || report === undefined) return null
  if (typeof report !== 'object') return <div className="result-text">{String(report)}</div>
  const entries = Object.entries(report)
  return (
    <>
      {entries.map(([k, v]) => {
        if (v === null || v === undefined || v === '') return null
        if (typeof v !== 'object') return <KV key={k} k={k} v={String(v)} />
        if (Array.isArray(v)) {
          if (v.length === 0) return null
          if (v.every(x => typeof x !== 'object')) {
            return (
              <div key={k} className="result-card">
                <div className="result-label">{k}</div>
                {v.map((x, i) => <div key={i} className="result-text">· {String(x)}</div>)}
              </div>
            )
          }
          return (
            <div key={k} className="result-card">
              <div className="result-label">{k}</div>
              {v.map((x, i) => <QCard key={i} q={x} />)}
            </div>
          )
        }
        return (
          <div key={k} className="result-card">
            <div className="result-label">{k}</div>
            <GenericReport report={v} />
          </div>
        )
      })}
    </>
  )
}

function ResumeResult({ report }: { report: any }) {
  return (
    <>
      {typeof report.score === 'number' && <ScoreBar label="综合评分" value={report.score} />}
      {typeof report.completeness?.score === 'number' && <ScoreBar label="完整度" value={report.completeness.score} />}
      {typeof report.format?.score === 'number' && <ScoreBar label="格式规范" value={report.format.score} />}
      {Array.isArray(report.completeness?.missing) && report.completeness.missing.length > 0 && (
        <div className="result-card">
          <div className="result-label">缺失项</div>
          {report.completeness.missing.map((m: string, i: number) => <div key={i} className="result-text">· {m}</div>)}
        </div>
      )}
      {report.duplicate_check && (
        <div className="result-card">
          <div className="result-label">查重</div>
          <KV k="是否模板" v={report.duplicate_check.is_template ? '疑似模板简历' : '非模板'} />
          {typeof report.duplicate_check.similarity === 'number' && (
            <KV k="相似度" v={(report.duplicate_check.similarity * 100).toFixed(1) + '%'} />
          )}
          {Array.isArray(report.duplicate_check.similar_to) && report.duplicate_check.similar_to.length > 0 && (
            <KV k="相似来源" v={report.duplicate_check.similar_to.join('、')} />
          )}
        </div>
      )}
      {Array.isArray(report.ai_suggestions) && report.ai_suggestions.length > 0 && (
        <div className="result-card">
          <div className="result-label">修改建议</div>
          {report.ai_suggestions.map((s: string, i: number) => <div key={i} className="result-text">· {s}</div>)}
        </div>
      )}
      <GenericReport report={Object.fromEntries(Object.entries(report).filter(([k]) =>
        !['score', 'completeness', 'format', 'duplicate_check', 'ai_suggestions', 'report_id'].includes(k)))} />
    </>
  )
}

function AudioResult({ report }: { report: any }) {
  const perQuestion = report.questions || report.items || []
  return (
    <>
      {typeof report.overall_score === 'number' && <ScoreBar label="整体得分" value={report.overall_score} />}
      {report.summary && <div className="result-card"><div className="result-label">总体评价</div><div className="result-text">{report.summary}</div></div>}
      {Array.isArray(perQuestion) && perQuestion.length > 0 && (
        <div className="result-card">
          <div className="result-label">逐题拆解（{perQuestion.length} 题）</div>
          {perQuestion.map((q: any, i: number) => <QCard key={i} q={q} />)}
        </div>
      )}
      {(report.transcript || report.role_transcript) && (
        <details className="result-card">
          <summary className="result-label">转写文本</summary>
          <div className="result-text" style={{ whiteSpace: 'pre-wrap' }}>{report.transcript || report.role_transcript}</div>
        </details>
      )}
    </>
  )
}

function QuestionsResult({ report }: { report: any }) {
  const list = Array.isArray(report.questions) ? report.questions : Array.isArray(report) ? report : []
  return (
    <>
      <div className="result-card">
        <div className="result-label">共生成 {list.length} 道题</div>
      </div>
      {list.map((q: any, i: number) => <QCard key={i} q={q} />)}
      {list.length === 0 && <div className="muted">后端没有返回题目数组（questions）。</div>}
    </>
  )
}

function LetterResult({ report, text }: { report: any; text: string }) {
  const [copied, setCopied] = useState(false)
  const letter = report?.content || report?.letter || text
  const copy = async () => {
    try { await navigator.clipboard.writeText(String(letter)); setCopied(true); window.setTimeout(() => setCopied(false), 1500) } catch { setCopied(false) }
  }
  return (
    <div className="result-card">
      <div className="spread" style={{ marginBottom: 8 }}>
        <span className="result-label">求职信正文</span>
        <button type="button" className="tag is-blue" style={{ cursor: 'pointer' }} onClick={copy}>{copied ? '已复制' : '复制全文'}</button>
      </div>
      <div className="letter-box">{String(letter)}</div>
    </div>
  )
}

function SalaryResult({ report }: { report: any }) {
  return (
    <>
      {Array.isArray(report.levels) ? (
        <div className="result-card">
          <div className="result-label">分位薪资</div>
          {report.levels.map((l: any, i: number) => (
            <div key={i} className="salary-row">
              <span className="salary-key">{l.name || l.level || l.percentile}</span>
              <span className="salary-val">{l.value || l.range || l.salary}</span>
            </div>
          ))}
        </div>
      ) : null}
      <GenericReport report={Object.fromEntries(Object.entries(report || {}).filter(([k]) => k !== 'levels'))} />
    </>
  )
}

function CareerResult({ report, text }: { report: any; text: string }) {
  const phases = report?.phases || report?.stages || []
  return (
    <>
      {Array.isArray(phases) && phases.length > 0 ? (
        <div className="result-card">
          <div className="result-label">阶段路径</div>
          {phases.map((p: any, i: number) => (
            <div key={i} className="result-step">
              <span className="result-step-idx">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <div className="result-text">{p.name || p.title || p.stage}</div>
                {(p.goal || p.desc || p.description) && <div className="muted">{p.goal || p.desc || p.description}</div>}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <GenericReport report={report} />
      {!report && text ? <div className="result-text" style={{ whiteSpace: 'pre-wrap' }}>{text}</div> : null}
    </>
  )
}

function Steps({ steps }: { steps: string[] }) {
  if (steps.length === 0) return null
  return (
    <details className="result-steps">
      <summary className="muted">请求流水（{steps.length} 步）</summary>
      {steps.map((s, i) => <div key={i} className="flow-item"><span className="flow-idx">{String(i + 1).padStart(2, '0')}</span><span>{s}</span></div>)}
    </details>
  )
}

export function SkillEmpty({ hint }: { hint: string }) {
  return <div className="result-empty">{hint}</div>
}

export function SkillResult({ kind, outcome }: { kind: SkillKind; outcome: SkillOutcome }) {
  if (!outcome.ok) {
    return (
      <>
        <div className="result-error">
          <div className="result-error-head">请求失败</div>
          <div className="result-text">{outcome.error?.detail}</div>
          <div className="muted" style={{ marginTop: 6 }}>{outcome.error?.hint}</div>
        </div>
        {outcome.uploads.file && (
          <div className="result-card">
            <div className="result-label">上传步骤已成功（真实响应）</div>
            <KV k="file_path" v={String(outcome.uploads.file.file_path || '')} />
            {outcome.uploads.file.resume_id !== undefined && <KV k="resume_id" v={String(outcome.uploads.file.resume_id)} />}
            {outcome.uploads.file.parsed_length !== undefined && <KV k="解析字数" v={String(outcome.uploads.file.parsed_length)} />}
          </div>
        )}
        <Steps steps={outcome.steps} />
      </>
    )
  }
  const report = outcome.report
  return (
    <>
      <div className="result-meta">
        <span className="tag is-green">接口返回成功</span>
        <span className="muted">耗时 {outcome.elapsed}ms</span>
        {outcome.uploads.file && <span className="muted">已上传 {String(outcome.uploads.file.file_path || '')}</span>}
      </div>
      {kind === 'resume' && <ResumeResult report={report || {}} />}
      {kind === 'audio' && <AudioResult report={report || {}} />}
      {kind === 'question' && <QuestionsResult report={report || {}} />}
      {kind === 'letter' && <LetterResult report={report} text={outcome.text} />}
      {kind === 'salary' && <SalaryResult report={report || {}} />}
      {kind === 'career' && <CareerResult report={report} text={outcome.text} />}
      {(kind === 'resume' || kind === 'audio' || kind === 'question') && outcome.text && !report && (
        <div className="result-text" style={{ whiteSpace: 'pre-wrap' }}>{outcome.text}</div>
      )}
      {!outcome.text && !report && (
        <div className="result-text" style={{ color: 'var(--warn, #B45309)' }}>
          接口返回成功，但既没有正文也没有报告。常见原因是意图路由没有落到这个技能上（后端 detect_intent 判定成了 chat），或模型调用失败但异常被吞掉；可以点开下面「请求流水」看后端实际回了什么。
        </div>
      )}
      {!report && (kind === 'letter' || kind === 'career') && outcome.text && (
        <div className="result-text" style={{ whiteSpace: 'pre-wrap' }}>{outcome.text}</div>
      )}
      <Steps steps={outcome.steps} />
    </>
  )
}
