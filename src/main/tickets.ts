import type { WindowChoice } from '../shared/types'

type Source = { id: string; name: string }
// Native window identifiers stay in main. A refresh invalidates all tickets.
export class WindowTickets {
  private readonly choices = new Map<string, Source>()
  private armed?: { source: Source; expires: number }
  clear() {
    this.choices.clear()
    this.armed = undefined
  }
  list(sources: Source[], ownId: string): WindowChoice[] {
    this.clear()
    const items: WindowChoice[] = []
    for (const { id, name } of sources) {
      if (!/^window:\d+:0$/.test(id) || id === ownId || !name.trim()) continue
      const ticket = crypto.randomUUID()
      this.choices.set(ticket, { id, name })
      items.push({ ticket, title: name })
    }
    return items
  }
  arm(ticket: string) {
    const source = this.choices.get(ticket)
    this.clear()
    if (!source) return false
    this.armed = { source, expires: Date.now() + 5000 }
    return true
  }
  get pending() {
    return Boolean(this.armed && this.armed.expires > Date.now())
  }
  take() {
    const source = this.pending ? this.armed?.source : undefined
    this.clear()
    return source
  }
}
export function resolveWindow<T extends Source>(sources: T[], selected?: Source) {
  if (!selected) return
  return sources.find(
    (s) => s.id === selected.id && s.name === selected.name && /^window:\d+:0$/.test(s.id),
  )
}
