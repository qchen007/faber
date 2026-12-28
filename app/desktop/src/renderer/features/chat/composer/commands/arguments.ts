export function expectsName(command: string) {
  return command === '/skill create' || command === '/plugin create'
}
