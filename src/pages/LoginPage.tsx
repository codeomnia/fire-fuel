import { useState, useEffect, FormEvent } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import toast from 'react-hot-toast'
import { Flame } from 'lucide-react'

type Mode = 'login' | 'register'

export default function LoginPage() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [fullName, setFullName] = useState('')
  const [unitId, setUnitId] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'register' || units.length) return
    supabase.rpc('get_public_units').then(({ data, error }) => {
      if (error) toast.error('Не удалось загрузить подразделения: ' + error.message)
      else setUnits((data as { id: string; name: string }[]) ?? [])
    })
  }, [mode, units.length])

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return toast.error('Введите email и пароль')
    setLoading(true)
    const { error } = await signIn(email.trim(), password)
    setLoading(false)
    if (error) {
      toast.error(error.message === 'Invalid login credentials' ? 'Неверный email или пароль' : error.message)
      return
    }
    toast.success('Вход выполнен')
    navigate('/')
  }

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) return toast.error('Введите фамилию и имя')
    if (!unitId) return toast.error('Выберите подразделение')
    if (password.length < 6) return toast.error('Пароль должен быть не короче 6 символов')
    if (password !== password2) return toast.error('Пароли не совпадают')
    setLoading(true)
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim(), unit_id: unitId }, emailRedirectTo: window.location.origin },
    })
    setLoading(false)
    if (error) return toast.error(error.message)
    if (data.user && data.user.identities?.length === 0) return toast.error('Этот email уже зарегистрирован. Войдите.')
    if (data.session) {
      toast.success('Регистрация завершена')
      navigate('/')
    } else {
      setSentTo(email.trim())
    }
  }

  return (
    <div className="relative overflow-hidden min-h-screen flex items-center justify-center bg-gradient-to-br from-[#1e5a8a] via-[#2f86b5] to-[#6cc0d9] px-4 py-8">
      <div className="pointer-events-none absolute -top-24 -right-20 w-80 h-80 rounded-full bg-orange-300/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -left-24 w-96 h-96 rounded-full bg-white/25 blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-primary-500 to-orange-400 mb-4 shadow-soft ring-4 ring-white/30">
            <Flame className="w-9 h-9 text-white" />
          </div>
          <h1 className="text-2xl font-extrabold text-white">Учёт пожарной техники</h1>
          <p className="text-white/85 mt-1">Эксплуатационные карточки и топливо</p>
        </div>

        <div className="card space-y-5 shadow-2xl">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 rounded-xl p-1">
            {(['login', 'register'] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setMode(m); setSentTo(null) }}
                className={`py-2.5 rounded-lg text-sm font-bold transition ${mode === m ? 'bg-white shadow-soft' : 'text-gray-500'}`}
              >
                {m === 'login' ? 'Вход' : 'Регистрация'}
              </button>
            ))}
          </div>

          {sentTo ? (
            <div className="text-center space-y-3 py-2">
              <div className="font-extrabold text-lg">Проверьте почту</div>
              <p className="text-gray-600">
                Мы отправили письмо на <b>{sentTo}</b>. Перейдите по ссылке в письме, затем войдите.
              </p>
              <button className="btn-primary w-full" onClick={() => { setMode('login'); setSentTo(null) }}>К входу</button>
            </div>
          ) : mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="email" className="label">Email</label>
                <input id="email" type="email" autoComplete="email" className="input" value={email}
                  onChange={(e) => setEmail(e.target.value)} placeholder="user@example.com" required disabled={loading} />
              </div>
              <div>
                <label htmlFor="password" className="label">Пароль</label>
                <input id="password" type="password" autoComplete="current-password" className="input" value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required disabled={loading} />
              </div>
              <button type="submit" className="btn-primary w-full" disabled={loading}>{loading ? 'Вход...' : 'Войти'}</button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label htmlFor="fn" className="label">Фамилия и имя</label>
                <input id="fn" className="input" autoComplete="name" value={fullName}
                  onChange={(e) => setFullName(e.target.value)} placeholder="Иванов Иван" required disabled={loading} />
              </div>
              <div>
                <label htmlFor="unit" className="label">Подразделение</label>
                <select id="unit" className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)} required disabled={loading}>
                  <option value="">Выберите подразделение</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="remail" className="label">Email</label>
                <input id="remail" type="email" autoComplete="email" className="input" value={email}
                  onChange={(e) => setEmail(e.target.value)} placeholder="user@example.com" required disabled={loading} />
              </div>
              <div>
                <label htmlFor="rp" className="label">Пароль (не короче 6 символов)</label>
                <input id="rp" type="password" autoComplete="new-password" className="input" value={password}
                  onChange={(e) => setPassword(e.target.value)} required disabled={loading} />
              </div>
              <div>
                <label htmlFor="rp2" className="label">Повторите пароль</label>
                <input id="rp2" type="password" autoComplete="new-password" className="input" value={password2}
                  onChange={(e) => setPassword2(e.target.value)} required disabled={loading} />
              </div>
              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading ? 'Регистрация...' : 'Зарегистрироваться'}
              </button>
            </form>
          )}
        </div>
        <p className="text-center text-white/80 text-sm mt-6">Доступ только для сотрудников части</p>
      </div>
    </div>
  )
}
