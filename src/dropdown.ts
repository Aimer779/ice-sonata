import { createElement, Gauge, Move, Music2 } from 'lucide'
import { icon } from './icons.ts'
import './dropdown.css'

type Field = {
  select: HTMLSelectElement
  label: HTMLLabelElement
  panel: HTMLElement
  button: HTMLButtonElement
  value: HTMLElement
  meta: HTMLElement
  title: string
}

/** Preserve the select as the source for both the option text and the current
 * value. Call refresh after changing .value without dispatching a change event. */
export function enhanceDropdowns() {
  const menu = document.createElement('div')
  menu.id = 'parameter-options'
  menu.className = 'choice-menu'
  menu.popover = 'manual'
  menu.setAttribute('role', 'listbox')
  let active: Field | undefined
  let cursor = -1

  function close() {
    if (!active) return
    active.button.setAttribute('aria-expanded', 'false')
    active.button.removeAttribute('aria-activedescendant')
    active = undefined
    menu.hidePopover()
  }

  function point(index: number, reveal = true) {
    if (!active) return
    menu.children[cursor]?.classList.remove('pointed')
    cursor = Math.min(Math.max(index, 0), menu.children.length - 1)
    const row = menu.children[cursor] as HTMLElement
    row.classList.add('pointed')
    active.button.setAttribute('aria-activedescendant', row.id)
    if (!reveal) return
    const top = row.offsetTop - 5
    const bottom = row.offsetTop + row.offsetHeight + 5
    if (top < menu.scrollTop) menu.scrollTop = top
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
  }

  function position() {
    if (!active) return
    const box = active.button.getBoundingClientRect()
    const panel = active.panel.getBoundingClientRect()
    if (!box.width || box.bottom <= panel.top || box.top >= panel.bottom) return close()
    const viewport = window.visualViewport
    const left = (viewport?.offsetLeft ?? 0) + 9
    const top = (viewport?.offsetTop ?? 0) + 9
    const width = (viewport?.width ?? innerWidth) - 18
    const height = (viewport?.height ?? innerHeight) - 18
    const below = top + height - box.bottom - 6
    const above = box.top - top - 6
    const full = menu.scrollHeight + 2
    // The tempo picker sits just above the transport. Preserve those actions
    // when the list has room to unfold over the songs instead.
    const up = active.select.id === 'speed' && above >= full || below < full && above > below
    const preferred = active.select.id === 'scale' ? 203 : box.width
    const menuWidth = Math.min(width, Math.max(box.width, preferred))
    menu.dataset.side = up ? 'up' : 'down'
    menu.style.width = menuWidth + 'px'
    menu.style.maxHeight = Math.max(0, up ? above : below) + 'px'
    menu.style.left = Math.max(left, Math.min(box.right, left + width) - menuWidth) + 'px'
    menu.style.top = (up ? box.top - 6 - menu.offsetHeight : box.bottom + 6) + 'px'
  }

  function choose(index: number) {
    if (!active) return
    const { select, button, panel } = active
    close()
    if (select.selectedIndex !== index || Boolean(select.dataset.override)) {
      delete select.dataset.override
      delete select.dataset.overrideMeta
      select.selectedIndex = index
      select.dispatchEvent(new Event('input', { bubbles: true }))
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }
    // A tuning change can dismiss the whole settings panel synchronously.
    const target = panel.hidden ? document.querySelector<HTMLElement>(`[data-popup="${panel.id}"]`) : button
    target?.focus({ preventScroll: true })
  }

  function open(field: Field) {
    close()
    active = field
    const { button, panel, select, title } = field
    const overridden = Boolean(select.dataset.override)
    button.focus({ preventScroll: true })
    button.setAttribute('aria-expanded', 'true')
    menu.setAttribute('aria-label', title)
    menu.replaceChildren(...Array.from(select.options, (option, index) => {
      const row = document.createElement('div')
      row.id = `${select.id}-option-${index}`
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(!overridden && option.selected))
      const count = option.dataset.meta
      row.append(option.text)
      if (count) {
        const meta = document.createElement('small')
        meta.textContent = count
        row.append(meta)
      }
      row.append(icon('check'))
      row.onpointermove = e => {
        if (e.pointerType === 'mouse' && cursor !== index) point(index, false)
      }
      row.onclick = () => choose(index)
      return row
    }))
    // A top-layer popover escapes the library's transform and scroll clipping,
    // while still belonging to the panel for its outside-pointer handler.
    panel.append(menu)
    menu.showPopover()
    position()
    point(overridden ? 0 : select.selectedIndex)
  }

  function keys(event: KeyboardEvent, field: Field) {
    if (event.metaKey || event.ctrlKey || event.isComposing) return
    const key = event.key
    if (key === 'Tab') return close()
    if (key === 'Escape' && !active) return
    // Keep the instrument shortcuts silent while navigating a form control.
    if (key.length === 1) event.stopPropagation()
    if (!['Enter', ' ', 'Escape', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    event.stopPropagation()
    if (key === 'Escape') return close()
    if (key === 'Enter' || key === ' ') {
      if (!event.repeat) active ? choose(cursor) : open(field)
      return
    }
    if (!active) open(field)
    if (key === 'Home') point(0)
    else if (key === 'End') point(menu.children.length - 1)
    else point(cursor + (key === 'ArrowDown' ? 1 : -1))
  }

  const fields = (['scale', 'physics', 'speed'] as const).map(id => {
    const select = document.getElementById(id) as HTMLSelectElement
    const label = select.closest('label')!
    const panel = select.closest<HTMLElement>('.panel')!
    // Only the visible button is labelable inside the original label. Clicking
    // its caption must never summon a second, native picker on touch screens.
    select.hidden = true
    label.after(select)
    const title = label.textContent!.trim()
    const button = document.createElement('button')
    button.id = id + '-choice'
    button.type = 'button'
    button.className = 'choice'
    button.setAttribute('role', 'combobox')
    button.setAttribute('aria-label', title)
    button.setAttribute('aria-controls', menu.id)
    button.setAttribute('aria-expanded', 'false')
    const value = document.createElement('span')
    const meta = document.createElement('small')
    meta.hidden = true
    const symbol = { scale: Music2, physics: Move, speed: Gauge }[id]
    button.append(createElement(symbol, { 'aria-hidden': 'true' }), value, meta, icon('chevron-down'))
    label.append(button)
    const field = { select, label, panel, button, value, meta, title }
    button.onclick = () => active === field ? close() : open(field)
    button.onkeydown = event => keys(event, field)
    select.addEventListener('change', refresh)
    return field
  })

  function refresh() {
    for (const { select, value, meta, button } of fields) {
      const selected = select.selectedOptions[0]
      const overridden = Boolean(select.dataset.override)
      value.textContent = overridden ? select.dataset.override! : (selected?.text ?? '')
      const metaText = overridden ? (select.dataset.overrideMeta ?? '') : (selected?.dataset.meta ?? '')
      meta.textContent = metaText
      meta.hidden = !metaText
      button.disabled = select.disabled
    }
    if (active) {
      const overridden = Boolean(active.select.dataset.override)
      const index = active.select.selectedIndex
      Array.from(menu.children).forEach((row, i) => row.setAttribute('aria-selected', String(!overridden && i === index)))
      point(overridden ? 0 : index)
    }
  }
  fields[0].panel.append(menu)
  menu.onmousedown = event => event.preventDefault()
  document.addEventListener('pointerdown', e => {
    const target = e.target as Node
    if (active && !active.label.contains(target) && !menu.contains(target)) close()
  }, true)
  document.addEventListener('focusin', e => {
    if (active && e.target !== active.button && !menu.contains(e.target as Node)) close()
  })
  const visibility = new MutationObserver(() => {
    if (active?.panel.hidden) close()
    refresh()
  })
  for (const panel of new Set(fields.map(f => f.panel))) {
    visibility.observe(panel, { attributeFilter: ['hidden'] })
    panel.addEventListener('scroll', position, { passive: true })
  }
  window.addEventListener('blur', close)
  window.addEventListener('resize', position)
  window.visualViewport?.addEventListener('resize', position)
  window.visualViewport?.addEventListener('scroll', position)
  refresh()
  return { refresh }
}
