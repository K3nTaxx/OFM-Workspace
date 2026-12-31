import type { ReactNode } from "react"

export function Toolbar({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <header className="toolbar">
      {children}
      {busy && (
        <div className="toolbar-progress">
          <span />
        </div>
      )}
    </header>
  )
}
