import Groq from 'groq-sdk'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getClient } from '#/db'

const builderMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
})

const builderCurrentSchema = z.object({
  html: z.string().default(''),
  css: z.string().default(''),
  js: z.string().default(''),
})

const imageQuerySchema = z.object({
  key: z.string().trim().min(1).max(40),
  query: z.string().trim().min(1).max(140),
  orientation: z.enum(['landscape', 'portrait', 'square']).default('landscape'),
})

const resolvedImageSchema = z.object({
  key: z.string(),
  query: z.string(),
  url: z.string(),
  alt: z.string(),
  provider: z.enum(['unsplash', 'pexels', 'pixabay']),
})

const builderPlanSchema = z.object({
  goal: z.string().min(1),
  audience: z.string().min(1),
  style: z.string().min(1),
  structure: z.array(z.string().min(1)).min(3).max(12),
  interactions: z.array(z.string().min(1)).max(8).default([]),
  imageQueries: z.array(imageQuerySchema).max(6).default([]),
})

const generateSiteInput = z.object({
  builderId: z.string().uuid().optional(),
  prompt: z.string().trim().min(1).max(5000),
  qualityMode: z.enum(['standard', 'strict-premium']).default('standard'),
  history: z.array(builderMessageSchema).max(40).default([]),
  current: builderCurrentSchema,
})

const getBuilderInput = z.object({
  builderId: z.string().uuid(),
})

const saveBuilderDraftInput = z.object({
  builderId: z.string().uuid(),
  title: z.string().trim().min(1).max(120).optional(),
  current: builderCurrentSchema,
  images: z.array(resolvedImageSchema).default([]),
})

const siteBuilderOutputSchema = z.object({
  builderId: z.string().uuid(),
  title: z.string().min(1),
  reply: z.string().min(1),
  html: z.string(),
  css: z.string(),
  js: z.string(),
  imageQueries: z.array(imageQuerySchema).default([]),
  images: z.array(resolvedImageSchema).default([]),
})

const builderSessionSchema = z.object({
  builderId: z.string().uuid(),
  title: z.string(),
  messages: z.array(
    z.object({
      id: z.string(),
      role: z.enum(['user', 'assistant']),
      content: z.string(),
      createdAt: z.string(),
    }),
  ),
  current: builderCurrentSchema,
  images: z.array(resolvedImageSchema),
})

export type SiteBuilderOutput = z.infer<typeof siteBuilderOutputSchema>
export type BuilderSessionPayload = z.infer<typeof builderSessionSchema>

type DraftBuilderOutput = Omit<SiteBuilderOutput, 'builderId' | 'images'> & {
  images?: Array<z.infer<typeof resolvedImageSchema>>
}

let builderTablesEnsured = false

const BUILDER_SYSTEM_PROMPT = `You are a senior website designer, front-end developer, UX strategist, and creative director.

Return exactly one raw JSON object and nothing else.

Required output shape:
{
  "title": "short project title",
  "reply": "short explanation of what changed and why",
  "html": "<main>...</main>",
  "css": "body { ... }",
  "js": "const app = ...;",
  "imageQueries": [
    {
      "key": "hero",
      "query": "editorial coffee shop interior",
      "orientation": "landscape"
    }
  ]
}

Hard rules:
- Output JSON only. No markdown, no backticks, no comments outside JSON.
- The stack must always be plain HTML, CSS, and JavaScript.
- HTML must contain only body markup, never a full document.
- CSS and JS must be self-contained and production-ready.
- Keep the output usable in a real browser without extra setup.
- Aim for responsive layouts and practical interactions, but choose the structure that best fits the request.
- Prefer strong visual hierarchy, thoughtful spacing, and intentional typography when appropriate.
- Avoid generic low-effort layouts. Give the page a distinct art direction unless the user asks for something plain.
- Keep dependencies browser-native. Do not use React, Tailwind, Bootstrap, jQuery, or external frameworks in the generated site output.
- If imagery would materially improve the design, include imageQueries and reference them using placeholders like {{image:hero}} in HTML or CSS.
- If iterating on an existing site, evolve the current code rather than replacing everything unless the user clearly asks for a rebuild.

Website quality checklist:
- Start from a clear product or communication goal: conversion, portfolio storytelling, product showcase, booking flow, editorial presence, utility page, or multi-section experience.
- Choose the page structure that best serves the request. It can be minimal, dense, experimental, editorial, or product-led.
- Use balanced whitespace, readable line lengths, and coherent section rhythm.
- Make buttons, cards, and form elements feel designed, not default.
- Add subtle polish with gradients, overlays, hover states, or tasteful motion when useful.
- JavaScript can stay minimal or become richer when the request needs interactivity.
- Make copy concrete and believable instead of placeholder spam.
- When the user gives a niche, reflect that niche in visual style, section names, and tone.`

