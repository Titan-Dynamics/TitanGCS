/** MAV_SEVERITY as text. Its full name ('WARNING') is enumName(MAV_SEVERITY, s). */
import { MAV_SEVERITY } from '../mavlink/generated/enums.ts'
import { enumName, enumWords } from '../mavlink/names.ts'

/** By MAV_SEVERITY, as a message list tags them. */
export const SEVERITY_SHORT = ['EMERG', 'ALERT', 'CRIT', 'ERROR', 'WARN', 'NOTICE', 'INFO', 'DEBUG'] as const

/** 'WARN', or as 'words' 'Warning'; undefined for a value that is not a severity. */
export function severityText(s: number, form: 'short' | 'words' = 'short'): string | undefined {
  if (form === 'short') return SEVERITY_SHORT[s]
  const name = enumName(MAV_SEVERITY, s)
  return name === undefined ? undefined : enumWords(name)
}
