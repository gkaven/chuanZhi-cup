import { useState } from 'react'
import { Form, Input, Button, message } from 'antd'
import api from '../services/api'

/** 白色系登录/注册页：请求逻辑与提示文案保持原样，只换视觉。 */
export default function Login({ onLogin }: { onLogin: () => void }) {
  const [loading, setLoading] = useState(false)
  const [isRegister, setIsRegister] = useState(false)

  const onFinish = async (values: any) => {
    setLoading(true)
    try {
      if (isRegister) {
        await api.post('/auth/register', values)
        message.success('注册成功，请登录')
        setIsRegister(false)
      } else {
        const res = await api.post('/auth/login', values)
        localStorage.setItem('token', res.data.access_token)
        onLogin()
      }
    } catch (e: any) {
      message.error(e.response?.data?.detail || '操作失败，请检查网络')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth">
      <div className="auth-card">
        <div style={{ marginBottom: 26 }}>
          <div className="row" style={{ gap: 10, marginBottom: 10 }}>
            <span className="sb-mark" style={{ marginTop: 0 }} />
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>章鱼面试助手</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--ink)', letterSpacing: '.2px' }}>
            {isRegister ? '创建账号' : '登录工作台'}
          </div>
          <div className="muted" style={{ marginTop: 6 }}>多 Agent 协同 · AI 驱动求职</div>
        </div>

        <Form onFinish={onFinish} layout="vertical" requiredMark={false}>
          {isRegister && (
            <Form.Item name="username" label="用户名" rules={[{ required: true }]}>
              <Input size="large" placeholder="请输入用户名" />
            </Form.Item>
          )}
          <Form.Item name="email" label="邮箱" rules={[{ required: true, type: 'email' }]}>
            <Input size="large" placeholder="you@example.com" />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true }]}>
            <Input.Password size="large" placeholder="请输入密码" />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={loading} block size="large" style={{ marginTop: 4 }}>
            {isRegister ? '注 册' : '登 录'}
          </Button>
          <Button type="link" block onClick={() => setIsRegister(!isRegister)} style={{ marginTop: 8 }}>
            {isRegister ? '已有账号？去登录' : '没有账号？去注册'}
          </Button>
        </Form>
      </div>
    </div>
  )
}
