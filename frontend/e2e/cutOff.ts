import type { Page } from '@playwright/test'

// The texts that stick out of their part of the page, or of the screen.
export const cutOff = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    const texts = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      // A space at the end of a line has no place of its own.
      if (!texts.currentNode.textContent!.trim()) continue
      const element = texts.currentNode.parentElement!
      if (element.closest('.maplibregl-map, fieldset, select')) continue
      const range = document.createRange()
      range.selectNodeContents(texts.currentNode)
      const text = range.getBoundingClientRect()
      const around = element.closest('label, li')?.getBoundingClientRect()
      const right = Math.min(around?.right ?? Infinity, document.documentElement.clientWidth)
      const bottom = around?.bottom ?? Infinity
      if (text.right > right + 1 || text.bottom > bottom + 1 || text.left < (around?.left ?? 0)) {
        found.push(texts.currentNode.textContent!)
      }
    }
    return found
  })
