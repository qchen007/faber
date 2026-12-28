export type Hook<Event> = (event: Readonly<Event>, signal: AbortSignal) => Promise<void>
