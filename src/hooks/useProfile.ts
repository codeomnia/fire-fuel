import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export interface Profile {
  id: string
  full_name: string | null
  role: string | null
}

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user || cancelled) {
        if (!cancelled) setLoading(false)
        return
      }

      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', user.id)
        .maybeSingle()

      if (!cancelled) {
        setProfile(data ?? null)
        setLoading(false)
      }
    })

    return () => { cancelled = true }
  }, [])

  return { profile, loading }
}
