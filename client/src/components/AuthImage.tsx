import { ImageOff, Maximize2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api/client'

interface AuthImageProps {
  imageUrl: string | null | undefined
  alt: string
  className?: string
  zoomable?: boolean
}

interface LoadState {
  forUrl: string | null
  src: string | null
  failed: boolean
}

export function AuthImage({ imageUrl, alt, className = '', zoomable = false }: AuthImageProps) {
  const [state, setState] = useState<LoadState>({ forUrl: null, src: null, failed: false })
  const [zoomed, setZoomed] = useState(false)

  useEffect(() => {
    if (!imageUrl) return

    const controller = new AbortController()
    let objectUrl: string | null = null

    api
      .fetchReceiptImageBlob(imageUrl, controller.signal)
      .then((url) => {
        objectUrl = url
        setState({ forUrl: imageUrl, src: url, failed: false })
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ forUrl: imageUrl, src: null, failed: true })
        }
      })

    return () => {
      controller.abort()
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [imageUrl])

  if (!imageUrl) return null

  const loading = state.forUrl !== imageUrl
  const failed = !loading && (state.failed || !state.src)
  const src = !loading ? state.src : null

  if (loading) {
    return (
      <div
        className={`animate-pulse bg-stone-200/80 ${className}`}
        aria-label="Loading receipt image"
      />
    )
  }

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-stone-100 text-stone-400 ${className}`}
      >
        <ImageOff className="h-6 w-6" />
        <span className="text-xs">Image unavailable</span>
      </div>
    )
  }

  return (
    <>
      <div className="group relative overflow-hidden">
        <img src={src} alt={alt} className={className} />
        {zoomable && (
          <button
            type="button"
            onClick={() => setZoomed(true)}
            aria-label="Enlarge receipt photo"
            className="absolute right-2 bottom-2 flex items-center gap-1 rounded-lg bg-stone-900/75 px-2.5 py-1.5 text-xs font-medium text-white opacity-90 shadow backdrop-blur-xs transition hover:bg-stone-900 md:opacity-0 md:group-hover:opacity-100"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Zoom
          </button>
        )}
      </div>

      {zoomed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Receipt photo preview"
          onClick={() => setZoomed(false)}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/85 p-4 backdrop-blur-xs"
        >
          <button
            type="button"
            onClick={() => setZoomed(false)}
            aria-label="Close receipt preview"
            className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={src}
            alt={alt}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  )
}
