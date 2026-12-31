import { callType, themeColor } from "../data/catalog"
import type { CallType } from "../data/types"
import { Tag } from "./Controls"

export const TypeTag = ({ type }: { type: CallType }) => {
  const t = callType(type)
  return <Tag color={t.color}>{t.label}</Tag>
}

export const ThemeTag = ({ label, onRemove }: { label: string; onRemove?: () => void }) => (
  <Tag color={themeColor(label)} onRemove={onRemove}>
    {label}
  </Tag>
)
