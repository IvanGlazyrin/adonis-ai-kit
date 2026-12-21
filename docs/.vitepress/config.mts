import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'

const SITE_URL = 'https://ivanglazyrin.github.io/adonis-ai-kit'
const SITE_BASE = '/adonis-ai-kit/'
const { version: PACKAGE_VERSION } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
) as { version: string }
const DEFAULT_DESCRIPTION =
  'AI library for AdonisJS 7 on the Vercel AI SDK v7: provider fallback, circuit breakers, tool guardrails, cost tracking, MCP and ACP agents.'

export default withMermaid(defineConfig({
  title: 'Adonis AI Kit',
  description: DEFAULT_DESCRIPTION,
  lang: 'en-US',
  // The site is served from https://ivanglazyrin.github.io/adonis-ai-kit/
  base: SITE_BASE,
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['superpowers/**', 'research/**'],

  sitemap: {
    hostname: `${SITE_URL}/`,
  },

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${SITE_BASE}favicon.svg` }],
    ['meta', { name: 'google-site-verification', content: 'lucHZTuy3ij7UqYK0JsXB6itVkC43D-Nd7q3vzD5qPs' }],
    ['meta', { name: 'theme-color', content: '#5A45FF' }],
    ['meta', { name: 'keywords', content: 'adonisjs, adonisjs 7, adonis ai kit, ai library for adonisjs, adonisjs ai, adonisjs llm, adonisjs agents, ai, llm, vercel ai sdk, mcp, acp, circuit breaker, token budget, sse streaming' }],
    [
      'script',
      { type: 'application/ld+json', id: 'adonis-ai-kit-jsonld' },
      JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Adonis AI Kit',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Any',
        url: SITE_URL,
        description: DEFAULT_DESCRIPTION,
        programmingLanguage: 'TypeScript',
        softwareVersion: PACKAGE_VERSION,
        license: 'https://opensource.org/licenses/MIT',
        sameAs: [
          'https://github.com/IvanGlazyrin/adonis-ai-kit',
          'https://www.npmjs.com/package/adonis-ai-kit',
        ],
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      }),
    ],
  ],

  transformHead({ pageData }) {
    const slug = pageData.relativePath
      .replace(/((^|\/)index)?\.md$/, '$2')
      .replace(/^\/+/, '')
    const canonical = slug ? `${SITE_URL}/${slug}` : `${SITE_URL}/`
    const title = pageData.title ? `${pageData.title} | Adonis AI Kit` : 'Adonis AI Kit'
    const description = pageData.description || DEFAULT_DESCRIPTION

    return [
      ['link', { rel: 'canonical', href: canonical }],
      ['meta', { property: 'og:type', content: 'website' }],
      ['meta', { property: 'og:site_name', content: 'Adonis AI Kit' }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { property: 'og:url', content: canonical }],
      ['meta', { name: 'twitter:card', content: 'summary' }],
      ['meta', { name: 'twitter:title', content: title }],
      ['meta', { name: 'twitter:description', content: description }],
    ]
  },

  themeConfig: {
    siteTitle: 'Adonis AI Kit',
    logo: '/logo.svg',
    editLink: {
      pattern: 'https://github.com/IvanGlazyrin/adonis-ai-kit/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },

    nav: [
      { text: 'Documentation', link: '/guide/introduction' },
      { text: 'API Reference', link: '/ai-sdk' },
      { text: 'Changelog', link: 'https://github.com/IvanGlazyrin/adonis-ai-kit/blob/main/CHANGELOG.md' },
      {
        text: `v${PACKAGE_VERSION}`,
        items: [
          { text: 'npm package', link: 'https://www.npmjs.com/package/adonis-ai-kit' },
          { text: 'GitHub repository', link: 'https://github.com/IvanGlazyrin/adonis-ai-kit' },
        ],
      },
    ],

    sidebar: [
      {
        text: 'Getting Started',
        collapsed: false,
        items: [
          { text: 'Introduction', link: '/guide/introduction' },
          { text: 'Installation', link: '/guide/installation' },
          { text: 'Configuration', link: '/guide/configuration' },
          { text: 'Quick Start: first result', link: '/guide/quick-start' },
          { text: 'AdonisJS Integration', link: '/guide/adonisjs' },
          { text: 'Adopting in an existing app', link: '/guide/adopting-in-an-existing-app' },
        ],
      },
      {
        text: 'Core Basics',
        collapsed: true,
        items: [
          { text: 'Text & Chat Generation', link: '/guide/text-and-chat' },
          { text: 'Streaming & SSE Macro', link: '/guide/streaming' },
          { text: 'Conversations & History', link: '/guide/conversations' },
          { text: 'Lucid persistence', link: '/guide/lucid' },
          { text: 'Auth & Multi-tenancy', link: '/guide/auth' },
        ],
      },
      {
        text: 'Agents & Workflows',
        collapsed: true,
        items: [
          { text: 'Agents & Manifests', link: '/guide/agent-manifests' },
          { text: 'Agent Skills', link: '/guide/skills' },
          { text: 'Tools & Security Guardrails', link: '/guide/tools-guardrails' },
          { text: 'Human Tool Approval (HITL)', link: '/guide/resumable-approvals' },
          { text: 'Queue & Scheduler', link: '/guide/queue' },
          { text: 'MCP Servers as Tools', link: '/guide/mcp-tools' },
          { text: 'ACP Coding Agents', link: '/guide/acp-agents' },
          { text: 'Step Control, Prompt Cache & Recovery', link: '/guide/step-control-and-cache' },
        ],
      },
      {
        text: 'Resilience & Operations',
        collapsed: true,
        items: [
          { text: 'Resilience, Failover & Circuit Breakers', link: '/guide/resilience-and-fallbacks' },
          { text: 'Error Handling & HTTP Mapping', link: '/guide/errors' },
          { text: 'Token Budget & Live Cost', link: '/guide/budget-and-cost' },
          { text: 'Events & Observability', link: '/guide/observability' },
          { text: 'Realtime with @adonisjs/transmit', link: '/guide/transmit' },
          { text: 'Live Catalog (models.dev)', link: '/guide/catalog' },
        ],
      },
      {
        text: 'Testing & Tooling',
        collapsed: true,
        items: [
          { text: 'Testing & Test Doubles', link: '/guide/testing' },
          { text: 'Ace CLI Commands', link: '/guide/ace' },
        ],
      },
      {
        text: 'Reference',
        collapsed: true,
        items: [
          { text: 'API Reference', link: '/ai-sdk' },
          { text: 'Upgrading to 1.6.0', link: '/guide/upgrade-1.6.0' },
        ],
      },
    ],

    socialLinks: [
      { icon: 'github', link: 'https://github.com/IvanGlazyrin/adonis-ai-kit' },
    ],

    search: {
      provider: 'local',
    },

    footer: {
      message:
        'Released under the MIT License. See also <a href="https://ivanglazyrin.github.io/quaestor" target="_blank" rel="noopener">Quaestor</a>.',
      copyright: 'Copyright © 2026 Ivan Glazyrin & contributors.',
    },
  },
}))
