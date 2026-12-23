import {
  Camera,
  ImagePlus,
  Inbox,
  ListOrdered,
  Loader2,
  PenLine,
  Plus,
  Receipt,
  Settings,
  Wallet,
  X,
} from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { BacklogReviewModal } from './BacklogReviewModal'
import { TransactionModal } from './TransactionModal'

export function Layout() {
  const { user } = useAuth()
  const {
    pendingCount,
    uploading,
    reviewItem,
    setReviewItem,
    manualModalOpen,
    setManualModalOpen,
    uploadReceipts,
  } = useAppData()
  const navigate = useNavigate()

  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return
    setMobileSheetOpen(false)
    const created = await uploadReceipts(files)
    if (created.length > 1) {
      navigate('/backlog')
    }
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
      isActive
        ? 'bg-indigo-50 text-indigo-700'
        : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
    }`

  const mobileTabClass = ({ isActive }: { isActive: boolean }) =>
    `flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium transition ${
      isActive ? 'text-indigo-600' : 'text-stone-500 hover:text-stone-900'
    }`

  return (
    <div className="min-h-screen bg-stone-50 pb-20 md:pb-8">
      {/* Hidden photo upload inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelected}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-stone-200/90 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <NavLink to="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                <Receipt className="h-5 w-5" />
              </span>
              <span className="text-lg font-bold tracking-tight text-stone-900">CatchUp</span>
            </NavLink>

            <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
              <NavLink to="/" end className={navLinkClass}>
                <ListOrdered className="h-4 w-4" />
                Transactions
              </NavLink>
              <NavLink to="/backlog" className={navLinkClass}>
                <Inbox className="h-4 w-4" />
                Backlog
                {pendingCount > 0 && (
                  <span className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                    {pendingCount}
                  </span>
                )}
              </NavLink>
              <NavLink to="/wallets" className={navLinkClass}>
                <Wallet className="h-4 w-4" />
                Wallets
              </NavLink>
              <NavLink to="/settings" className={navLinkClass}>
                <Settings className="h-4 w-4" />
                Settings
              </NavLink>
            </nav>
          </div>

          {/* Desktop Quick Actions */}
          <div className="hidden items-center gap-2.5 md:flex">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 shadow-2xs hover:bg-stone-50 disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              ) : (
                <Camera className="h-4 w-4 text-indigo-600" />
              )}
              Scan Receipt
            </button>
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add Entry
            </button>
          </div>

          {/* Mobile right indicator */}
          <div className="flex items-center gap-2 md:hidden">
            {uploading && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Uploading
              </span>
            )}
            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
              {user?.username}
            </span>
          </div>
        </div>
      </header>

      {/* Main Page Outlet */}
      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-7">
        <Outlet />
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="safe-pb fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 backdrop-blur-xs md:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-around px-2 pt-1">
          <NavLink to="/" end className={mobileTabClass}>
            <ListOrdered className="h-5 w-5" />
            <span>History</span>
          </NavLink>

          <NavLink to="/backlog" className={mobileTabClass}>
            <div className="relative">
              <Inbox className="h-5 w-5" />
              {pendingCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">
                  {pendingCount}
                </span>
              )}
            </div>
            <span>Backlog</span>
          </NavLink>

          <div className="flex flex-1 justify-center">
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              aria-label="Add transaction or scan receipt"
              className="-mt-6 flex h-13 w-13 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 active:scale-95"
            >
              <Plus className="h-6 w-6" />
            </button>
          </div>

          <NavLink to="/wallets" className={mobileTabClass}>
            <Wallet className="h-5 w-5" />
            <span>Wallets</span>
          </NavLink>

          <NavLink to="/settings" className={mobileTabClass}>
            <Settings className="h-5 w-5" />
            <span>Settings</span>
          </NavLink>
        </div>
      </nav>

      {/* Mobile Quick Action Sheet */}
      {mobileSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick actions"
          onClick={() => setMobileSheetOpen(false)}
          className="fixed inset-0 z-50 flex items-end bg-stone-950/50 backdrop-blur-[2px] md:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="safe-pb w-full rounded-t-2xl bg-white p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">Catch up on spending</h2>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close quick actions"
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex w-full items-center gap-3.5 rounded-xl bg-indigo-600 px-4 py-3.5 text-left text-white shadow-xs active:bg-indigo-700"
              >
                <Camera className="h-5 w-5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold">Take Receipt Photo</div>
                  <div className="text-xs text-indigo-100">Open camera & auto-fill via LLM</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center gap-3.5 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3.5 text-left text-stone-900 active:bg-stone-100"
              >
                <ImagePlus className="h-5 w-5 shrink-0 text-indigo-600" />
                <div>
                  <div className="text-sm font-semibold">Upload Receipt Photos</div>
                  <div className="text-xs text-stone-500">Pick one or multiple receipts for Backlog</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileSheetOpen(false)
                  setManualModalOpen(true)
                }}
                className="flex w-full items-center gap-3.5 rounded-xl border border-stone-200 bg-white px-4 py-3.5 text-left text-stone-900 active:bg-stone-50"
              >
                <PenLine className="h-5 w-5 shrink-0 text-stone-600" />
                <div>
                  <div className="text-sm font-semibold">Manual Entry</div>
                  <div className="text-xs text-stone-500">Log an expense or income without a receipt</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Modals */}
      <TransactionModal open={manualModalOpen} onClose={() => setManualModalOpen(false)} />
      <BacklogReviewModal item={reviewItem} onClose={() => setReviewItem(null)} />
    </div>
  )
}