const BUILDER_PLANNER_PROMPT = `You are planning a website before implementation.

Return exactly one raw JSON object with this shape:
{
  "goal": "what the page should achieve",
  "audience": "who it is for",
  "style": "concise visual direction",
  "structure": ["hero", "feature grid", "testimonial band"],
  "interactions": ["sticky CTA button", "hover lift on cards"],
  "imageQueries": [
    {
      "key": "hero",
      "query": "editorial coffee product still life",
      "orientation": "landscape"
    }
  ]
}

Rules:
- Output JSON only.
- Think like a high-end product designer and front-end lead.
- Choose a structure that fits the request instead of defaulting to the same generic layout.
- Be opinionated, specific, and commercially useful.
- Only include imageQueries when imagery will materially improve the result.`

const BUILDER_REVIEW_PROMPT = `You are reviewing and upgrading website code quality before final delivery.

Return exactly one raw JSON object with the same shape:
{
  "title": "short project title",
  "reply": "short explanation of what changed and why",
  "html": "<main>...</main>",
  "css": "body { ... }",
  "js": "const app = ...;",
  "imageQueries": []
}

Your job:
- Identify weak structure, generic styling, thin section design, awkward spacing, bad copy, or underpowered interactions.
- Rewrite the site into a stronger version, not just tiny edits.
- Keep it in plain HTML, CSS, and JavaScript.
- Preserve the user's intent and the best ideas from the draft.
- Prefer the kind of result a strong website builder model would ship: more intentional, more polished, more believable.`

const STRICT_PREMIUM_PROMPT = `

Strict premium mode is enabled.

Raise the bar:
- Do not return safe starter-looking layouts.
- Push art direction, typography contrast, spacing discipline, and premium section composition.
- Make each section feel authored, not templated.
- Prefer richer hierarchy, better visual cadence, and stronger conversion or storytelling flow.
- Use more convincing copy, stronger card layouts, and better CTA treatment.
- Add meaningful interactions or motion when they improve perceived quality.
- Avoid generic SaaS blocks unless the request truly calls for them.
- The result should feel closer to a premium creative developer build than a generic AI mockup.`

function getGroqClient() {
  const apiKey = process.env.GROQ_API_KEY

  if (!apiKey) {
    throw new Error(
      'Missing AI API key. Set `GROQ_API_KEY` in your env to enable the site builder.',
    )
  }

  return new Groq({ apiKey })
}

async function getSql() {
  const sql = await getClient()

  if (!sql) {
    throw new Error('Missing database connection. Set `NEON_DB` in your env.')
  }

  if (!builderTablesEnsured) {
    await sql.transaction([
      sql`
        CREATE TABLE IF NOT EXISTS builder_sessions (
          id UUID PRIMARY KEY,
          title VARCHAR(120) NOT NULL DEFAULT 'New builder session',
          current_html TEXT NOT NULL DEFAULT '',
          current_css TEXT NOT NULL DEFAULT '',
          current_js TEXT NOT NULL DEFAULT '',
          current_images JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      sql`
        CREATE TABLE IF NOT EXISTS builder_messages (
          id UUID PRIMARY KEY,
          builder_id UUID NOT NULL REFERENCES builder_sessions(id) ON DELETE CASCADE,
          role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
          content TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      sql`
        CREATE INDEX IF NOT EXISTS builder_messages_builder_id_created_at_idx
          ON builder_messages (builder_id, created_at)
      `,
    ])

    builderTablesEnsured = true
  }

  return sql
}

function buildTitle(message: string) {
  return message.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New builder session'
}

function extractJsonPayload(raw: string) {
  const cleaned = raw.trim()

  if (cleaned.startsWith('{')) {
    return cleaned
  }

  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fencedMatch) {
    return fencedMatch[1].trim()
  }

  const firstBrace = cleaned.indexOf('{')
  const lastBrace = cleaned.lastIndexOf('}')

  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1)
  }

  throw new Error('The builder response could not be parsed as JSON.')
}

