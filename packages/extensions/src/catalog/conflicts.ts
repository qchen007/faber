export function checkConflict(names: ReadonlySet<string>, name: string) {
  if (names.has(name)) throw new Error('命令已注册 ' + name)
}
