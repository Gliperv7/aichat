import { useEffect, useMemo, useState, useTransition } from 'react'
import {
  Bot,
  Clipboard,
  Code2,
  Eye,
  ExternalLink,
  LayoutTemplate,
  LoaderCircle,
  RefreshCcw,
  Send,
  Sparkles,
} from 'lucide-react'
import {
  generateSiteBuilder,
  getBuilderSession,
  saveBuilderDraft,
} from '#/lib/site-builder'
import {
  buildPreviewDocument,
  type BuilderQualityMode,
  BUILDER_PREVIEW_CHANNEL,
  BUILDER_PREVIEW_STATE_KEY,
  BUILDER_STORAGE_KEY,
  defaultSite,
  QUICK_PROMPTS,
} from '#/lib/builder-studio'

type BuilderMessage = {
  role: 'user' | 'assistant'
  content: string
}

type CodeTab = 'html' | 'css' | 'js'
type BuilderImage = Awaited<ReturnType<typeof generateSiteBuilder>>['images'][number]

function readBuilderDraft() {
  const stored = window.localStorage.getItem(BUILDER_STORAGE_KEY)

  if (!stored) {
    return null
  }

  try {
    const parsed = JSON.parse(stored) as {
      builderId?: string
      messages?: BuilderMessage[]
      site?: typeof defaultSite
      activeTab?: CodeTab
      images?: BuilderImage[]
      qualityMode?: BuilderQualityMode
    }

    const normalizedMessages = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter(
            (message): message is BuilderMessage =>
              Boolean(message) &&
              (message.role === 'user' || message.role === 'assistant') &&
              typeof message.content === 'string',
          )
      : undefined

    const normalizedSite = parsed.site
      ? {
          title:
            typeof parsed.site.title === 'string' && parsed.site.title.trim()
              ? parsed.site.title
              : defaultSite.title,
          html:
            typeof parsed.site.html === 'string'
              ? parsed.site.html
              : defaultSite.html,
          css:
            typeof parsed.site.css === 'string'
              ? parsed.site.css
              : defaultSite.css,
          js:
            typeof parsed.site.js === 'string' ? parsed.site.js : defaultSite.js,
        }
      : undefined

    const normalizedImages = Array.isArray(parsed.images)
      ? parsed.images.filter(
          (image): image is BuilderImage =>
            Boolean(image) &&
            typeof image.key === 'string' &&
            typeof image.provider === 'string' &&
            typeof image.url === 'string',
        )
      : undefined

    return {
      builderId: parsed.builderId,
      messages: normalizedMessages,
      site: normalizedSite,
      activeTab:
        parsed.activeTab === 'html' ||
        parsed.activeTab === 'css' ||
        parsed.activeTab === 'js'
          ? parsed.activeTab
          : undefined,
      images: normalizedImages,
      qualityMode:
        parsed.qualityMode === 'standard' ||
        parsed.qualityMode === 'strict-premium'
          ? parsed.qualityMode
          : undefined,
    }
  } catch {
    window.localStorage.removeItem(BUILDER_STORAGE_KEY)
    return null
  }
}

function copyText(value: string) {
  return navigator.clipboard.writeText(value)
}

