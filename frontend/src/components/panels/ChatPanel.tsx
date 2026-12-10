import { useEffect, useRef, useState } from 'react'
import { Button, Collapse, Input, Progress, Tooltip, Upload, message } from 'antd'
import { PaperClipOutlined, SendOutlined } from '@ant-design/icons'
import ReactMarkdown from 'react-markdown'
import api from '../../services/api'
import AgentFlow from '../AgentFlow'
import type { FlowStep } from '../AgentFlow'
import ReportDrawer from './ReportDrawer'

interface ThinkStep {
  type: 'routing' | 'progress' | 'result' | 'error'
  agent?: string
  step?: string
  message: string
  ts: number
}

interface Msg {
  role: 'user' | 'assistant'
  content: string
  report?: any
  thinking?: ThinkStep[]
}

interface Attachment {
  type: 'audio' | 'resume'
  file_path: string
  [key: string]: any
}

const AGENT_NAME: Record<string, string> = {
  master: '调度',
  resume_eval: '简历评估',
  audio_analysis: '录音分析',
  question_gen: '面试题生成',
  cover_letter: '求职信生成',
  salary_negotiation: '薪资参考',
  career_plan: '职业规划',
}

const SHORTCUTS = [
  { label: '评估我的简历', hint: '请上传简历文件后发送' },
  { label: '分析面试录音', hint: '请上传录音文件后发送' },
  { label: '生成面试题', hint: '请上传简历文件后发送' },
  { label: '写求职信', hint: '请上传简历并说明目标岗位' },
  { label: '薪资参考', hint: '请说明岗位、城市和工作年限' },
  { label: '职业规划', hint: '请描述你的背景和目标' },
]

const WELCOME = '你好！我是章鱼面试助手，可以帮你评估简历、分析面试录音、生成面试题、写求职信等。请上传文件或直接输入需求开始吧！'

