import { useEffect, useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { getBuilderSession } from '#/lib/site-builder'
import {
  buildPreviewDocument,
  BUILDER_PREVIEW_CHANNEL,
  BUILDER_PREVIEW_STATE_KEY,
  defaultSite,
} from '#/lib/builder-studio'

const searchSchema = z.object({
  builderId: z.string().optional(),
})

type BuilderImage = Awaited<ReturnType<typeof getBuilderSession>>['images'][number]

export const Route = createFileRoute('/builder-preview')({
  validateSearch: searchSchema,
  component: BuilderPreviewPage,
})

function BuilderPreviewPage() {
  const { builderId } = Route.useSearch()
  const [site, setSite] = useState(defaultSite)
  const [images, setImages] = useState<BuilderImage[]>([])

  useEffect(() => {
    const stored = window.localStorage.getItem(BUILDER_PREVIEW_STATE_KEY)

    if (stored) {
      try {
        const parsed = JSON.parse(stored) as {
          site?: typeof defaultSite
          images?: BuilderImage[]
        }

        if (parsed.site) {
          setSite(parsed.site)
        }

        if (parsed.images) {
          setImages(parsed.images)
        }
      } catch {
        // Ignore malformed local preview state.
      }
    }
  }, [])

  useEffect(() => {
    if (!builderId) {
      return
    }

    void getBuilderSession({ data: { builderId } })
      .then((session) => {
        setSite({
          title: session.title || defaultSite.title,
          html: session.current.html || defaultSite.html,
          css: session.current.css || defaultSite.css,
          js: session.current.js || defaultSite.js,
        })
        setImages(session.images)
      })
      .catch(() => {
        // Fall back to local state only.
      })
  }, [builderId])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== BUILDER_PREVIEW_STATE_KEY || !event.newValue) {
        return
      }

      try {
        const parsed = JSON.parse(event.newValue) as {
          site?: typeof defaultSite
          images?: BuilderImage[]
        }

        if (parsed.site) {
          setSite(parsed.site)
        }

        if (parsed.images) {
          setImages(parsed.images)
        }
      } catch {
        // Ignore malformed sync payloads.
      }
    }

    window.addEventListener('storage', onStorage)

    let channel: BroadcastChannel | null = null

    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(BUILDER_PREVIEW_CHANNEL)
      channel.onmessage = (event: MessageEvent) => {
        const payload = event.data as {
          site?: typeof defaultSite
          images?: BuilderImage[]
        }

        if (payload.site) {
          setSite(payload.site)
        }

        if (payload.images) {
          setImages(payload.images)
        }
      }
    }

    return () => {
      window.removeEventListener('storage', onStorage)
      channel?.close()
    }
  }, [])

  const preview = useMemo(
    () => buildPreviewDocument(site.html, site.css, site.js),
    [site.css, site.html, site.js],
  )

  return (
    <main className="min-h-screen bg-[#f8efe2] p-4 text-[#3f2a15] dark:bg-[#120d08] dark:text-[#f7e7ce]">
      <div className="mx-auto flex min-h-[calc(100vh-2rem)] max-w-[1600px] flex-col overflow-hidden rounded-[2rem] border border-[rgba(180,83,9,0.14)] bg-[rgba(255,251,235,0.92)] shadow-[0_30px_100px_rgba(146,64,14,0.12)] dark:border-white/8 dark:bg-[rgba(22,16,9,0.94)] dark:shadow-[0_30px_100px_rgba(0,0,0,0.35)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(180,83,9,0.14)] px-5 py-4 dark:border-white/8">
          <div>
            <p className="m-0 text-xs uppercase tracking-[0.22em] text-[#9a6c34] dark:text-[#d1aa76]">
              Separate Preview
            </p>
            <h1 className="mt-2 text-2xl font-semibold">{site.title}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {images.map((image) => (
              <div
                key={`${image.key}-${image.provider}`}
                className="rounded-full border border-[rgba(180,83,9,0.16)] bg-white/70 px-3 py-1.5 text-xs text-[#7a5f45] dark:border-white/10 dark:bg-white/5 dark:text-[#d6c0a6]"
              >
                {image.key}: {image.provider}
              </div>
            ))}
          </div>
        </div>
        <div className="flex-1 bg-white">
          <iframe
            title="Builder preview window"
            srcDoc={preview}
            className="h-[calc(100vh-7rem)] w-full border-0"
            sandbox="allow-scripts allow-modals"
          />
        </div>
      </div>
    </main>
  )
}
