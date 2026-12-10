import { Button } from 'antd'
import { useNavigate } from 'react-router-dom'

const FEATURES = [
  { title: '简历评估', desc: '解析简历结构，查重检测，给出完整性与格式的分项评分和修改建议' },
  { title: '录音分析', desc: '讯飞 ASR 转写面试录音，分离问答并逐题评估答案准确性' },
  { title: '面试题生成', desc: '基于简历内容，结合 RAG 知识库生成个性化面试题与答题要点' },
  { title: '多 Agent 协同', desc: '1 个主 Agent + 6 个专业子 Agent，按意图智能路由调度' },
]

const STATS = [
  { value: '6+', label: '专业 Agent' },
  { value: 'RAG', label: '知识库增强' },
  { value: 'ASR', label: '语音识别' },
]

/** 白色系 Landing：文案、按钮与跳转逻辑保持原样，只换视觉。 */
export default function Landing({ onEnter }: { onEnter: () => void }) {
  const nav = useNavigate()
  return (
    <div className="landing">
      <nav className="landing-nav">
        <div className="row" style={{ gap: 10 }}>
          <span className="sb-mark" style={{ marginTop: 0 }} />
          <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>章鱼面试助手</span>
        </div>
        <div className="row">
          <Button type="text" onClick={onEnter}>登录</Button>
          <Button type="primary" onClick={onEnter}>开始使用</Button>
        </div>
      </nav>

      <header className="landing-hero">
        <div className="landing-kicker">第八届传智杯 AI 大模型国赛作品</div>
        <h1 className="landing-h1">AI 驱动的<br />章鱼面试助手</h1>
        <p className="landing-lede">
          多 Agent 协同系统，为大学生提供简历评估、面试录音分析、面试题生成等全方位求职辅助服务
        </p>
        <div className="landing-actions">
          <Button type="primary" size="large" onClick={onEnter} style={{ height: 46, padding: '0 30px', fontSize: 15 }}>
            立即体验
          </Button>
          <Button size="large" onClick={() => nav('/login')} style={{ height: 46, padding: '0 30px', fontSize: 15 }}>
            后台管理
          </Button>
        </div>
      </header>

      <div className="landing-stats">
        {STATS.map(s => (
          <div key={s.label} style={{ textAlign: 'center' }}>
            <div className="landing-stat-num">{s.value}</div>
            <div className="landing-stat-label">{s.label}</div>
          </div>
        ))}
      </div>

      <section className="landing-section">
        <h2 className="landing-h2">核心功能</h2>
        <div className="landing-grid">
          {FEATURES.map((f, i) => (
            <div className="landing-feature" key={f.title}>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--ink-3)', marginBottom: 10 }}>
                {String(i + 1).padStart(2, '0')}
              </div>
              <div className="landing-feature-title">{f.title}</div>
              <div className="landing-feature-desc">{f.desc}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
