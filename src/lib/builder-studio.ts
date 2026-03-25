export type CodeTab = 'html' | 'css' | 'js'
export type BuilderQualityMode = 'standard' | 'strict-premium'

export const BUILDER_STORAGE_KEY = 'site-builder-studio-state'
export const BUILDER_PREVIEW_STATE_KEY = 'site-builder-preview-state'
export const BUILDER_PREVIEW_CHANNEL = 'site-builder-preview-channel'

export const QUICK_PROMPTS = [
  'Create a luxury coffee brand landing page with cinematic hero, product cards, and subscription CTA.',
  'Build a SaaS homepage for an AI sales assistant with pricing, testimonials, and a bold feature section.',
  'Design a fashion portfolio site with editorial typography, image-led sections, and minimal navigation.',
  'Generate a restaurant website with booking CTA, menu highlights, and warm food photography.',
]

export const defaultSite = {
  title: 'Fresh canvas',
  html: `<main class="hero">
  <section class="hero__content">
    <p class="eyebrow">AI site builder</p>
    <h1>Describe a site idea and generate it here.</h1>
    <p class="lead">Use the builder to create launch-ready concepts in plain HTML, CSS, and JavaScript.</p>
    <button class="cta">Start building</button>
  </section>
</main>`,
  css: `:root {
  color-scheme: light;
  --bg: #fffbeb;
  --panel: rgba(255, 248, 235, 0.88);
  --text: #292524;
  --muted: #6b5b4d;
  --accent: #f59e0b;
  --accent-strong: #d97706;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: "Fraunces", Georgia, serif;
  color: var(--text);
  background:
    radial-gradient(circle at top left, rgba(251, 191, 36, 0.22), transparent 28%),
    radial-gradient(circle at 80% 20%, rgba(217, 119, 6, 0.18), transparent 24%),
    linear-gradient(180deg, #fff8ea 0%, #fffbeb 100%);
}

.hero {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 48px 20px;
}

.hero__content {
  width: min(720px, 100%);
  padding: 40px;
  border-radius: 32px;
  background: var(--panel);
  border: 1px solid rgba(180, 83, 9, 0.14);
  box-shadow: 0 30px 80px rgba(146, 64, 14, 0.12);
}

.eyebrow {
  margin: 0 0 12px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
  font-family: Inter, system-ui, sans-serif;
}

h1 {
  margin: 0;
  font-size: clamp(2.8rem, 8vw, 4.8rem);
  line-height: 0.95;
}

.lead {
  margin: 20px 0 0;
  font-size: 1.1rem;
  line-height: 1.7;
  color: var(--muted);
  font-family: Inter, system-ui, sans-serif;
}

.cta {
  margin-top: 28px;
  padding: 14px 22px;
  border: 0;
  border-radius: 999px;
  font: inherit;
  font-weight: 700;
  color: #fff8ea;
  background: linear-gradient(135deg, var(--accent), var(--accent-strong));
  cursor: pointer;
}`,
  js: `document.querySelector('.cta')?.addEventListener('click', () => {
  alert('Your generated site is ready to customize.');
});`,
}

export function buildPreviewDocument(html: string, css: string, js: string) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>${css}</style>
  </head>
  <body>
    ${html}
    <script>${js}<\/script>
  </body>
</html>`
}