/** 迁移自 pages/Chat.tsx：消息流 / 上传 / 思考步骤 / Markdown / 本地缓存 / 会话切换 / 错误提示全部保留，仅换视觉。 */
export default function ChatPanel() {
  const CHAT_VER = 'v3'
  if (localStorage.getItem('chat_ver') !== CHAT_VER) {
    localStorage.removeItem('chat_msgs')
    localStorage.removeItem('session_id')
    localStorage.setItem('chat_ver', CHAT_VER)
  }

  const savedSession = localStorage.getItem('session_id') || undefined
  const savedMsgs = (() => {
    try { return JSON.parse(localStorage.getItem('chat_msgs') || '[]') } catch { return [] }
  })()

  const [msgs, setMsgs] = useState<Msg[]>(savedMsgs.length ? savedMsgs : [{ role: 'assistant', content: WELCOME }])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [sessionId, setSessionId] = useState<string | undefined>(savedSession)
  const [pendingFile, setPendingFile] = useState<Attachment | null>(null)
  const [activeAgent, setActiveAgent] = useState<string | null>(null)
  const [thinkSteps, setThinkSteps] = useState<ThinkStep[]>([])
  const [recentReports, setRecentReports] = useState<any[]>([])
  const [user, setUser] = useState<any>(null)
  const [sessions, setSessions] = useState<any[]>([])
  const [reportId, setReportId] = useState<number | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, thinkSteps])
  useEffect(() => {
    api.get('/reports').then(r => setRecentReports(r.data)).catch(() => {})
    api.get('/auth/me').then(r => setUser(r.data)).catch(() => {})
    api.get('/sessions').then(r => setSessions(r.data)).catch(() => {})
  }, [])

  useEffect(() => {
    localStorage.setItem('chat_msgs', JSON.stringify(msgs.slice(-50)))
  }, [msgs])
  useEffect(() => {
    if (sessionId) localStorage.setItem('session_id', sessionId)
  }, [sessionId])

  const startNewSession = () => {
    setSessionId(undefined)
    setMsgs([{ role: 'assistant', content: WELCOME }])
    localStorage.removeItem('session_id')
    localStorage.removeItem('chat_msgs')
  }

  const switchSession = async (sid: string) => {
    try {
      const res = await api.get(`/sessions/${sid}`)
      const history: any[] = Array.isArray(res.data) ? res.data : (res.data.messages || [])
      const converted: Msg[] = history
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content, report: m.report }))
      if (converted.length > 0) {
        setMsgs(converted)
        setSessionId(sid)
        localStorage.setItem('session_id', sid)
        localStorage.setItem('chat_msgs', JSON.stringify(converted))
      } else {
        message.warning('该会话暂无消息记录')
      }
    } catch { message.error('加载会话失败，请检查网络') }
  }

  const deleteSession = async (sid: string, e: React.MouseEvent) => {
    e.stopPropagation()
    await api.delete(`/sessions/${sid}`)
    setSessions(s => s.filter(x => x.session_id !== sid))
    if (sessionId === sid) startNewSession()
  }

  const uploadFile = async (file: File) => {
    const isAudio = /\.(mp3|wav|m4a)$/i.test(file.name)
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await api.post(isAudio ? '/upload/audio' : '/upload/resume', form)
      setPendingFile({ ...res.data, type: isAudio ? 'audio' : 'resume', file_path: res.data.file_path || '' })
      message.success(`${file.name} 上传成功`)
    } catch { message.error('上传失败，请检查网络') }
    return false
  }

  const send = async (overrideMsg?: string) => {
    const userMsg = overrideMsg || input
    if (!userMsg.trim() && !pendingFile) return
    const finalMsg = userMsg || '请分析上传的文件'
    setMsgs(m => [...m, { role: 'user', content: finalMsg }])
    setInput('')
    setLoading(true)
    setThinkSteps([])
    setActiveAgent('master')

    const body = { session_id: sessionId, message: finalMsg, attachments: pendingFile ? [pendingFile] : [] }
    setPendingFile(null)

    const steps: ThinkStep[] = []

    try {
      const chatBase = String(api.defaults.baseURL || '').replace(/\/$/, '')
      const res = await fetch(chatBase + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw new Error(res.status === 500
          ? '服务端 500：/api/chat 在进入 agent 前先读写 Redis 会话历史，Redis 未启动时这条链路必然失败（启动 Redis 后重试，前端无需改动）。'
          : `请求失败（${res.status}）${detail.slice(0, 80)}`)
      }
      if (!sessionId) setSessionId(res.headers.get('X-Session-Id') || undefined)

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let reply = ''
      let report: any = null

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        for (const line of decoder.decode(value).split('\n')) {
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (data === '[DONE]') break
          try {
            const obj = JSON.parse(data)
            const step: ThinkStep = { type: obj.type, agent: obj.agent, step: obj.step, message: obj.message, ts: Date.now() }
            steps.push(step)
            setThinkSteps([...steps])
            if (obj.agent) setActiveAgent(obj.agent)
            if (obj.type === 'result') { reply = obj.message || reply; report = obj.report }
          } catch { /* ignore */ }
        }
      }
      setMsgs(m => [...m, { role: 'assistant', content: reply, report, thinking: [...steps] }])
    } catch (e) {
      setMsgs(m => [...m, { role: 'assistant', content: e instanceof Error ? e.message : '调用失败，请检查网络' }])
    } finally {
      setLoading(false)
      setActiveAgent(null)
      setThinkSteps([])
    }
  }

  const flowSteps: FlowStep[] = thinkSteps.map(s => ({ type: s.type, agent: s.agent, message: s.message }))
  const progress = Math.min(100, thinkSteps.length * 20)

  return (
    <div className="panel">
      <header className="panel-head">
        <div>
          <h1 className="panel-h1">对话</h1>
          <p className="panel-desc">上传简历或面试录音，用一句话说出需求；处理步骤会就地回传，历史会话与报告都在右侧。</p>
        </div>
        <Button type="primary" onClick={startNewSession}>新建会话</Button>
      </header>

      <div className="chat-shell">
        <section className="chat-main">
          <div className="chat-log">
            {msgs.map((m, i) => (
              <div key={i} className={'msg' + (m.role === 'user' ? ' is-user' : '')}>
                <span className={'avatar-tag' + (m.role === 'user' ? ' is-user' : '')}>
                  {m.role === 'user' ? (user?.username ? String(user.username).slice(0, 1).toUpperCase() : '我') : '助手'}
                </span>
                <div className="msg-body">
                  <div className={'bubble' + (m.role === 'user' ? ' is-user' : ' is-assistant')}>
                    {m.role === 'assistant' ? <ReactMarkdown>{m.content}</ReactMarkdown> : m.content}

                    {m.report?.score !== undefined && (
                      <div style={{ marginTop: 12, padding: 12, border: '1px solid var(--line)', borderRadius: 8, background: 'var(--bg-sub)' }}>
                        <div className="spread" style={{ marginBottom: 8 }}>
                          <span style={{ fontSize: 13, fontWeight: 600 }}>综合评分</span>
                          <Progress
                            type="circle"
                            percent={m.report.score}
                            size={44}
                            strokeColor={m.report.score >= 80 ? 'var(--green)' : m.report.score >= 60 ? 'var(--yellow)' : 'var(--red)'}
                            trailColor="var(--line)"
                          />
                        </div>
                        {m.report.completeness?.missing?.length > 0 && (
                          <div className="muted">缺失项：{m.report.completeness.missing.join('、')}</div>
                        )}
                        {m.report.ai_suggestions?.map((s: string, j: number) => (
                          <div key={j} style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 4 }}>· {s}</div>
                        ))}
                        {m.report.report_id && (
                          <button
                            type="button"
                            className="tag is-blue"
                            style={{ marginTop: 8, cursor: 'pointer' }}
                            onClick={() => setReportId(m.report.report_id)}
                          >
                            报告 #{m.report.report_id} · 查看详情
                          </button>
                        )}
                      </div>
                    )}

                    {m.report?.questions?.length > 0 && !m.report.score && (
                      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {m.report.questions.map((q: any, j: number) => (
                          <div key={j} style={{ padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 8, background: 'var(--bg-sub)' }}>
                            <div className="row" style={{ marginBottom: 4 }}>
                              <span className={'tag ' + (q.difficulty === 'hard' ? 'is-red' : q.difficulty === 'medium' ? 'is-yellow' : 'is-green')}>{q.difficulty}</span>
                              <span className="tag">{q.type}</span>
                            </div>
                            <div style={{ fontSize: 13, color: 'var(--ink)' }}>{q.question}</div>
                            {q.key_points?.length > 0 && <div className="muted" style={{ marginTop: 4 }}>要点：{q.key_points.join(' · ')}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {m.thinking && m.thinking.length > 0 && (
                    <Collapse
                      ghost
                      size="small"
                      style={{ marginTop: 2 }}
                      items={[{
                        key: '1',
                        label: <span className="muted">查看思考过程（{m.thinking.length} 步）</span>,
                        children: <AgentFlow steps={m.thinking} />,
                      }]}
                    />
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="msg">
                <span className="avatar-tag">助手</span>
                <div className="msg-body">
                  <div className="bubble is-assistant">
                    {flowSteps.length > 0 ? <AgentFlow steps={flowSteps} /> : <span className="row" style={{ gap: 6 }}>
                      {[0, 1, 2].map(i => (
                        <span key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--blue)', animation: `bounce 1.2s ${i * 0.2}s infinite` }} />
                      ))}
                    </span>}
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {msgs.length <= 1 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '0 12px 8px', background: 'var(--bg-elev)' }}>
              {SHORTCUTS.map(s => (
                <Tooltip key={s.label} title={s.hint}>
                  <Button size="small" onClick={() => setInput(s.label)}>{s.label}</Button>
                </Tooltip>
              ))}
            </div>
          )}

          {pendingFile && (
            <div style={{ margin: '0 12px 8px', padding: '6px 12px', background: 'var(--blue-weak)', border: '1px solid #DCE6FF', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-2)' }}>
              <span>已附加{pendingFile.type === 'audio' ? '录音' : '简历'}文件</span>
              <Button size="small" type="link" danger onClick={() => setPendingFile(null)}>移除</Button>
            </div>
          )}

          <div className="chat-composer">
            <Upload beforeUpload={uploadFile} showUploadList={false} accept=".pdf,.docx,.doc,.txt,.md,.mp3,.wav,.m4a">
              <Tooltip title="上传简历(PDF/Word/TXT/MD)或录音(mp3/wav/m4a)">
                <Button icon={<PaperClipOutlined />} aria-label="上传文件" />
              </Tooltip>
            </Upload>
            <Input
              value={input}
              onChange={e => setInput(e.target.value)}
              onPressEnter={() => send()}
              placeholder="输入消息，或上传简历/录音文件..."
              disabled={loading}
            />
            <Button type="primary" icon={<SendOutlined />} aria-label="发送" onClick={() => send()} loading={loading} />
          </div>
        </section>

        <aside className="chat-rail">
          <div className="rail-card">
            <div className="rail-title">当前任务</div>
            <div className="spread">
              <span style={{ fontSize: 13, color: 'var(--ink-2)' }}>
                {activeAgent ? (AGENT_NAME[activeAgent] || activeAgent) : '空闲'}
              </span>
              <span className="muted">{thinkSteps.length} 步</span>
            </div>
            <Progress percent={progress} size="small" showInfo={false} strokeColor="var(--blue)" trailColor="var(--line)" style={{ marginTop: 8 }} />
          </div>

          {sessions.length > 0 && (
            <div className="rail-card">
              <div className="rail-title">历史会话</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {sessions.slice(0, 10).map((s: any) => (
                  <div
                    key={s.session_id}
                    className={'rail-row' + (sessionId === s.session_id ? ' is-active' : '')}
                    onClick={() => switchSession(s.session_id)}
                  >
                    <span className="rail-row-text">{s.title}</span>
                    <span
                      onClick={e => deleteSession(s.session_id, e)}
                      style={{ color: 'var(--ink-3)', fontSize: 11, flexShrink: 0 }}
                    >
                      删除
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recentReports.length > 0 && (
            <div className="rail-card">
              <div className="rail-title">历史报告</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {recentReports.slice(0, 5).map((r: any) => (
                  <div key={r.id} className="rail-row" onClick={() => setReportId(r.id)}>
                    <span className="rail-row-text">{AGENT_NAME[r.report_type] || r.report_type}</span>
                    <span className="tag is-blue">{r.score}分</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      <ReportDrawer reportId={reportId} onClose={() => setReportId(null)} />
    </div>
  )
}
