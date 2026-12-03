import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { Truck, ClipboardList, BookOpen, LogOut, Flame, BarChart3, CalendarDays, Moon, Sun } from 'lucide-react'

const navItems = [
  { to: '/trip', label: 'Выезд', icon: ClipboardList },
  { to: '/trips', label: 'Журнал', icon: BookOpen },
  { to: '/vehicles', label: 'Техника', icon: Truck },
  { to: '/monthly', label: 'Месячный учёт', icon: CalendarDays },
]

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  upo_chief: 'Начальник УПО',
  chief: 'Начальник части',
  deputy: 'Зам. начальника части',
  driver: 'Водитель',
}

export default function Layout() {
  const { profile, profileError, signOut, canViewStats } = useAuth()
  const navigate = useNavigate()

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const roleLabel = ROLE_LABELS[profile?.role ?? ''] ?? 'Водитель'
  const items = canViewStats ? [...navItems, { to: '/stats', label: 'Сводка', icon: BarChart3 }] : navItems

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="sticky top-0 z-40 bg-gradient-to-r from-[#7a1524] to-[#b8272f] text-white shadow-soft no-print"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 max-w-[280px]">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-white text-primary-600 grid place-items-center shadow-soft">
              <Flame size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-extrabold leading-tight truncate">Учёт расхода топлива</div>
              <div className="text-xs text-white/60 truncate">
                {profile?.full_name || 'Пользователь'} · {roleLabel}
              </div>
              {profile?.unit?.name && (
                <div className="text-[10px] text-white/50 truncate">{profile.unit.name}</div>
              )}
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 bg-white/15 rounded-xl p-1 flex-1 max-w-[600px] ml-4">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                                className={({ isActive }) =>
                  `flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                    isActive ? 'bg-white text-[#8a1c2b]' : 'text-white/80 hover:text-white'
                  }`
                }
              >
                <item.icon size={17} />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <button
            onClick={() => {
              document.documentElement.classList.toggle('dark')
              const isDark = document.documentElement.classList.contains('dark')
              localStorage.setItem('theme', isDark ? 'dark' : 'light')
            }}
            className="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-white/15 hover:bg-white/25 transition"
            aria-label="Сменить тему"
          >
            <Sun size={20} className="dark:hidden" />
            <Moon size={20} className="hidden dark:block" />
          </button>

          <button
            onClick={handleSignOut}
            className="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-white/15 hover:bg-white/25 transition"
            aria-label="Выйти"
          >
            <LogOut size={20} />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 pt-5 pb-28 lg:pb-8">
        {!profile && (
          <div className="card mb-4 border-primary-200 bg-primary-50 text-primary-800">
            <b>Профиль пользователя не загружен.</b> Выйдите и войдите снова.
            {profileError && <div className="text-xs mt-2 break-words">Причина: {profileError}</div>}
          </div>
        )}
        <Outlet />
      </main>

      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-gray-200 no-print"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid max-w-md mx-auto" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
                            className={({ isActive }) =>
                `flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] font-bold transition ${
                  isActive ? 'text-primary-600' : 'text-gray-400'
                }`
              }
            >
              <item.icon size={23} />
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
