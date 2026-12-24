import { Loader2 } from 'lucide-react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AppDataProvider } from './context/AppDataContext'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'
import { ToastProvider } from './context/ToastContext'
import { AuthPage } from './pages/AuthPage'
import { BacklogPage } from './pages/BacklogPage'
import { InsightsPage } from './pages/InsightsPage'
import { RecurringPage } from './pages/RecurringPage'
import { SettingsPage } from './pages/SettingsPage'
import { ShareTargetPage } from './pages/ShareTargetPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { WalletsPage } from './pages/WalletsPage'

function ProtectedShell() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-stone-500 dark:bg-stone-950 dark:text-stone-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
        Loading CatchUp…
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  return <Layout />
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <AppDataProvider>
              <Routes>
                <Route path="/login" element={<AuthPage mode="login" />} />
                <Route path="/register" element={<AuthPage mode="register" />} />
                <Route element={<ProtectedShell />}>
                  <Route path="/" element={<TransactionsPage />} />
                  <Route path="/insights" element={<InsightsPage />} />
                  <Route path="/inbox" element={<BacklogPage />} />
                  <Route path="/backlog" element={<Navigate to="/inbox" replace />} />
                  <Route path="/wallets" element={<WalletsPage />} />
                  <Route path="/recurring" element={<RecurringPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/share-target" element={<ShareTargetPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppDataProvider>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ThemeProvider>
  )
}
