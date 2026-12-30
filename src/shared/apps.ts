export function appNameKey(name: string) {
  return name.toLowerCase().replace(/ +/g, '')
}
export function validAppQuery(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length <= 64 &&
    name.trim() === name &&
    /^[\p{L}\p{N}][\p{L}\p{N} ._+()（）#-]*$/u.test(name) &&
    (name.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2 &&
    !/\.(exe|lnk|cmd|bat|ps1)$/i.test(name)
  )
}
