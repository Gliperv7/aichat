import { useEffect, useState, useTransition } from 'react'
import { LoaderCircle, Send } from 'lucide-react'
import { getChatMessages, sendChatMessage } from '#/lib/chat'

const CHAT_STORAGE_KEY = 'starter-chat-id'

type UiMessage = Awaited<ReturnType<typeof getChatMessages>>[number]

export default function ChatWorkspace() {
  const [isPending, startTransition] = useTransition()
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const [chatId, setChatId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const storedChatId = window.localStorage.getItem(CHAT_STORAGE_KEY)

    if (!storedChatId) {
      return
    }

    setChatId(storedChatId)

    startTransition(async () => {
      try {
        const history = await getChatMessages({ data: { chatId: storedChatId } })
        setMessages(history)
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Could not load chat history.',
        )
      }
    })
  }, [])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const trimmed = input.trim()

    if (!trimmed || isPending) {
      return
    }

    setError(null)
    setInput('')

    startTransition(async () => {
      try {
        const response = await sendChatMessage({
          data: {
            chatId: chatId ?? undefined,
            message: trimmed,
          },
        })

        setChatId(response.chatId)
        setMessages(response.messages)
        window.localStorage.setItem(CHAT_STORAGE_KEY, response.chatId)
      } catch (err) {
        setInput(trimmed)
        setError(
          err instanceof Error ? err.message : 'Could not send your message.',
        )
      }
    })
  }

  return (
    <main className="page-wrap flex min-h-[calc(100vh-7rem)] flex-col px-4 py-6">
      <section className="island-shell flex min-h-[calc(100vh-10rem)] flex-1 flex-col overflow-hidden rounded-[2rem]">
        <div className="border-b border-[var(--line)] px-6 py-5">
          <p className="island-kicker mb-2">AI Chat</p>
          <h1 className="display-title m-0 text-3xl text-[var(--sea-ink)] sm:text-5xl">
            Full-screen assistant workspace
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-[var(--sea-ink-soft)] sm:text-base">
            Messages are saved in Neon, so you can refresh the page and keep the
            same conversation.
          </p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          {!messages.length ? (
            <div className="mx-auto max-w-2xl rounded-[1.75rem] border border-dashed border-[var(--line)] bg-white/40 px-6 py-8 text-center text-[var(--sea-ink-soft)]">
              Ask anything to start a new chat.
            </div>
          ) : null}

          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex ${
                message.role === 'assistant' ? 'justify-start' : 'justify-end'
              }`}
            >
              <div
                className={`max-w-[min(52rem,92%)] rounded-[1.75rem] px-5 py-4 text-sm leading-7 shadow-[0_14px_28px_rgba(23,58,64,0.08)] sm:text-base ${
                  message.role === 'assistant'
                    ? 'border border-[var(--line)] bg-white/85 text-[var(--sea-ink)]'
                    : 'bg-[linear-gradient(135deg,var(--lagoon),var(--lagoon-deep))] text-white'
                }`}
              >
                {message.content}
              </div>
            </div>
          ))}

          {isPending ? (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/80 px-4 py-2 text-sm text-[var(--sea-ink-soft)]">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Thinking...
              </div>
            </div>
          ) : null}
        </div>

        <div className="border-t border-[var(--line)] px-4 py-4 sm:px-6">
          <form onSubmit={handleSubmit} className="space-y-3">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Type your message..."
              className="min-h-32 w-full resize-none rounded-[1.5rem] border border-[var(--line)] bg-white/80 px-5 py-4 text-sm text-[var(--sea-ink)] outline-none transition focus:border-[var(--lagoon-deep)] focus:ring-2 focus:ring-[rgba(79,184,178,0.22)] sm:text-base"
            />

            <div className="flex items-center justify-between gap-3">
              <div className="min-h-6 text-sm text-[#b54747]">
                {error || ''}
              </div>
              <button
                type="submit"
                disabled={!input.trim() || isPending}
                className="inline-flex items-center gap-2 rounded-full bg-[linear-gradient(135deg,var(--lagoon),var(--lagoon-deep))] px-5 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </div>
          </form>
        </div>
      </section>
    </main>
  )
}
