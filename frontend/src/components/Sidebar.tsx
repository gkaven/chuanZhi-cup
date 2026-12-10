import ParticleField from './ParticleField'
import BackendStatusLight from './BackendStatusLight'

export interface NavItem {
  key: string
  name: string
}

interface Props {
  items: NavItem[]
  active: string
  isAdmin: boolean
  onSelect: (key: string) => void
  onLogout: () => void
}

/** 规范 §3：品牌区 + 粒子画布 + 8 项导航 + 底部固定区。侧栏内没有不可点击的装饰文字。 */
export default function Sidebar({ items, active, isAdmin, onSelect, onLogout }: Props) {
  return (
    <aside className="sb">
      <div className="sb-particles" style={{ pointerEvents: 'none' }}>
        <ParticleField />
      </div>

      <div className="sb-layer">
        <div className="sb-brand">
          <span className="sb-mark" />
          <div className="sb-brand-text">
            <div className="sb-brand-name">章鱼面试助手</div>
            <div className="sb-brand-sub">面试工作台</div>
          </div>
        </div>

        <nav className="sb-nav" aria-label="工作台导航">
          {items.map((item, i) => {
            const isActive = active === item.key
            return (
              <button
                key={item.key}
                type="button"
                className={'sb-item' + (isActive ? ' is-active' : '')}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelect(item.key)}
              >
                <span className="sb-bar" />
                <span className="sb-idx">{String(i + 1).padStart(2, '0')}</span>
                <span className="sb-name">{item.name}</span>
              </button>
            )
          })}
        </nav>

        <div className="sb-foot">
          {isAdmin && (
            <button type="button" className={'sb-item sb-item--foot' + (active === 'admin' ? ' is-active' : '')} onClick={() => onSelect('admin')}>
              <span className="sb-bar" />
              <span className="sb-idx">09</span>
              <span className="sb-name">后台管理</span>
            </button>
          )}
          <BackendStatusLight />
          <button type="button" className={'sb-item sb-item--foot' + (active === 'profile' ? ' is-active' : '')} onClick={() => onSelect('profile')}>
            <span className="sb-bar" />
            <span className="sb-idx" aria-hidden="true" />
            <span className="sb-name">个人中心</span>
          </button>
          <button type="button" className="sb-item sb-item--foot is-danger" onClick={onLogout}>
            <span className="sb-bar" />
            <span className="sb-idx" aria-hidden="true" />
            <span className="sb-name">退出登录</span>
          </button>
        </div>
      </div>
    </aside>
  )
}
