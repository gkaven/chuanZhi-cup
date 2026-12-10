import { useEffect, useState } from 'react'
import { Drawer, Progress, Spin, Tag } from 'antd'
import api from '../../services/api'

const TYPE_LABEL: Record<string, string> = {
  resume_eval: '简历评估',
  audio_analysis: '录音分析',
  question_gen: '面试题生成',
}

interface Props {
  reportId: number | null
  onClose: () => void
}

/** 规范 §7：报告详情不再走 /report/:id，改为右侧白底抽屉。 */
export default function ReportDrawer({ reportId, onClose }: Props) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (reportId == null) return
    setLoading(true)
    setFailed(false)
    setData(null)
    api.get(`/report/${reportId}`)
      .then(r => setData(r.data))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [reportId])

  const score: number | undefined = data?.score ?? undefined
  const scoreColor = score == null ? 'var(--ink-3)' : score >= 80 ? 'var(--green)' : score >= 60 ? 'var(--yellow)' : 'var(--red)'
  const json = data?.report_json || {}

  return (
    <Drawer
      open={reportId != null}
      onClose={onClose}
      width={520}
      title={<span style={{ fontSize: 15, fontWeight: 600 }}>报告详情</span>}
      styles={{ body: { padding: 20 } }}
    >
      {loading && <Spin />}
      {!loading && failed && <div className="muted">报告加载失败，请检查网络。</div>}
      {!loading && data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="spread">
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>
                {TYPE_LABEL[data.report_type] || data.report_type}报告
              </div>
              <div className="muted" style={{ marginTop: 4 }}>
                #{data.id} · {new Date(data.created_at).toLocaleString()}
              </div>
            </div>
            {score != null && <Progress type="circle" percent={score} size={64} strokeColor={scoreColor} />}
          </div>

          {data.report_type === 'resume_eval' && (
            <>
              <div className="grid-3">
                <div className="stat">
                  <div className="stat-num" style={{ color: 'var(--blue)' }}>{json.completeness?.score ?? '-'}</div>
                  <div className="stat-label">完整性</div>
                </div>
                <div className="stat">
                  <div className="stat-num" style={{ color: json.duplicate_check?.is_template ? 'var(--red)' : 'var(--green)' }}>
                    {json.duplicate_check?.is_template ? '模板' : '原创'}
                  </div>
                  <div className="stat-label">相似度 {((json.duplicate_check?.similarity || 0) * 100).toFixed(1)}%</div>
                </div>
                <div className="stat">
                  <div className="stat-num" style={{ color: 'var(--ink-2)' }}>{json.format?.score ?? '-'}</div>
                  <div className="stat-label">格式</div>
                </div>
              </div>
              {json.completeness?.missing?.length > 0 && (
                <div className="kb-tags">
                  {json.completeness.missing.map((m: string) => <span key={m} className="tag is-yellow">{m}</span>)}
                </div>
              )}
              {json.ai_suggestions?.length > 0 && (
                <div className="card" style={{ padding: 14 }}>
                  <div className="card-title">改进建议</div>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.7 }}>
                    {json.ai_suggestions.map((s: string, i: number) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
              )}
            </>
          )}

          {data.report_type === 'audio_analysis' && (
            <>
              {json.summary && <div className="card" style={{ padding: 14, fontSize: 13, lineHeight: 1.7, color: 'var(--ink-2)' }}>{json.summary}</div>}
              {(json.role_transcript || json.transcript) && (
                <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.7, color: 'var(--ink-2)', background: 'var(--bg-sub)', border: '1px solid var(--line)', borderRadius: 8, padding: 12, maxHeight: 220, overflowY: 'auto', margin: 0 }}>
                  {json.role_transcript || json.transcript}
                </pre>
              )}
              {json.questions?.map((q: any, i: number) => (
                <div className="card" key={i} style={{ padding: 14 }}>
                  <div className="spread">
                    <span style={{ fontSize: 13, fontWeight: 600 }}>第 {i + 1} 题</span>
                    <Tag color={q.accuracy === 'accurate' ? 'green' : q.accuracy === 'partial' ? 'orange' : 'red'}>{q.accuracy}</Tag>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 6 }}>{q.question}</div>
                  {q.feedback && <div className="muted" style={{ marginTop: 6 }}>{q.feedback}</div>}
                </div>
              ))}
            </>
          )}

          {data.report_type === 'question_gen' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(json.questions || []).map((q: any, i: number) => (
                <div className="card" key={i} style={{ padding: 14 }}>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <span className="tag is-blue">{q.difficulty}</span>
                    <span className="tag">{q.type}</span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--ink)' }}>{q.question}</div>
                  {q.key_points?.length > 0 && <div className="muted" style={{ marginTop: 6 }}>要点：{q.key_points.join(' · ')}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
