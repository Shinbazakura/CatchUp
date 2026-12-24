import { Loader2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppData } from '../context/AppDataContext'
import { useToast } from '../context/ToastContext'

const SHARE_CACHE_NAME = 'catchup-share-target-v1'

export function ShareTargetPage() {
  const { uploadReceipts } = useAppData()
  const { addToast } = useToast()
  const navigate = useNavigate()
  const ranRef = useRef(false)

  useEffect(() => {
    if (ranRef.current) return
    ranRef.current = true

    async function ingestSharedPhotos() {
      try {
        if (!('caches' in window)) {
          navigate('/inbox', { replace: true })
          return
        }

        const cache = await caches.open(SHARE_CACHE_NAME)
        const keys = await cache.keys()
        const files: File[] = []

        for (const req of keys) {
          const res = await cache.match(req)
          if (!res) continue
          const blob = await res.blob()
          const encodedName = res.headers.get('X-Original-Filename') || 'shared-receipt.jpg'
          const name = decodeURIComponent(encodedName)
          files.push(new File([blob], name, { type: blob.type || 'image/jpeg' }))
          await cache.delete(req)
        }

        if (files.length > 0) {
          await uploadReceipts(files)
        } else {
          addToast('No shared receipt image was found', { variant: 'info' })
        }
      } catch {
        addToast('Could not import shared receipt image', { variant: 'error' })
      } finally {
        navigate('/inbox', { replace: true })
      }
    }

    void ingestSharedPhotos()
  }, [uploadReceipts, addToast, navigate])

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-stone-600 dark:text-stone-300">
      <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      <p className="text-sm font-medium">Importing shared receipt into your Inbox…</p>
    </div>
  )
}
