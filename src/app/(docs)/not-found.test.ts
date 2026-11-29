/** Unknown-page UI keeps anonymous sign-in non-disclosing and honors custom-page access. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({
  reader: { isAuthenticated: false, groups: [], source: 'anonymous' },
  config: {} as unknown,
  custom: vi.fn(),
  canViewPage: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/reader-auth/context', () => ({
  getReaderContext: async () => state.reader,
}))
vi.mock('@/data/get-doc', () => ({ getDocFromParams: state.custom }))
vi.mock('@/data/docs', () => ({ canReaderViewPage: state.canViewPage }))
vi.mock('@/components/docs/doc-layout', () => ({
  DocLayout: ({ children }: { children: unknown }) => children,
}))
vi.mock('@/lib/reader-auth/config', async (original) => ({
  ...(await original<typeof import('@/lib/reader-auth/config')>()),
  getReaderAuthConfig: () => state.config,
}))
import { parseReaderAuthConfig } from '@/lib/reader-auth/config'
import DocsNotFound from './not-found'
beforeEach(() => {
  vi.clearAllMocks()
  state.reader = { isAuthenticated: false, groups: [], source: 'anonymous' }
  state.config = parseReaderAuthConfig({ mode: 'jwt' })
  state.custom.mockResolvedValue(null)
  state.canViewPage.mockResolvedValue(false)
})
it('offers the same native sign-in link for an anonymous unknown path without querying its existence', async () => {
  const html = renderToStaticMarkup(await DocsNotFound())
  expect(html).toContain('Page not found')
  expect(html).toContain('href="/api/reader/login"')
  expect(html).toContain('Sign in for more')
  expect(html).toContain('Back to docs')
  expect(state.custom).toHaveBeenCalledExactlyOnceWith(['404'])
})
it.each([false, true])(
  'withholds the anonymous sign-in option when authenticated=%s and auth is disabled or satisfied',
  async (authenticated) => {
    state.reader = { ...state.reader, isAuthenticated: authenticated }
    if (!authenticated) state.config = parseReaderAuthConfig(undefined)
    const html = renderToStaticMarkup(await DocsNotFound())
    expect(html).not.toContain('href="/api/reader/login"')
    expect(html).toContain('Back to docs')
  },
)
it('never renders a protected custom404 body to an anonymous visitor', async () => {
  state.custom.mockResolvedValue({
    id: '404',
    access: { isPublic: false, groupSets: [], isMalformed: false },
    component: () => createElement('p', null, 'PRIVATE-CUSTOM-404'),
  })
  const html = renderToStaticMarkup(await DocsNotFound())
  expect(html).not.toContain('PRIVATE-CUSTOM-404')
  expect(html).toContain('Page not found')
})
