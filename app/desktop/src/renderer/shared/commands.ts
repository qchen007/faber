// Presentation hints for the current catalog. RuntimeHost still validates each schedule.
export function expectsName(command: string) {
  return command === '/skill create' || command === '/plugin create'
}

export function isScheduleOption(command: string) {
  return command === '/help' || command === '/version' || expectsName(command)
}

export function splitCommand(command: string) {
  const name = command.split(' ').slice(0, 2).join(' ')
  if (expectsName(name)) return { name, argument: command.slice(name.length).trim() }
  return { name: command, argument: '' }
}
