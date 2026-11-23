import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import {
  Truck,
  ClipboardList,
  BookOpen,
  LogOut,
  Menu,
  X,
  User,
} from 'lucide-react'
import { useState } from 'react'

const navItems = [
  { to: '/', label: 'Ввод выезда', icon: ClipboardList, end: true },
  { to: '/trips', label: 'Журнал', icon: BookOpen },
  { to: '/vehicles', label: 'Техника', icon: Truck },
]

export default function Layout() {
  const { profile, signOut, isAdmin, isChief } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const roleLabel =
    profile?.role === 'admin'
      ? 'Администратор'
      : profile?.role === 'chief'
        ? 'Начальник'
        : 'Водитель'

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      {/* Header */}
      <header className="bg-primary-800 text-white sticky top-0 z-40 shadow-md no-print">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-2 -ml-2 rounded-lg hover:bg-primary-700"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Меню"
            >
              {menuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
            <div>
              <h1 className="font-bold text-lg leading-tight">Пожарная техника</h1>
              <p className="text-primary-200 text-xs hidden sm:block">
                Учёт выездов и топлива
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-sm">
              <User size={18} className="text-primary-200" />
              <div className="text-right">
                <div className="font-medium leading-tight">
                  {profile?.full_name || 'Пользователь'}
                </div>
                <div className="text-primary-200 text-xs">
                  {roleLabel}
                  {profile?.unit?.name ? ` · ${profile.unit.name}` : ''}
                </div>
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="p-2 rounded-lg hover:bg-primary-700 transition-colors"
              title="Выйти"
            >
              <LogOut size={20} />
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {menuOpen && (
          <nav className="lg:hidden border-t border-primary-700 bg-primary-900">
            <div className="px-2 py-2 space-y-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium transition-colors ${
                      isActive
                        ? 'bg-primary-700 text-white'
                        : 'text-primary-100 hover:bg-primary-800'
                    }`
                  }
                >
                  <item.icon size={20} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </header>

      {/* Desktop nav */}
      <nav className="hidden lg:block bg-white border-b border-gray-200 no-print">
        <div className="max-w-6xl mx-auto px-4">
          <div className="flex gap-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
                    isActive
                      ? 'border-primary-600 text-primary-700'
                      : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                  }`
                }
              >
                <item.icon size={18} />
                {item.label}
              </NavLink>
            ))}
          </div>
        </div>
      </nav>

      {/* Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4 sm:py-6">
        <Outlet />
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-gray-200 py-3 text-center text-xs text-gray-500 no-print">
        Учёт работы пожарных автомобилей · {new Date().getFullYear()}
      </footer>
    </div>
  )
}
