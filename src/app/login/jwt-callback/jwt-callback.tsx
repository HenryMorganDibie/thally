'use client'

/**
 * Reads the handoff token from the URL fragment, removes it from the address
 * bar and history immediately, and exchanges it for a reader session.
 */

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Logo } from '@/components/layout/logo'

export function JwtCallback() {
  const [hasFailed, setHasFailed] = useState(false)

  useEffect(() => {
    // The page's parse-time script has normally captured and stripped the
    // fragment already; reading the hash remains the fallback.
    const handoff = window as Window & { __thallyReaderHandoff?: string }
    const token = handoff.__thallyReaderHandoff || window.location.hash.replace(/^#/, '')
    delete handoff.__thallyReaderHandoff
    const redirect = new URLSearchParams(window.location.search).get('redirect') ?? '/'
    // Drop the token from the visible URL and the history entry before any
    // network round-trip, so it cannot be bookmarked, shared, or restored.
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    const exchange = async () => {
      if (!token) throw new Error('missing token')
      const response = await fetch('/api/reader/jwt', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, redirect }),
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (!response.ok) throw new Error('rejected')
      const body = (await response.json()) as { redirect?: unknown }
      // The server already validated this as a same-origin path.
      const destination = typeof body.redirect === 'string' && /^\/(?![\/\\])/.test(body.redirect) ? body.redirect : '/'
      window.location.replace(destination)
    }
    exchange().catch(() => setHasFailed(true))
  }, [])

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-8 sm:px-6">
      <section className="w-full min-w-0 max-w-md rounded-[var(--theme-radius-lg)] border border-border bg-card p-6 sm:p-8">
        <div className="mb-7 min-w-0 [&_span]:min-w-0 [&_span]:[overflow-wrap:anywhere]">
          <Logo />
        </div>
        {hasFailed ? (
          <div role="alert">
            <h1 className="font-heading text-2xl font-semibold text-foreground">
              Sign-in failed
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              The sign-in link was invalid or has expired. Start again to open
              your documentation.
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <Button asChild>
                {/* A document navigation: the sign-in route redirects off-site. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/api/reader/login">Try again</a>
              </Button>
              <Button asChild variant="ghost">
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/">Back to docs</a>
              </Button>
            </div>
          </div>
        ) : (
          <div role="status" aria-busy="true">
            <h1 className="font-heading text-2xl font-semibold text-foreground">
              Signing you in…
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              We’re checking your access and opening your documentation.
            </p>
          </div>
        )}
      </section>
    </main>
  )
}
