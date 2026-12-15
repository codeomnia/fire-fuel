import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import type { UserProfile } from '@/types/database'

interface AuthContextType {
  user: User | null
  session: Session | null
  profile: UserProfile | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>
  signOut: () => Promise<void>
  isAdmin: boolean
  isChief: boolean
  isUPOChief: boolean
  isDriver: boolean
  canViewStats: boolean
  profileError: string | null
  refreshProfile: () => Promise<void>
  accessibleUnitIds: string[]
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [accessibleUnitIds, setAccessibleUnitIds] = useState<string[]>([])

  const fetchProfile = async (userId: string) => {
    try {
      const { data: profileData, error: profileError } = await supabase
        .from('users_profiles')
        .select('*, unit:units(*)')
        .eq('id', userId)
        .single()

      if (profileError) {
        console.error('Ошибка загрузки профиля:', profileError)
        setProfileError(profileError.message)
        setProfile(null)
        setAccessibleUnitIds([])
        return
      }
      setProfileError(null)
      setProfile(profileData as UserProfile)

      const ids: string[] = []

      // Для upo_chief — доступ ко всем активным подразделениям
      if (profileData?.role === 'upo_chief') {
        const { data: allUnits } = await supabase
          .from('units')
          .select('id')
          .eq('is_active', true)
        if (allUnits) {
          for (const u of allUnits) {
            if (u.id && !ids.includes(u.id)) ids.push(u.id)
          }
        }
      } else {
        // Для остальных — только своё подразделение
        if (profileData?.unit_id) ids.push(profileData.unit_id)
      }

      const { data: accessData } = await supabase
        .from('user_unit_access')
        .select('unit_id')
        .eq('user_id', userId)

      if (accessData) {
        for (const row of accessData) {
          if (row.unit_id && !ids.includes(row.unit_id)) {
            ids.push(row.unit_id)
          }
        }
      }

      setAccessibleUnitIds(ids)
    } catch (err) {
      console.error('Ошибка в fetchProfile:', err)
      setProfileError(String(err))
    }
  }

  const refreshProfile = async () => {
    if (user) await fetchProfile(user.id)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfile(session.user.id).finally(() => setLoading(false))
      } else {
        setLoading(false)
      }
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        setTimeout(() => fetchProfile(session.user.id), 0)
      } else {
        setProfile(null)
        setAccessibleUnitIds([])
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error: error as Error | null }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setProfile(null)
    setAccessibleUnitIds([])
  }

  const value: AuthContextType = {
    user,
    session,
    profile,
    loading,
    signIn,
    signOut,
    isAdmin: profile?.role === 'admin',
    isChief: profile?.role === 'chief',
    isUPOChief: profile?.role === 'upo_chief',
    isDriver: profile?.role === 'driver',
    canViewStats: ['admin', 'upo_chief', 'chief', 'deputy', 'driver'].includes(profile?.role ?? ''),
    profileError,
    refreshProfile,
    accessibleUnitIds,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
