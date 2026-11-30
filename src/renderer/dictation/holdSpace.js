const HELD_AFTER = 200 // ms Space stays down before it is held rather than typed

// Space held down in a text field, for as long as it is: push to talk. Its press types a space, taken back once it has stayed
// down for a moment with no other key pressed, as when typing on: `onHold` gets the field's text without it
export function holdSpace({ onHold, onRelease, disabled }) {
  let timer = null
  let held = false

  const keydown = e => {
    if (e.code !== 'Space') return clearTimeout(timer)
    if (e.isComposing) return
    if (e.repeat) return e.preventDefault() // no more spaces
    if (disabled()) return
    const draft = e.target.value // as it was before the press typed a space, if it did
    timer = setTimeout(() => {
      if (disabled()) return // as when the button was clicked meanwhile
      held = true
      onHold(draft)
    }, HELD_AFTER)
  }

  // let go, or the field left, as the key's release then goes elsewhere
  const release = () => {
    clearTimeout(timer)
    if (held) onRelease()
    held = false
  }

  return { keydown, keyup: e => e.code === 'Space' && release(), blur: release, cancel: () => { clearTimeout(timer); held = false } }
}
