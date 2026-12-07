import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import Layout from './components/Layout'
import LoginPage from './pages/LoginPage'
import TripEntryPage from './pages/TripEntryPage'
import TripsJournalPage from './pages/TripsJournalPage'
import VehiclesPage from './pages/VehiclesPage'
import StatsPage from './pages/StatsPage'
import MonthlyAccountingPage from './pages/MonthlyAccountingPage'
import HelpPage from './pages/HelpPage'
import LoadingScreen from './components/LoadingScreen'

function HomeRedirect() {
  const { canViewStats, profile } = useAuth()
  if (!profile) return <LoadingScreen />
  return <Navigate to={canViewStats ? '/stats' : '/trip'} replace />
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()

  if (loading) return <LoadingScreen />
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  const { user, loading } = useAuth()

  if (loading) return <LoadingScreen />

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<HomeRedirect />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="trip" element={<TripEntryPage />} />
        <Route path="trips" element={<TripsJournalPage />} />
        <Route path="vehicles" element={<VehiclesPage />} />
        <Route path="monthly" element={<MonthlyAccountingPage />} />
        <Route path="help" element={<HelpPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
