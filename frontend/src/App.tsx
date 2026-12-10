import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { ConfigProvider, message } from 'antd'
import Sidebar from './components/Sidebar'
import type { NavItem } from './components/Sidebar'
import ChatPanel from './components/panels/ChatPanel'
import KnowledgePanel from './components/panels/KnowledgePanel'
import AdminPanel from './components/panels/AdminPanel'
import ProfilePanel from './components/panels/ProfilePanel'
import SkillPanel, { SkillBody } from './components/panels/SkillPanel'
import type { SkillKind, SkillPayload } from './components/panels/SkillPanel'
import { runSkill } from './services/skills'
import type { SkillOutcome } from './services/skills'
import Landing from './pages/Landing'
import Login from './pages/Login'
import api from './services/api'
import 'antd/dist/reset.css'

const lightTheme = {
  token: {
    colorPrimary: '#2563EB',
    colorInfo: '#2563EB',
    colorLink: '#2563EB',
    borderRadius: 8,
    colorBgBase: '#FFFFFF',
    colorBgContainer: '#FFFFFF',
    colorBgElevated: '#FFFFFF',
    colorBgLayout: '#F7F9FC',
    colorText: '#0F172A',
    colorTextSecondary: '#475569',
    colorTextTertiary: '#94A3B8',
    colorBorder: '#E4E9F2',
    colorBorderSecondary: '#E4E9F2',
    fontFamily: "-apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    controlHeight: 38,
  },
}

const NAV: NavItem[] = [
  { key: 'chat', name: '对话' },
  { key: 'resume', name: '简历评估' },
  { key: 'audio', name: '录音分析' },
  { key: 'question', name: '面试题生成' },
  { key: 'letter', name: '求职信' },
  { key: 'salary', name: '薪资参考' },
  { key: 'career', name: '职业规划' },
  { key: 'kb', name: '知识库' },
]

const SKILLS: Record<string, { title: string; desc: string; action: string }> = {
  resume: { title: '简历评估', desc: '上传简历，得到完整性、格式与查重的分项结论和修改建议。', action: '开始评估' },
  audio: { title: '录音分析', desc: '上传面试录音，按题拆解问答并给出逐题得分。', action: '开始分析' },
  question: { title: '面试题生成', desc: '结合简历内容与难度偏好生成面试题，附答题要点。', action: '生成题目' },
  letter: { title: '求职信', desc: '按简历与目标岗位生成可直接投递的求职信。', action: '生成求职信' },
  salary: { title: '薪资参考', desc: '按城市、岗位与工作年限查询市场薪资区间。', action: '查询薪资' },
  career: { title: '职业规划', desc: '描述你的背景与目标，拿到阶段性的行动路径。', action: '生成规划' },
}

const FIELD_LABEL: Record<string, string> = {
  position: '目标岗位',
  company: '目标公司',
  city: '城市',
  years: '工作年限',
  difficulty: '难度',
  count: '题目数量',
  background: '背景描述',
  file: '文件',
}

const FILE_REQUIRED: Record<string, boolean> = { resume: true, audio: true, question: true, letter: true }
const TEXT_REQUIRED: Record<string, string[]> = {
  resume: [],
  audio: [],
  question: [],
  letter: ['position'],
  salary: ['city', 'position', 'years'],
  career: ['background'],
}

export default function App() {
  const [logged, setLogged] = useState(!!localStorage.getItem('token'))
  const [panel, setPanel] = useState('chat')
  const [role, setRole] = useState<string | null>(null)

  useEffect(() => {
    if (!logged) return
    if (window.location.pathname !== '/') window.history.replaceState({}, '', '/')
    api.get('/auth/me').then(r => setRole(r.data?.role ?? null)).catch(() => setRole(null))
  }, [logged])

  const logout = () => {
    localStorage.removeItem('token')
    localStorage.removeItem('session_id')
    localStorage.removeItem('chat_msgs')
    window.location.reload()
  }

  const handleLogin = () => {
    setLogged(true)
  }

  /** 必填校验留在 App；通过后交给 services/skills 真调后端 */
  const submitSkill = (kind: string) => async (payload: SkillPayload, onStep: (s: string) => void): Promise<SkillOutcome> => {
    const missing: string[] = []
    if (FILE_REQUIRED[kind] && !payload.files.file) missing.push('简历/录音文件')
    for (const key of TEXT_REQUIRED[kind] || []) {
      if (!payload.fields[key]?.trim()) missing.push(FIELD_LABEL[key] || key)
    }
    if (missing.length) {
      message.warning(`请先补充：${missing.join('、')}`)
      return {
        ok: false, steps: [], uploads: {}, text: '', report: null, elapsed: 0,
        error: { detail: '参数不完整：缺少 ' + missing.join('、'), hint: '补齐上方字段后再次提交。' },
      }
    }
    return runSkill(kind as SkillKind, payload, onStep)
  }

  if (!logged) {
    return (
      <ConfigProvider theme={lightTheme}>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing onEnter={() => window.location.assign('/login')} />} />
            <Route path="/login" element={<Login onLogin={handleLogin} />} />
            <Route path="*" element={<Landing onEnter={() => window.location.assign('/login')} />} />
          </Routes>
        </BrowserRouter>
      </ConfigProvider>
    )
  }

  const isAdmin = role === 'admin'
  const skill = SKILLS[panel]

  return (
    <ConfigProvider theme={lightTheme}>
      <div className="ws">
        <Sidebar items={NAV} active={panel} isAdmin={isAdmin} onSelect={setPanel} onLogout={logout} />
        <main className="ws-main">
          <div className="ws-inner">
            {panel === 'chat' && <ChatPanel />}
            {panel === 'kb' && <KnowledgePanel isAdmin={isAdmin} />}
            {panel === 'admin' && (isAdmin ? <AdminPanel /> : <ChatPanel />)}
            {panel === 'profile' && <ProfilePanel onLogout={logout} />}
            {skill && (
              <SkillPanel
                key={panel}
                kind={panel as SkillKind}
                title={skill.title}
                desc={skill.desc}
                action={skill.action}
                onSubmit={submitSkill(panel)}
              >
                <SkillBody kind={panel as SkillKind} />
              </SkillPanel>
            )}
          </div>
        </main>
      </div>
    </ConfigProvider>
  )
}
