// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { getVisibilitySettings, updateVisibilitySetting } from './sample-visibility'

describe('sample visibility settings', () => {
  beforeEach(() => localStorage.clear())

  it('paper forms default off', () => {
    expect(getVisibilitySettings().paperForms).toBe(false)
  })

  it('fills a key missing from an older stored object with its default', () => {
    localStorage.setItem(
      'sample-info-visibility',
      JSON.stringify({ showQuality: false, showBuyer: true, showSupplier: true, showExporter: true }),
    )
    const settings = getVisibilitySettings()
    expect(settings.showQuality).toBe(false)
    expect(settings.paperForms).toBe(false)
  })

  it('an object stored before paper forms existed reads paper forms off', () => {
    localStorage.setItem('sample-info-visibility', JSON.stringify({ showCvaQr: false, showBuyer: false }))
    const settings = getVisibilitySettings()
    expect(settings.paperForms).toBe(false)
    expect(settings.showBuyer).toBe(false)
  })

  it('persists the paper forms tick', () => {
    updateVisibilitySetting('paperForms', true)
    expect(getVisibilitySettings().paperForms).toBe(true)
  })
})
