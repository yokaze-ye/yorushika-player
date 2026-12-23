/** 日志脱敏：Cookie/token、URL 查询串和本机用户目录不进日志。 */
export function redactLog(text: string): string {
  return String(text)
    .replace(/((?:cookie|set-cookie|authorization|token|session)\s*[:=]\s*)[^\s;]+/gi, '$1[redacted]')
    .replace(/(https?:\/\/[^\s?#"'<>]+)\?[^\s"'<>]*/gi, '$1?[redacted]')
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+\\/gi, '%USERPROFILE%\\');
}
