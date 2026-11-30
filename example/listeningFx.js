// Claude Code's dictating cursor (the package's cursor-fx.css), placed after the last word while dictating, where the next one
// will show: on a copy of the field's text over it, unseen but for the cursor. listeningFx(document.querySelector('mic-button'))
const STYLE = `
  .listening-fx-draft { display: grid; grid-template-columns: minmax(0, 1fr); }
  .listening-fx-draft > * { grid-area: 1 / 1; }
  .listening-fx { overflow: hidden; color: transparent; white-space: pre-wrap; overflow-wrap: break-word; pointer-events: none; }
`

export function listeningFx(button) {
  document.head.insertAdjacentHTML('beforeend', `<style>${STYLE}</style>`)
  const field = document.getElementById(button.getAttribute('for'))
  const { flex, font, lineHeight, letterSpacing, padding, borderWidth } = getComputedStyle(field)

  // the field and the copy in one grid cell, laid out alike
  const draft = Object.assign(document.createElement('div'), { className: 'listening-fx-draft' })
  draft.style.flex = flex
  const focused = document.activeElement === field
  field.replaceWith(draft)
  const copy = Object.assign(document.createElement('div'), { className: 'listening-fx', hidden: true, ariaHidden: 'true' })
  Object.assign(copy.style, { font, lineHeight, letterSpacing, padding, border: `${borderWidth} solid transparent` })
  draft.append(field, copy)
  if (focused) field.focus()

  const text = document.createTextNode('')
  const cursor = Object.assign(document.createElement('span'), { className: 'claude-cursor-fx' })
  copy.append(text, cursor)
  const placeholder = field.placeholder
  const show = () => {
    const on = button.getAttribute('state') === 'recording'
    copy.hidden = !on
    field.placeholder = on ? '' : placeholder // where the cursor shows
    if (!on) return
    cursor.style.setProperty('--level', button.style.getPropertyValue('--level'))
    text.data = field.value.trim() ? `${field.value.trimEnd()} ` : ''
    field.scrollTop = copy.scrollTop = copy.scrollHeight // a text taller than the field shows its end, where the words come
  }
  new MutationObserver(show).observe(button, { attributeFilter: ['state', 'style'] })
  field.addEventListener('input', show)
}
