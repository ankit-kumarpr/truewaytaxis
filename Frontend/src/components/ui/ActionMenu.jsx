import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MoreVertical } from 'lucide-react'

/**
 * 3-dot action menu. Items: { key, label, icon, onClick, tone?, hidden? }
 * tone: 'default' | 'danger' | 'info' | 'primary'
 * Renders via portal so table overflow never clips the menu.
 */
const TONE = {
  default: 'text-text hover:bg-bg',
  info: 'text-info hover:bg-info-bg',
  primary: 'text-primary hover:bg-primary-light',
  danger: 'text-danger hover:bg-danger-bg',
}

const MENU_WIDTH = 200
const VIEWPORT_PAD = 8

export default function ActionMenu({ items = [], align = 'right' }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0, maxHeight: 320 })
  const btnRef = useRef(null)
  const menuRef = useRef(null)
  const menuId = useId()

  const visible = items.filter((i) => i && !i.hidden)

  const placeMenu = () => {
    const btn = btnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const estimatedH = Math.min(visible.length * 44 + 8, window.innerHeight - VIEWPORT_PAD * 2)
    const measured = menuRef.current?.offsetHeight
    const menuH = measured && measured > 0 ? measured : estimatedH

    let left = align === 'right' ? rect.right - MENU_WIDTH : rect.left
    left = Math.max(VIEWPORT_PAD, Math.min(left, window.innerWidth - MENU_WIDTH - VIEWPORT_PAD))

    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PAD
    const spaceAbove = rect.top - VIEWPORT_PAD
    const openUp = spaceBelow < Math.min(menuH, 240) && spaceAbove > spaceBelow

    let top
    let maxHeight
    if (openUp) {
      maxHeight = Math.max(120, Math.min(spaceAbove - 6, window.innerHeight - VIEWPORT_PAD * 2))
      top = Math.max(VIEWPORT_PAD, rect.top - Math.min(menuH, maxHeight) - 6)
    } else {
      maxHeight = Math.max(120, Math.min(spaceBelow - 6, window.innerHeight - VIEWPORT_PAD * 2))
      top = rect.bottom + 6
      if (top + Math.min(menuH, maxHeight) > window.innerHeight - VIEWPORT_PAD) {
        top = Math.max(VIEWPORT_PAD, window.innerHeight - Math.min(menuH, maxHeight) - VIEWPORT_PAD)
      }
    }

    setPos({ top, left, maxHeight })
  }

  useLayoutEffect(() => {
    if (!open) return undefined
    placeMenu()
    // Re-measure after paint so maxHeight/scroll fit real content
    const id = requestAnimationFrame(placeMenu)
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, align, visible.length])

  useEffect(() => {
    if (!open) return undefined

    const onDown = (e) => {
      if (menuRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onReposition = () => placeMenu()
    const onScrollClose = (e) => {
      // Keep open when scrolling inside the menu itself
      if (menuRef.current?.contains(e.target)) return
      setOpen(false)
    }

    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScrollClose, true)
    window.addEventListener('resize', onReposition)

    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScrollClose, true)
      window.removeEventListener('resize', onReposition)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, align, visible.length])

  if (!visible.length) return null

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        title="Actions"
        onClick={() => setOpen((v) => !v)}
        className={`w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors ${
          open
            ? 'bg-primary-light text-primary'
            : 'bg-[#F3F4F6] text-text-secondary hover:bg-primary-light hover:text-primary'
        }`}
      >
        <MoreVertical size={16} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            style={{
              top: pos.top,
              left: pos.left,
              width: MENU_WIDTH,
              maxHeight: pos.maxHeight,
            }}
            className="fixed z-[200] py-1 rounded-xl border border-border bg-white shadow-xl shadow-black/10 overflow-y-auto overscroll-contain"
          >
            {visible.map((item) => {
              const Icon = item.icon
              const tone = TONE[item.tone || 'default'] || TONE.default
              return (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-[13px] font-medium transition-colors ${tone}`}
                  onClick={() => {
                    setOpen(false)
                    item.onClick?.()
                  }}
                >
                  {Icon && (
                    <span
                      className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 ${
                        item.tone === 'danger'
                          ? 'bg-danger-bg text-danger'
                          : item.tone === 'info'
                            ? 'bg-info-bg text-info'
                            : item.tone === 'primary'
                              ? 'bg-primary-light text-primary'
                              : 'bg-[#F3F4F6] text-text-secondary'
                      }`}
                    >
                      <Icon size={14} />
                    </span>
                  )}
                  <span className="truncate text-left">{item.label}</span>
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </>
  )
}
