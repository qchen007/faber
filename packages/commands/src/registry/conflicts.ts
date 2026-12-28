export function checkConflict(names: ReadonlyMap<string, unknown>, name: string) {
  if (names.has(name)) throw new Error('命令已注册 ' + name)
}
