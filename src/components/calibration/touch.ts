/**
 * Where a dialog puts the cursor when it opens. With a mouse: the field to
 * fill first (`firstField`, else Radix's own pick). With a finger: the dialog
 * itself, so no keyboard slides up over the form before it is wanted and
 * screen readers still land inside it.
 */
export function touchAutoFocus(firstField?: string) {
  return (e: Event) => {
    if (window.matchMedia('(pointer: fine)').matches) {
      if (!firstField) return
      e.preventDefault()
      document.getElementById(firstField)?.focus()
      return
    }
    e.preventDefault()
    ;(e.target as HTMLElement | null)?.focus({ preventScroll: true })
  }
}
