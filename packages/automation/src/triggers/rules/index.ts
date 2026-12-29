interface ClockRule {
  time: string
  frequency: 'daily' | 'weekdays' | 'weekly'
  weekday: number
}

// Calendar time follows the device. A repeated local minute in autumn is still one slot.
export function dueSlot(rule: ClockRule, now: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  if (rule.time !== pad(now.getHours()) + ':' + pad(now.getMinutes())) return
  if (rule.frequency === 'weekdays' && [0, 6].includes(now.getDay())) return
  if (rule.frequency === 'weekly' && rule.weekday !== now.getDay()) return
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-') + 'T' + rule.time
}
