import { useEffect, useState } from 'react'
import { Button, Empty, Spin } from 'antd'
import api from '../../services/api'
import ReportDrawer from './ReportDrawer'

const TYPE_LABEL: Record<string, string> = {
  resume_eval: '简历评估',
  audio_analysis: '录音分析',
  question_gen: '面试题生成',
}

/** 迁移自 pages/Profile.tsx：资料卡 + 统计 + 历史报告（详情改为抽屉）。 */
export default function ProfilePanel({ onLogout }: { onLogout: () => void }) {
  const [user, setUser] = useState<any>(null)
  const [reports, setReports] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [reportId, setReportId] = useState<number | null>(null)

  useEffect(() => {
    Promise.all([api.get('/auth/me'), api.get('/reports')])
      .then(([u, r]) => { setUser(u.data); setReports(r.data) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const avgScore = reports.length ? Math.round(reports.reduce((s, r) => s + (r.score || 0), 0) / reports.length) : 0
  const avgColor = avgScore >= 80 ? 'var(--green)' : avgScore >= 60 ? 'var(--yellow)' : 'var(--red)'

  if (loading) return <div className="panel"><Spin /></div>

  return (
    <div className="panel">
      <header className="panel-head">
        <div>
          <h1 className="panel-h1">个人中心</h1>
          <p className="panel-desc">账号信息与历史报告；报告详情在右侧抽屉中打开。</p>
        </div>
        <Button danger onClick={onLogout}>退出登录</Button>
      </header>

      <div className="panel-body">
        <section className="card">
          <div className="row" style={{ gap: 16, alignItems: 'center' }}>
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--blue-weak)', color: 'var(--blue)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 700 }}>
              {String(user?.username || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 18, fontWeight: 600 }}>{user?.username}</div>
              <div className="muted" style={{ marginTop: 2 }}>{user?.email}</div>
              <span className={'tag ' + (user?.role === 'admin' ? 'is-blue' : '')} style={{ marginTop: 8 }}>{user?.role}</span>
            </div>
          </div>
        </section>

        <div className="grid-4">
          {[
            { label: '总报告数', value: reports.length, color: 'var(--blue)' },
            { label: '平均评分', value: avgScore, color: avgColor },
            { label: '简历评估', value: reports.filter(r => r.report_type === 'resume_eval').length, color: 'var(--ink)' },
            { label: '录音分析', value: reports.filter(r => r.report_type === 'audio_analysis').length, color: 'var(--ink)' },
          ].map(s => (
            <div className="stat" key={s.label}>
              <div className="stat-num" style={{ color: s.color }}>{s.value}</div>
              <div className="stat-label">{s.label}</div>
            </div>
          ))}
        </div>

        <section className="card">
          <div className="card-title" style={{ marginBottom: 12 }}>历史报告</div>
          {reports.length === 0 ? <Empty description="暂无报告" /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {reports.map((r: any) => (
                <div key={r.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setReportId(r.id)}>
                  <div className="list-item-text">{TYPE_LABEL[r.report_type] || r.report_type}</div>
                  <span className={'tag ' + (r.score >= 80 ? 'is-green' : r.score >= 60 ? 'is-yellow' : 'is-red')}>{r.score}分</span>
                  <span className="muted">{new Date(r.created_at).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <ReportDrawer reportId={reportId} onClose={() => setReportId(null)} />
    </div>
  )
}