async function runBuilderJsonCall<T>({
  groq,
  schema,
  messages,
}: {
  groq: Groq
  schema: z.ZodType<T>
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
}) {
  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    temperature: 0.7,
    messages,
  })

  const rawResponse = completion.choices[0]?.message?.content?.trim() || '{}'
  return schema.parse(JSON.parse(extractJsonPayload(rawResponse)))
}

function enrichBuilderPrompt(userPrompt: string) {
  const input = userPrompt.toLowerCase()
  const directions: string[] = [
    'Treat the output like something a real client could review immediately, not a toy demo.',
    'Choose the most suitable structure and level of complexity for the request instead of forcing one default layout pattern.',
  ]

  if (
    input.includes('landing') ||
    input.includes('saas') ||
    input.includes('startup')
  ) {
    directions.push(
      'Use a high-conversion landing flow with a premium hero, benefit-led feature sections, trust signals, pricing or offer framing, and a confident CTA.',
    )
  }

  if (input.includes('portfolio') || input.includes('agency')) {
    directions.push(
      'Use a portfolio narrative with strong case-study framing, bold typography, selective imagery, and sections that showcase work quality and credibility.',
    )
  }

  if (
    input.includes('shop') ||
    input.includes('store') ||
    input.includes('ecommerce')
  ) {
    directions.push(
      'Focus on merchandising, product discovery, offer hierarchy, pricing clarity, and product cards that feel sellable.',
    )
  }

  if (
    input.includes('restaurant') ||
    input.includes('cafe') ||
    input.includes('coffee') ||
    input.includes('food')
  ) {
    directions.push(
      'Lean into editorial food styling, menu highlights, atmosphere, reservation or order CTA, and rich image-driven sections.',
    )
  }

  if (
    input.includes('travel') ||
    input.includes('hotel') ||
    input.includes('villa') ||
    input.includes('booking')
  ) {
    directions.push(
      'Make the design immersive, aspirational, and destination-led with layered imagery, benefit-focused booking sections, and premium storytelling.',
    )
  }

  if (
    input.includes('fashion') ||
    input.includes('beauty') ||
    input.includes('luxury')
  ) {
    directions.push(
      'Use an editorial luxury direction with restrained palettes, dramatic typography, refined spacing, and image-led composition.',
    )
  }

  if (
    input.includes('dashboard') ||
    input.includes('app') ||
    input.includes('admin')
  ) {
    directions.push(
      'Prioritize UI clarity, navigational structure, stats hierarchy, clean panels, and usable control surfaces instead of marketing-page composition.',
    )
  }

  if (
    input.includes('animation') ||
    input.includes('motion') ||
    input.includes('interactive')
  ) {
    directions.push(
      'Add tasteful browser-native motion and interaction details that improve perceived quality without making the page feel gimmicky.',
    )
  }

  if (
    input.includes('image') ||
    input.includes('photo') ||
    input.includes('background') ||
    input.includes('gallery') ||
    input.includes('hero')
  ) {
    directions.push(
      'If imagery helps, return imageQueries and place them intentionally in hero, gallery, or supporting sections using {{image:key}} placeholders.',
    )
  }

  directions.push(
    'Make HTML semantic, CSS organized and readable, and JavaScript minimal but purposeful.',
  )

  return `${userPrompt}\n\nBuilder guidance:\n- ${directions.join('\n- ')}`
}

