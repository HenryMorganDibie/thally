// @vitest-environment happy-dom
/** Presentation keeps the native, fragment-scrubbed reader exchange intact. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/components/layout/logo', () => ({
  Logo: () => 'Example documentation',
}))
import { JwtCallback } from './jwt-callback'

let root: Root
let container: HTMLDivElement
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  delete (window as Window & { __thallyReaderHandoff?: string })
    .__thallyReaderHandoff
  vi.restoreAllMocks()
})

describe('reader handoff presentation', () => {
  it('scrubs the fragment before exchange and preserves native validated document navigation', async () => {
    window.history.replaceState(
      null,
      '',
      '/login/jwt-callback?redirect=%2Fguide#synthetic-token',
    )
    const replace = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => {})
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        expect(window.location.hash).toBe('')
        expect(url).toBe('/api/reader/jwt')
        expect(init).toMatchObject({
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
        })
        expect(JSON.parse(String(init?.body))).toEqual({
          token: 'synthetic-token',
          redirect: '/guide',
        })
        return Response.json({ redirect: '/guide' })
      })
    await act(async () => root.render(createElement(JwtCallback)))
    expect(fetch).toHaveBeenCalledOnce()
    expect(replace).toHaveBeenCalledExactlyOnceWith('/guide')
    expect(container.textContent).not.toContain('synthetic-token')
  })
  it('shows a meaningful pending state without displaying the handoff credential', async () => {
    ;(
      window as Window & { __thallyReaderHandoff?: string }
    ).__thallyReaderHandoff = 'synthetic-pending-token'
    window.history.replaceState(null, '', '/login/jwt-callback')
    let resolve!: (response: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((accept) => {
          resolve = accept
        }),
    )
    vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    await act(async () => root.render(createElement(JwtCallback)))
    expect(
      container.querySelector('[role="status"]')?.getAttribute('aria-busy'),
    ).toBe('true')
    expect(container.textContent).toContain('Signing you in')
    expect(container.textContent).not.toContain('synthetic-pending-token')
    await act(async () => resolve(Response.json({ redirect: '/' })))
  })
  it('offers safe native retry and documentation links after a rejected handoff', async () => {
    window.history.replaceState(
      null,
      '',
      '/login/jwt-callback#synthetic-expired-token',
    )
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 401 }),
    )
    const replace = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => {})
    await act(async () => root.render(createElement(JwtCallback)))
    expect(container.querySelector('h1')?.textContent).toBe('Sign-in failed')
    expect(
      container.querySelector('a[href="/api/reader/login"]')?.textContent,
    ).toBe('Try again')
    expect(container.querySelector('a[href="/"]')?.textContent).toBe(
      'Back to docs',
    )
    expect(replace).not.toHaveBeenCalled()
    expect(container.innerHTML).not.toContain('synthetic-expired-token')
  })
})
