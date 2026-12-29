// Each independent read stream has its own counter. A new empty chat also invalidates pending reads.
export function latestReader() {
  let version = 0
  return {
    invalidate() {
      version++
    },
    async read<T>(request: () => Promise<T>, accept: (data: T) => void, reject: (cause: unknown) => void) {
      const ticket = ++version
      try {
        const data = await request()
        if (ticket === version) accept(data)
        return data
      } catch (cause) {
        if (ticket === version) reject(cause)
      }
    },
  }
}
