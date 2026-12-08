/**
 * Readable label for a model id before ACP reports display names, e.g.
 * `qwen-local` → `Qwen Local`, `opencode-go/gpt-6` → `Gpt 6`.
 */
export function modelDisplayName(id: string): string {
  const slash = id.lastIndexOf('/');
  const name = slash === -1 ? id : id.slice(slash + 1);
  return name
    .split(/[-_.]+/u)
    .filter((part) => part !== '')
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' ');
}