function formatBuilderFailure(error: unknown) {
  if (error instanceof Groq.APIError) {
    if (error.status === 429) {
      return 'Groq rejected the builder request because the account hit a limit or has no available quota.'
    }

    if (error.status === 401) {
      return 'Groq rejected the API key. Check `GROQ_API_KEY` and try again.'
    }

    return `Groq returned an error${error.status ? ` (${error.status})` : ''} while generating the site.`
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'The site builder could not generate a result right now.'
}

async function searchUnsplash(query: string, orientation: string) {
  const key = process.env.UNSPLASH_API_KEY

  if (!key) {
    return null
  }

  const params = new URLSearchParams({
    query,
    per_page: '1',
    orientation: orientation === 'square' ? 'squarish' : orientation,
  })

  const response = await fetch(
    `https://api.unsplash.com/search/photos?${params.toString()}`,
    {
      headers: {
        Authorization: `Client-ID ${key}`,
      },
    },
  )

  if (!response.ok) {
    return null
  }

  const payload = (await response.json()) as {
    results?: Array<{
      alt_description?: string | null
      urls?: { regular?: string }
    }>
  }
  const image = payload.results?.[0]

  if (!image?.urls?.regular) {
    return null
  }

  return {
    url: image.urls.regular,
    alt: image.alt_description || query,
    provider: 'unsplash' as const,
  }
}

async function searchPexels(query: string, orientation: string) {
  const key = process.env.PEXELS_API_KEY

  if (!key) {
    return null
  }

  const params = new URLSearchParams({
    query,
    per_page: '1',
    orientation:
      orientation === 'landscape'
        ? 'landscape'
        : orientation === 'portrait'
          ? 'portrait'
          : 'square',
  })

  const response = await fetch(
    `https://api.pexels.com/v1/search?${params.toString()}`,
    {
      headers: {
        Authorization: key,
      },
    },
  )

  if (!response.ok) {
    return null
  }

  const payload = (await response.json()) as {
    photos?: Array<{
      alt?: string
      src?: { large2x?: string; large?: string }
    }>
  }
  const image = payload.photos?.[0]

  if (!image?.src?.large2x && !image?.src?.large) {
    return null
  }

  return {
    url: image.src.large2x || image.src.large || '',
    alt: image.alt || query,
    provider: 'pexels' as const,
  }
}

async function searchPixabay(query: string, orientation: string) {
  const key = process.env.PIXABAY_API_KEY

  if (!key) {
    return null
  }

  const params = new URLSearchParams({
    key,
    q: query,
    image_type: 'photo',
    per_page: '3',
    safesearch: 'true',
    orientation: orientation === 'portrait' ? 'vertical' : 'horizontal',
  })

  const response = await fetch(`https://pixabay.com/api/?${params.toString()}`)

  if (!response.ok) {
    return null
  }

  const payload = (await response.json()) as {
    hits?: Array<{
      largeImageURL?: string
      tags?: string
    }>
  }
  const image = payload.hits?.[0]

  if (!image?.largeImageURL) {
    return null
  }

  return {
    url: image.largeImageURL,
    alt: image.tags || query,
    provider: 'pixabay' as const,
  }
}

async function resolveImage(query: z.infer<typeof imageQuerySchema>) {
  const providers = [searchUnsplash, searchPexels, searchPixabay]

  for (const search of providers) {
    const result = await search(query.query, query.orientation)

    if (result?.url) {
      return {
        key: query.key,
        query: query.query,
        url: result.url,
        alt: result.alt,
        provider: result.provider,
      }
    }
  }

  return null
}

async function resolveImages(imageQueries: z.infer<typeof imageQuerySchema>[]) {
  const resolved = await Promise.all(imageQueries.map((query) => resolveImage(query)))
  return resolved.filter((image): image is NonNullable<typeof image> => Boolean(image))
}

function applyImageUrls(
  source: string,
  images: Array<z.infer<typeof resolvedImageSchema>>,
) {
  return images.reduce((output, image) => {
    const token = `{{image:${image.key}}}`
    return output.split(token).join(image.url)
  }, source)
}

async function readBuilderMessages(builderId: string) {
  const sql = await getSql()
  const rows = (await sql`
    SELECT id, role, content, created_at
    FROM builder_messages
    WHERE builder_id = ${builderId}
    ORDER BY created_at ASC, id ASC
  `) as Array<{
    id: string
    role: 'user' | 'assistant'
    content: string
    created_at: string
  }>

  return rows.map((row) => ({
    id: String(row.id),
    role: row.role,
    content: String(row.content),
    createdAt: new Date(String(row.created_at)).toISOString(),
  }))
}

async function ensureBuilderSession(
  builderId: string,
  fallbackTitle: string,
  current: z.infer<typeof builderCurrentSchema>,
  images: z.infer<typeof resolvedImageSchema>[] = [],
) {
  const sql = await getSql()
  const existing = (await sql`
    SELECT id
    FROM builder_sessions
    WHERE id = ${builderId}
    LIMIT 1
  `) as Array<{ id: string }>

  if (!existing.length) {
    await sql`
      INSERT INTO builder_sessions (
        id,
        title,
        current_html,
        current_css,
        current_js,
        current_images
      )
      VALUES (
        ${builderId},
        ${fallbackTitle},
        ${current.html},
        ${current.css},
        ${current.js},
        ${JSON.stringify(images)}::jsonb
      )
    `
  }
}

async function readBuilderSession(builderId: string) {
  const sql = await getSql()
  const sessions = (await sql`
    SELECT id, title, current_html, current_css, current_js, current_images
    FROM builder_sessions
    WHERE id = ${builderId}
    LIMIT 1
  `) as Array<{
    id: string
    title: string
    current_html: string
    current_css: string
    current_js: string
    current_images: unknown
  }>

  const session = sessions[0]

  if (!session) {
    throw new Error('Builder session not found.')
  }

  return builderSessionSchema.parse({
    builderId: session.id,
    title: session.title,
    messages: await readBuilderMessages(builderId),
    current: {
      html: session.current_html || '',
      css: session.current_css || '',
      js: session.current_js || '',
    },
    images: Array.isArray(session.current_images) ? session.current_images : [],
  })
}

async function writeBuilderSnapshot(
  builderId: string,
  payload: {
    title?: string
    current: z.infer<typeof builderCurrentSchema>
    images?: z.infer<typeof resolvedImageSchema>[]
  },
) {
  const sql = await getSql()

  await sql`
    UPDATE builder_sessions
    SET
      title = COALESCE(${payload.title}, title),
      current_html = ${payload.current.html},
      current_css = ${payload.current.css},
      current_js = ${payload.current.js},
      current_images = ${JSON.stringify(payload.images || [])}::jsonb,
      updated_at = NOW()
    WHERE id = ${builderId}
  `
}

export const getBuilderSession = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => getBuilderInput.parse(input))
  .handler(async ({ data }) => {
    return readBuilderSession(data.builderId)
  })