export default function BuilderStudio() {
  const [builderId, setBuilderId] = useState<string | null>(null)
  const [messages, setMessages] = useState<BuilderMessage[]>([
    {
      role: 'assistant',
      content:
        'Describe the site you want to build. I will generate a sharper concept, clean code, and a live preview you can refine immediately.',
    },
  ])
  const [prompt, setPrompt] = useState('')
  const [activeTab, setActiveTab] = useState<CodeTab>('html')
  const [site, setSite] = useState(defaultSite)
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [images, setImages] = useState<BuilderImage[]>([])
  const [didHydrate, setDidHydrate] = useState(false)
  const [copyStatus, setCopyStatus] = useState<string | null>(null)
  const [qualityMode, setQualityMode] =
    useState<BuilderQualityMode>('strict-premium')

  useEffect(() => {
    const parsed = readBuilderDraft()

    if (parsed?.builderId) {
      setBuilderId(parsed.builderId)
    }

    if (parsed?.messages?.length) {
      setMessages(parsed.messages)
    }

    if (parsed?.site) {
      setSite(parsed.site)
    }

    if (parsed?.activeTab) {
      setActiveTab(parsed.activeTab)
    }

    if (parsed?.images) {
      setImages(parsed.images)
    }

    if (parsed?.qualityMode) {
      setQualityMode(parsed.qualityMode)
    }

    setDidHydrate(true)
  }, [])

  useEffect(() => {
    if (!didHydrate) {
      return
    }

    window.localStorage.setItem(
      BUILDER_STORAGE_KEY,
      JSON.stringify({
        builderId,
        messages,
        site,
        activeTab,
        images,
        qualityMode,
      }),
    )
    window.localStorage.setItem(
      BUILDER_PREVIEW_STATE_KEY,
      JSON.stringify({ builderId, site, images }),
    )

    const payload = { builderId, site, images }

    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(BUILDER_PREVIEW_CHANNEL)
      channel.postMessage(payload)
      channel.close()
    }
  }, [activeTab, builderId, didHydrate, images, messages, qualityMode, site])

  useEffect(() => {
    if (!didHydrate || !builderId) {
      return
    }

    startTransition(async () => {
      try {
        const session = await getBuilderSession({ data: { builderId } })

        setMessages((current) =>
          session.messages.length
            ? session.messages
                .filter((message) => typeof message.content === 'string')
                .map((message) => ({
                  role: message.role,
                  content: message.content,
                }))
            : current,
        )
        setSite({
          title: session.title || defaultSite.title,
          html: session.current.html || defaultSite.html,
          css: session.current.css || defaultSite.css,
          js: session.current.js || defaultSite.js,
        })
        setImages(session.images)
      } catch {
        // Keep the local draft if the server snapshot is unavailable.
      }
    })
  }, [builderId, didHydrate])

  useEffect(() => {
    if (!didHydrate || !builderId) {
      return
    }

    const timer = window.setTimeout(() => {
      void saveBuilderDraft({
        data: {
          builderId,
          title: site.title,
          current: {
            html: site.html,
            css: site.css,
            js: site.js,
          },
          images,
        },
      }).catch(() => {
        // Keep the local draft available even if persistence is temporarily unavailable.
      })
    }, 700)

    return () => window.clearTimeout(timer)
  }, [builderId, didHydrate, images, site])

  useEffect(() => {
    if (!copyStatus) {
      return
    }

    const timer = window.setTimeout(() => setCopyStatus(null), 1800)
    return () => window.clearTimeout(timer)
  }, [copyStatus])

  const preview = useMemo(
    () => buildPreviewDocument(site.html, site.css, site.js),
    [site.css, site.html, site.js],
  )

  async function handleGenerate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const trimmedPrompt = prompt.trim()

    if (!trimmedPrompt || isPending) {
      return
    }

    const nextHistory = [...messages, { role: 'user' as const, content: trimmedPrompt }]
    setMessages(nextHistory)
    setPrompt('')
    setError(null)

    startTransition(async () => {
      try {
        const result = await generateSiteBuilder({
          data: {
            builderId: builderId ?? undefined,
            prompt: trimmedPrompt,
            qualityMode,
            history: messages,
            current: {
              html: site.html,
              css: site.css,
              js: site.js,
            },
          },
        })

        setMessages([
          ...nextHistory,
          {
            role: 'assistant',
            content: result.reply,
          },
        ])
        setBuilderId(result.builderId)
        setSite({
          title: result.title,
          html: result.html,
          css: result.css,
          js: result.js,
        })
        setImages(result.images)
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'The builder could not generate a site right now.'

        setError(message)
        setMessages([
          ...nextHistory,
          {
            role: 'assistant',
            content: message,
          },
        ])
      }
    })
  }

  function handlePromptPreset(value: string) {
    setPrompt(value)
  }

  function handleResetCanvas() {
    setSite(defaultSite)
    setImages([])
    setActiveTab('html')
    setCopyStatus('Canvas reset')
  }

  async function handleCopyCurrentTab() {
    await copyText(site[activeTab])
    setCopyStatus(`${activeTab.toUpperCase()} copied`)
  }

  async function handleCopyDocument() {
    await copyText(preview)
    setCopyStatus('Full page copied')
  }

  function handleOpenPreviewWindow() {
    const path = builderId
      ? `/builder-preview?builderId=${builderId}`
      : '/builder-preview'

    window.open(
      path,
      'gliperv7-builder-preview',
      'popup=yes,width=1280,height=900,resizable=yes,scrollbars=yes',
    )
  }

  return (
    <main className="px-4 py-6">
      <section className="builder-shell mx-auto flex min-h-[calc(100vh-7rem)] w-full max-w-[1840px] flex-col overflow-hidden rounded-[2rem] border border-[var(--line)] bg-[linear-gradient(180deg,rgba(255,252,242,0.96),rgba(255,247,237,0.92))] text-[var(--sea-ink)] shadow-[0_40px_120px_rgba(146,64,14,0.14)] dark:bg-[linear-gradient(180deg,rgba(20,14,8,0.97),rgba(27,18,10,0.93))] dark:text-[var(--sea-ink)] dark:shadow-[0_40px_120px_rgba(0,0,0,0.42)] lg:min-h-[calc(100vh-8rem)]">
        <div className="flex flex-col gap-5 border-b border-[var(--line)] px-5 py-5 dark:border-white/8">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-4xl">
              <p className="builder-kicker mb-2">Builder Studio</p>
              <h1 className="m-0 text-3xl font-semibold tracking-tight text-[var(--sea-ink)] dark:text-white sm:text-5xl">
                Prompt, edit code, preview in a separate window.
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-7 text-[var(--sea-ink-soft)] dark:text-white/60 sm:text-base">
                Use the left panel for strategy and prompts, the center panel for
                source control, and the right panel for fast visual QA. The preview
                can also pop out into its own window while you keep editing here.
              </p>
            </div>

              <div className="grid gap-3 rounded-[1.5rem] border border-[var(--line)] bg-white/75 px-4 py-4 dark:border-white/8 dark:bg-white/4 sm:grid-cols-2 xl:min-w-[30rem] xl:grid-cols-4">
              <div>
                <p className="m-0 text-xs uppercase tracking-[0.22em] text-[var(--sea-ink-soft)]/70 dark:text-white/35">
                  Output
                </p>
                <p className="mt-2 text-sm font-semibold text-[var(--sea-ink)] dark:text-white/85">
                  HTML + CSS + JS
                </p>
              </div>
              <div>
                <p className="m-0 text-xs uppercase tracking-[0.22em] text-[var(--sea-ink-soft)]/70 dark:text-white/35">
                  Session
                </p>
                <p className="mt-2 truncate text-sm font-semibold text-[var(--sea-ink)] dark:text-white/85">
                  {builderId ? 'Synced to Neon' : 'Local draft'}
                </p>
              </div>
              <div>
                <p className="m-0 text-xs uppercase tracking-[0.22em] text-[var(--sea-ink-soft)]/70 dark:text-white/35">
                  Quality
                </p>
                <p className="mt-2 truncate text-sm font-semibold text-[var(--sea-ink)] dark:text-white/85">
                  {qualityMode === 'strict-premium' ? 'Strict premium' : 'Standard'}
                </p>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleOpenPreviewWindow}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[rgba(180,83,9,0.18)] bg-[linear-gradient(135deg,#fbbf24,#d97706)] px-4 py-2.5 text-sm font-semibold text-white transition hover:-translate-y-0.5"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open preview
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-2 flex rounded-full border border-[var(--line)] bg-white/85 p-1 dark:border-white/8 dark:bg-white/4">
              {(['standard', 'strict-premium'] as BuilderQualityMode[]).map(
                (mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setQualityMode(mode)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] transition ${
                      qualityMode === mode
                        ? 'bg-[linear-gradient(135deg,#fbbf24,#d97706)] text-white'
                        : 'text-[var(--sea-ink-soft)] hover:text-[var(--sea-ink)] dark:text-white/60 dark:hover:text-white'
                    }`}
                  >
                    {mode === 'strict-premium' ? 'Strict premium' : 'Standard'}
                  </button>
                ),
              )}
            </div>
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => handlePromptPreset(item)}
                className="rounded-full border border-[var(--line)] bg-white/70 px-3 py-2 text-left text-xs font-medium text-[var(--sea-ink-soft)] transition hover:border-[rgba(180,83,9,0.28)] hover:bg-white dark:border-white/8 dark:bg-white/4 dark:text-white/65 dark:hover:bg-white/7"
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {images.length ? (
          <div className="flex flex-wrap gap-2 border-b border-[var(--line)] px-5 py-3 dark:border-white/8">
            {images.map((image) => (
              <div
                key={`${image.key}-${image.provider}`}
                className="rounded-full border border-[var(--line)] bg-white/75 px-3 py-1.5 text-xs text-[var(--sea-ink-soft)] dark:border-white/10 dark:bg-white/5 dark:text-white/65"
              >
                {image.key}: {image.provider}
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid flex-1 gap-px bg-[var(--line)]/50 dark:bg-white/8 lg:grid-cols-[0.95fr_1.05fr_1.1fr]">
          <section className="builder-panel flex min-h-[28rem] flex-col bg-[#fffaf0] dark:bg-[#161009]">
            <div className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-4 dark:border-white/8">
              <div className="rounded-2xl bg-[rgba(245,158,11,0.14)] p-2 text-[var(--lagoon-deep)] dark:bg-[rgba(245,158,11,0.14)] dark:text-[var(--lagoon-deep)]">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <p className="m-0 text-sm font-semibold text-[var(--sea-ink)] dark:text-white">
                  Prompt chat
                </p>
                <p className="m-0 text-xs text-[var(--sea-ink-soft)] dark:text-white/45">
                  Ask for new sections, stronger art direction, or cleaner UX.
                </p>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={`flex ${message.role === 'assistant' ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-[1.4rem] px-4 py-3 text-sm leading-7 ${
                      message.role === 'assistant'
                        ? 'border border-[var(--line)] bg-white/85 text-[var(--sea-ink)] dark:bg-[rgba(255,248,235,0.06)] dark:text-[var(--sea-ink)]'
                        : 'bg-[linear-gradient(135deg,#fbbf24,#f59e0b)] text-[#4a2a03] dark:bg-[linear-gradient(135deg,#fbbf24,#d97706)] dark:text-[#fff3df]'
                    }`}
                  >
                    {message.content}
                  </div>
                </div>
              ))}

              {isPending ? (
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/80 px-3 py-2 text-sm text-[var(--sea-ink-soft)] dark:bg-[rgba(255,248,235,0.06)] dark:text-[var(--sea-ink-soft)]">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Generating site system...
                </div>
              ) : null}
            </div>

            <form onSubmit={handleGenerate} className="border-t border-[var(--line)] px-4 py-4 dark:border-white/8">
              <div className="rounded-[1.6rem] border border-[var(--line)] bg-white/75 p-3 dark:bg-[rgba(255,248,235,0.05)]">
                <textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="Example: Build a bold coffee ecommerce landing page with product cards, testimonials, a sticky buy CTA, and warm editorial photography."
                  className="min-h-36 w-full resize-none border-0 bg-transparent text-sm leading-7 text-[var(--sea-ink)] outline-none placeholder:text-[var(--sea-ink-soft)]/55 dark:text-[var(--sea-ink)] dark:placeholder:text-[var(--sea-ink-soft)]/45"
                />

                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="text-sm text-[#c25555]">{error || copyStatus || ''}</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetCanvas}
                      className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/90 px-4 py-2.5 text-sm font-semibold text-[var(--sea-ink)] transition hover:-translate-y-0.5 dark:border-white/10 dark:bg-white/5 dark:text-white/80"
                    >
                      <RefreshCcw className="h-4 w-4" />
                      Reset
                    </button>
                    <button
                      type="submit"
                      disabled={!prompt.trim() || isPending}
                      className="inline-flex items-center gap-2 rounded-full bg-[linear-gradient(135deg,#fbbf24,#d97706)] px-4 py-2.5 text-sm font-semibold text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" />
                      Generate
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </section>

          <section className="builder-panel flex min-h-[28rem] flex-col bg-[#fffdf8] dark:bg-[#130d08]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-4 dark:border-white/8">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-[rgba(245,158,11,0.14)] p-2 text-[var(--lagoon-deep)] dark:bg-[rgba(245,158,11,0.14)] dark:text-[var(--lagoon-deep)]">
                  <LayoutTemplate className="h-4 w-4" />
                </div>
                <div>
                  <p className="m-0 text-sm font-semibold text-[var(--sea-ink)] dark:text-white">
                    Code output
                  </p>
                  <p className="m-0 text-xs text-[var(--sea-ink-soft)] dark:text-white/45">
                    Edit the generated source and keep the preview in sync.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-full border border-[var(--line)] bg-white/85 p-1 dark:bg-[rgba(255,248,235,0.05)]">
                  {(['html', 'css', 'js'] as CodeTab[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] transition ${
                        activeTab === tab
                          ? 'bg-[var(--lagoon)] text-white'
                          : 'text-[var(--sea-ink-soft)] hover:text-[var(--sea-ink)] dark:text-[var(--sea-ink-soft)] dark:hover:text-[var(--sea-ink)]'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCopyCurrentTab}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/85 px-3 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--sea-ink-soft)] transition hover:text-[var(--sea-ink)] dark:border-white/10 dark:bg-[rgba(255,248,235,0.05)] dark:text-white/70"
                >
                  <Clipboard className="h-3.5 w-3.5" />
                  Copy tab
                </button>
              </div>
            </div>

            <div className="border-b border-[var(--line)] px-4 py-3 dark:border-white/8">
              <label className="flex items-center gap-3 text-sm text-[var(--sea-ink-soft)] dark:text-white/60">
                <Code2 className="h-4 w-4" />
                <span>Project title</span>
                <input
                  value={site.title}
                  onChange={(event) =>
                    setSite((current) => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                  className="min-w-0 flex-1 rounded-full border border-[var(--line)] bg-white/85 px-4 py-2 text-sm text-[var(--sea-ink)] outline-none dark:border-white/10 dark:bg-[rgba(255,248,235,0.05)] dark:text-white"
                />
              </label>
            </div>

            <div className="flex-1 p-4">
              <textarea
                value={site[activeTab]}
                onChange={(event) =>
                  setSite((current) => ({
                    ...current,
                    [activeTab]: event.target.value,
                  }))
                }
                spellCheck={false}
                className="h-full min-h-[28rem] w-full rounded-[1.4rem] border border-[var(--line)] bg-white p-4 font-mono text-[13px] leading-7 text-[#5b3415] outline-none dark:bg-[#181109] dark:text-[#f7e7ce]"
              />
            </div>
          </section>

          <section className="builder-panel flex min-h-[28rem] flex-col bg-[#fffaf2] dark:bg-[#171008]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-4 dark:border-white/8">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-[rgba(245,158,11,0.14)] p-2 text-[var(--lagoon-deep)] dark:bg-[rgba(245,158,11,0.14)] dark:text-[var(--lagoon-deep)]">
                  <Eye className="h-4 w-4" />
                </div>
                <div>
                  <p className="m-0 text-sm font-semibold text-[var(--sea-ink)] dark:text-white">
                    Live preview
                  </p>
                  <p className="m-0 text-xs text-[var(--sea-ink-soft)] dark:text-white/45">
                    Rendered from the current HTML, CSS, and JS in real time.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/85 px-3 py-1.5 text-xs uppercase tracking-[0.2em] text-[var(--sea-ink-soft)] dark:bg-[rgba(255,248,235,0.05)] dark:text-[var(--sea-ink-soft)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  instant sync
                </div>
                <button
                  type="button"
                  onClick={handleCopyDocument}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/85 px-3 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--sea-ink-soft)] transition hover:text-[var(--sea-ink)] dark:border-white/10 dark:bg-[rgba(255,248,235,0.05)] dark:text-white/70"
                >
                  <Clipboard className="h-3.5 w-3.5" />
                  Copy page
                </button>
                <button
                  type="button"
                  onClick={handleOpenPreviewWindow}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/85 px-3 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--sea-ink-soft)] transition hover:text-[var(--sea-ink)] dark:border-white/10 dark:bg-[rgba(255,248,235,0.05)] dark:text-white/70"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Separate window
                </button>
              </div>
            </div>

            <div className="flex-1 p-4">
              <div className="h-full overflow-hidden rounded-[1.5rem] border border-white/10 bg-white shadow-[0_20px_60px_rgba(0,0,0,0.32)]">
                <iframe
                  title="Generated website preview"
                  srcDoc={preview}
                  className="h-full min-h-[28rem] w-full bg-white"
                  sandbox="allow-scripts allow-modals"
                />
              </div>
            </div>
          </section>
        </div>
      </section>
    </main>
  )
}
