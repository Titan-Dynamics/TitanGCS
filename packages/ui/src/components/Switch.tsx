import './Switch.css'

export interface SwitchProps {
  checked: boolean
  onChange?: ((checked: boolean) => void) | undefined
  label: string
  disabled?: boolean
}
export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return <button type="button" role="switch" className="sw" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange?.(!checked)}><i /></button>
}
