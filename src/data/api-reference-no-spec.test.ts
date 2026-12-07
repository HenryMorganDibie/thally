/** Authored API pages use the same operation lookup in the primary and localized routes. */
import { expect, it, vi } from 'vitest'

import { buildApiNavigation, getApiOperationBySlug } from './api-reference'

vi.mock('@/config/api-reference', () => ({
  apiReferenceConfig: { defaultSpecId: 'default', specs: [] },
}))

const read = vi.hoisted(() => vi.fn())
vi.mock('@/lib/content-source', () => ({ getContentSource: () => ({ read }) }))

it('leaves authored API pages to the docs renderer when no specification is configured', async () => {
  await expect(getApiOperationBySlug(['overview'])).resolves.toBeNull()
  await expect(buildApiNavigation()).resolves.toEqual([])
  expect(read).not.toHaveBeenCalled()
})
