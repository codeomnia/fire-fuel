import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { Truck, ClipboardList, BookOpen, LogOut, Flame } from 'lucide-react'

const navItems = [
  { to: '/', label: 'Выезд', icon: ClipboardList, end: true },
  { to: '/trips', label: 'Журнал', icon: BookOpen },
  { to: '/vehicles', label: 'Техника', icon: Truck },
]

export default function Layout() {
  const { profile, profileError, signOut } = useAuth()
  const navigate = useNavigate()

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const roleLabel =
    profile?.role === 'admin' ? 'Администратор' : profile?.role === 'chief' ? 'Начальник' : 'Водитель'

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="sticky top-0 z-40 bg-[#14171c]/95 backdrop-blur text-white no-print"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-primary-600 grid place-items-center shadow-soft">
              <Flame size={22} />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold leading-tight truncate">Пожарная техника</div>
              <div className="text-xs text-white/60 truncate">
                {profile?.full_name || 'Пользователь'} · {roleLabel}
                {profile?.unit?.name ? ` · ${profile.unit.name}` : ''}
              </div>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 bg-white/10 rounded-xl p-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                    isActive ? 'bg-white text-[#14171c]' : 'text-white/70 hover:text-white'
                  }`
                }
              >
                <item.icon size={17} />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <button
            onClick={handleSignOut}
            className="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-white/10 hover:bg-white/20 transition"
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
        <div className="grid grid-cols-3 max-w-md mx-auto">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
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
