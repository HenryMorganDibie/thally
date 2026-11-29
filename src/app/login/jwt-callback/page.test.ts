// @vitest-environment happy-dom
/** The standalone handoff keeps parse-time token capture ahead of branded UI. */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const fixture = vi.hoisted(() => ({
  name: 'Callsign <client docs>',
  resolve: vi.fn(),
}))
vi.mock('@/lib/site-config', () => ({
  resolveBuildSiteConfig: fixture.resolve,
}))
import JwtCallbackPage, { metadata } from './page'
const capture = `(function(){try{var t=location.hash.slice(1);window.__thallyReaderHandoff=t;if(t){history.replaceState(null,'',location.pathname+location.search)}}catch(e){}})();`
beforeEach(() => fixture.resolve.mockReturnValue({ name: fixture.name }))
afterEach(() => {
  delete (window as Window & { __thallyReaderHandoff?: string })
    .__thallyReaderHandoff
  vi.restoreAllMocks()
})
it('renders the release-scoped customer identity instead of the compiled Thally fallback', () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
  const html = renderToStaticMarkup(JwtCallbackPage())
  expect(html).toContain('Callsign &lt;client docs&gt;')
  expect(html).not.toContain('>Thally</span>')
  expect(html).not.toContain('<client docs>')
  expect(fixture.resolve).toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
it('retains the exact capture script ahead of callback UI and the original privacy metadata', () => {
  const html = renderToStaticMarkup(JwtCallbackPage())
  const container = document.createElement('div')
  container.innerHTML = html
  expect(container.querySelector('script')?.textContent).toBe(capture)
  expect(html.indexOf(capture)).toBeLessThan(
    html.indexOf('Callsign &lt;client docs&gt;'),
  )
  expect(html.indexOf(capture)).toBeLessThan(html.indexOf('<main'))
  expect(metadata).toEqual({
    title: 'Signing in…',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  })
})
it('captures and removes the fragment before hydration while preserving the safe query destination', () => {
  window.history.replaceState(
    null,
    '',
    '/login/jwt-callback?redirect=%2Fguide#synthetic-parse-time-token',
  )
  // The reviewed constant is the actual parse-time program, not request data.
  new Function(capture)()
  expect(window.location.hash).toBe('')
  expect(window.location.pathname + window.location.search).toBe(
    '/login/jwt-callback?redirect=%2Fguide',
  )
  expect(
    (window as Window & { __thallyReaderHandoff?: string })
      .__thallyReaderHandoff,
  ).toBe('synthetic-parse-time-token')
})
