import Groq from 'groq-sdk'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getClient } from '#/db'

export type ChatRole = 'user' | 'assistant'

export interface ChatMessageRecord {
  id: string
  role: ChatRole
  content: string
  createdAt: string
}

const sendMessageInput = z.object({
  chatId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(4000),
})

const getMessagesInput = z.object({
  chatId: z.string().uuid(),
})

let tablesEnsured = false

async function getSql() {
  const sql = await getClient()

  if (!sql) {
    throw new Error('Missing database connection. Set `NEON_DB` in your env.')
  }

  if (!tablesEnsured) {
    await sql.transaction([
      sql`
        CREATE TABLE IF NOT EXISTS chat_sessions (
          id UUID PRIMARY KEY,
          title VARCHAR(120) NOT NULL DEFAULT 'New chat',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      sql`
        CREATE TABLE IF NOT EXISTS chat_messages (
          id UUID PRIMARY KEY,
          chat_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
          role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
          content TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      sql`
        CREATE INDEX IF NOT EXISTS chat_messages_chat_id_created_at_idx
          ON chat_messages (chat_id, created_at)
      `,
    ])

    tablesEnsured = true
  }

  return sql
}

function getGroqClient() {
  const apiKey = process.env.GROQ_API_KEY

  if (!apiKey) {
    throw new Error(
      'Missing AI API key. Set `GROQ_API_KEY` in your env to enable chat.',
    )
  }

  return new Groq({ apiKey })
}

function buildTitle(message: string) {
  return message.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat'
}

function formatAssistantFailure(error: unknown) {
  if (error instanceof Groq.APIError) {
    if (error.status === 429) {
      return 'Groq rejected the request because the current account has no available quota or hit a rate limit. Check billing and limits for this API key, then try again.'
    }

    if (error.status === 401) {
      return 'Groq rejected the API key. Check `GROQ_API_KEY` and try again.'
    }

    return `Groq returned an error${error.status ? ` (${error.status})` : ''}. Please try again in a moment.`
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'The assistant could not respond right now. Please try again.'
}

async function readMessages(chatId: string) {
  const sql = await getSql()
  const rows = (await sql`
    SELECT id, role, content, created_at
    FROM chat_messages
    WHERE chat_id = ${chatId}
    ORDER BY created_at ASC, id ASC
  `) as Array<{
    id: string
    role: ChatRole
    content: string
    created_at: string
  }>

  return rows.map((row) => ({
    id: String(row.id),
    role: row.role as ChatRole,
    content: String(row.content),
    createdAt: new Date(String(row.created_at)).toISOString(),
  }))
}

export const getChatMessages = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => getMessagesInput.parse(input))
  .handler(async ({ data }) => {
    return readMessages(data.chatId)
  })

export const sendChatMessage = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => sendMessageInput.parse(input))
  .handler(async ({ data }) => {
    const sql = await getSql()
    const groq = getGroqClient()
    const chatId = data.chatId ?? crypto.randomUUID()

    const existingSession = (await sql`
      SELECT id
      FROM chat_sessions
      WHERE id = ${chatId}
      LIMIT 1
    `) as Array<{ id: string }>

    if (!existingSession.length) {
      await sql`
        INSERT INTO chat_sessions (id, title)
        VALUES (${chatId}, ${buildTitle(data.message)})
      `
    }

    const userMessageId = crypto.randomUUID()

    await sql`
      INSERT INTO chat_messages (id, chat_id, role, content)
      VALUES (${userMessageId}, ${chatId}, 'user', ${data.message})
    `

    const history = await readMessages(chatId)

    let assistantReply = 'I could not generate a response just now.'

    try {
      const completion = await groq.chat.completions.create({
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content:
              'You are a senior web product assistant. Help the user design, plan, and improve websites with concrete advice on layout, content hierarchy, UX, HTML, CSS, JavaScript, responsive behavior, accessibility, and conversion strategy. Be practical, specific, and concise. When the user is building a site, think like a strong designer and front-end developer, not a generic chatbot.',
          },
          ...history.map((message) => ({
            role: message.role,
            content: message.content,
          })),
        ],
      })

      assistantReply =
        completion.choices[0]?.message?.content?.trim() || assistantReply
    } catch (error) {
      assistantReply = formatAssistantFailure(error)
    }

    await sql`
      INSERT INTO chat_messages (id, chat_id, role, content)
      VALUES (${crypto.randomUUID()}, ${chatId}, 'assistant', ${assistantReply})
    `

    await sql`
      UPDATE chat_sessions
      SET
        updated_at = NOW(),
        title = CASE
          WHEN title = 'New chat' THEN ${buildTitle(data.message)}
          ELSE title
        END
      WHERE id = ${chatId}
    `

    return {
      chatId,
      messages: await readMessages(chatId),
    }
  })
