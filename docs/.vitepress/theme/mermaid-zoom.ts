const MIN_SCALE = 0.5
const MAX_SCALE = 4
const STEP = 0.25

interface ZoomState {
  scale: number
  x: number
  y: number
}

const states = new WeakMap<HTMLElement, ZoomState>()
const wired = new WeakSet<HTMLElement>()
const renderedSvg = new WeakMap<HTMLElement, Element>()

function clamp(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

function apply(container: HTMLElement): void {
  const svg = container.querySelector('svg')
  const state = states.get(container)
  if (!svg || !state) return

  svg.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`
  container.classList.toggle('mz-zoomed', state.scale !== 1 || state.x !== 0 || state.y !== 0)
}

function zoom(container: HTMLElement, delta: number): void {
  const state = states.get(container)
  if (!state) return

  state.scale = clamp(state.scale + delta)
  apply(container)
}

function reset(container: HTMLElement): void {
  const state = states.get(container)
  if (!state) return

  state.scale = 1
  state.x = 0
  state.y = 0
  apply(container)
}

function button(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = label
  element.title = title
  element.setAttribute('aria-label', title)
  element.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    onClick()
  })
  return element
}

function controls(container: HTMLElement): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'mz-controls'
  bar.append(
    button('+', 'Zoom in', () => zoom(container, STEP)),
    button('\u2212', 'Zoom out', () => zoom(container, -STEP)),
    button('\u27f2', 'Reset zoom', () => reset(container))
  )
  return bar
}

function wire(container: HTMLElement): void {
  if (wired.has(container)) return

  wired.add(container)
  states.set(container, { scale: 1, x: 0, y: 0 })
  container.classList.add('mz-container')

  container.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      zoom(container, event.deltaY < 0 ? STEP : -STEP)
    },
    { passive: false }
  )

  let drag: { startX: number; startY: number; originX: number; originY: number } | null = null

  container.addEventListener('pointerdown', (event) => {
    // The zoom buttons live inside the container: do not start a drag (and capture the
    // pointer) when the press originated on them, or their click handlers stop firing.
    if ((event.target as Element | null)?.closest?.('.mz-controls')) return
    const state = states.get(container)
    if (!state || state.scale <= 1) return

    drag = { startX: event.clientX, startY: event.clientY, originX: state.x, originY: state.y }
    container.setPointerCapture(event.pointerId)
    container.classList.add('mz-dragging')
  })

  container.addEventListener('pointermove', (event) => {
    const state = states.get(container)
    if (!drag || !state) return

    state.x = drag.originX + event.clientX - drag.startX
    state.y = drag.originY + event.clientY - drag.startY
    apply(container)
  })

  const stopDrag = () => {
    drag = null
    container.classList.remove('mz-dragging')
  }
  container.addEventListener('pointerup', stopDrag)
  container.addEventListener('pointercancel', stopDrag)
  container.addEventListener('dblclick', (event) => {
    if ((event.target as Element | null)?.closest?.('.mz-controls')) return
    reset(container)
  })
}

function enhance(container: HTMLElement): void {
  const svg = container.querySelector('svg')
  if (!svg) return

  wire(container)

  if (renderedSvg.get(container) !== svg) {
    renderedSvg.set(container, svg)
    reset(container)
  }
  if (!container.querySelector('.mz-controls')) container.prepend(controls(container))
}

/** Adds zoom/pan controls to every rendered Mermaid diagram, now and after re-renders. */
export function installMermaidZoom(): void {
  const scan = () => document.querySelectorAll<HTMLElement>('.mermaid').forEach(enhance)

  scan()
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true })
}