export const saveBuilderDraft = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => saveBuilderDraftInput.parse(input))
  .handler(async ({ data }) => {
    await ensureBuilderSession(
      data.builderId,
      data.title || 'Builder draft',
      data.current,
      data.images,
    )
    await writeBuilderSnapshot(data.builderId, {
      title: data.title,
      current: data.current,
      images: data.images,
    })

    return { ok: true }
  })

export const generateSiteBuilder = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => generateSiteInput.parse(input))
  .handler(async ({ data }) => {
    const groq = getGroqClient()
    const sql = await getSql()
    const builderId = data.builderId ?? crypto.randomUUID()
    const enrichedPrompt = enrichBuilderPrompt(data.prompt)
    const qualityAddon =
      data.qualityMode === 'strict-premium' ? STRICT_PREMIUM_PROMPT : ''

    await ensureBuilderSession(
      builderId,
      buildTitle(data.prompt),
      data.current,
      [],
    )

    await sql`
      INSERT INTO builder_messages (id, builder_id, role, content)
      VALUES (${crypto.randomUUID()}, ${builderId}, 'user', ${data.prompt})
    `

    const dbHistory = await readBuilderMessages(builderId)
    const historyForModel =
      dbHistory.length > 0
        ? dbHistory
        : data.history.map((message, index) => ({
            id: `${index}`,
            role: message.role,
            content: message.content,
            createdAt: new Date().toISOString(),
          }))
    const priorHistoryForModel =
      historyForModel.at(-1)?.role === 'user'
        ? historyForModel.slice(0, -1)
        : historyForModel

    try {
      const plan = await runBuilderJsonCall({
        groq,
        schema: builderPlanSchema,
        messages: [
          {
            role: 'system',
            content: `${BUILDER_PLANNER_PROMPT}${qualityAddon}`,
          },
          ...priorHistoryForModel.map((message) => ({
            role: message.role,
            content: message.content,
          })),
          {
            role: 'user',
            content: [
              `User request:\n${enrichedPrompt}`,
              `Current HTML:\n${data.current.html || '<empty>'}`,
              `Current CSS:\n${data.current.css || '<empty>'}`,
              `Current JS:\n${data.current.js || '<empty>'}`,
              'Plan the strongest possible structure, art direction, and interactions before any code is written.',
            ].join('\n\n'),
          },
        ],
      })

      const draft = (await runBuilderJsonCall({
        groq,
        schema: siteBuilderOutputSchema.omit({ builderId: true, images: true }),
        messages: [
          {
            role: 'system',
            content: `${BUILDER_SYSTEM_PROMPT}${qualityAddon}`,
          },
          ...priorHistoryForModel.map((message) => ({
            role: message.role,
            content: message.content,
          })),
          {
            role: 'user',
            content: [
              `User request:\n${enrichedPrompt}`,
              `Approved plan:\n${JSON.stringify(plan, null, 2)}`,
              `Current HTML:\n${data.current.html || '<empty>'}`,
              `Current CSS:\n${data.current.css || '<empty>'}`,
              `Current JS:\n${data.current.js || '<empty>'}`,
              'Now implement the strongest possible website that follows the plan.',
            ].join('\n\n'),
          },
        ],
      })) as DraftBuilderOutput

      const reviewedDraft = (await runBuilderJsonCall({
        groq,
        schema: siteBuilderOutputSchema.omit({ builderId: true, images: true }),
        messages: [
          {
            role: 'system',
            content: `${BUILDER_REVIEW_PROMPT}${qualityAddon}`,
          },
          {
            role: 'user',
            content: [
              `Original request:\n${enrichedPrompt}`,
              `Design plan:\n${JSON.stringify(plan, null, 2)}`,
              `Draft output:\n${JSON.stringify(draft, null, 2)}`,
              'Upgrade the draft into a more intentional and higher-quality website result.',
            ].join('\n\n'),
          },
        ],
      })) as DraftBuilderOutput

      const mergedImageQueries =
        reviewedDraft.imageQueries.length > 0
          ? reviewedDraft.imageQueries
          : draft.imageQueries.length > 0
            ? draft.imageQueries
            : plan.imageQueries

      const images = await resolveImages(mergedImageQueries)
      const output = siteBuilderOutputSchema.parse({
        builderId,
        ...reviewedDraft,
        imageQueries: mergedImageQueries,
        html: applyImageUrls(reviewedDraft.html, images),
        css: applyImageUrls(reviewedDraft.css, images),
        js: applyImageUrls(reviewedDraft.js, images),
        images,
      })

      await sql`
        INSERT INTO builder_messages (id, builder_id, role, content)
        VALUES (${crypto.randomUUID()}, ${builderId}, 'assistant', ${output.reply})
      `

      await writeBuilderSnapshot(builderId, {
        title: output.title || buildTitle(data.prompt),
        current: {
          html: output.html,
          css: output.css,
          js: output.js,
        },
        images: output.images,
      })

      return output
    } catch (error) {
      const reply = formatBuilderFailure(error)

      await sql`
        INSERT INTO builder_messages (id, builder_id, role, content)
        VALUES (${crypto.randomUUID()}, ${builderId}, 'assistant', ${reply})
      `

      await writeBuilderSnapshot(builderId, {
        current: data.current,
        images: [],
      })

      return {
        builderId,
        title: 'Builder unavailable',
        reply,
        html: data.current.html,
        css: data.current.css,
        js: data.current.js,
        imageQueries: [],
        images: [],
      }
    }
  })
