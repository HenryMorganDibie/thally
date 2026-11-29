/** Safe unknown-page guidance is identical for anonymous private and nonexistent paths. */
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { getDocFromParams } from '@/data/get-doc'
import { DocLayout } from '@/components/docs/doc-layout'
import { getReaderContext } from '@/lib/reader-auth/context'
import {
  canReaderViewResolvedDoc,
  shouldOfferReaderSignIn,
} from '@/lib/reader-auth/page-gate'

export default async function DocsNotFound() {
  const reader = await getReaderContext()
  // Allow projects to define a custom 404 page at src/content/404.mdx
  const custom = await getDocFromParams(['404'])
  if (custom && (await canReaderViewResolvedDoc(custom, reader))) {
    const Content = custom.component
    return (
      <DocLayout doc={custom}>
        <Content />
      </DocLayout>
    )
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-xl rounded-[var(--theme-radius-lg)] border border-border bg-card px-6 py-10 text-center sm:px-10 sm:py-14">
      <p className="text-sm font-medium tabular-nums text-muted-foreground">
        404
      </p>
      <h1 className="mt-4 font-heading text-3xl font-semibold text-foreground">
        Page not found
      </h1>
      <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-muted-foreground">
        This page may have moved, or the address may be incorrect. Head back to
        the documentation to find your way.
      </p>
      <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">
        <Button asChild>
          <Link href="/">Back to docs</Link>
        </Button>
        {/* Shown on every 404 for anonymous readers, so it reveals nothing about the path. */}
        {shouldOfferReaderSignIn(reader) ? (
          <Button asChild variant="outline">
            {/* A plain anchor: the sign-in route redirects off-site, which client navigation cannot follow. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/reader/login">Sign in for more</a>
          </Button>
        ) : null}
      </div>
    </div>
  )
}
