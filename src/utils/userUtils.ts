/**
 * Derives a clean two-letter uppercase monogram/initials string from a user's full name.
 * Handles single names, multi-word names, whitespace, and empty fallbacks gracefully.
 *
 * Examples:
 * - "Alex Morgan" -> "AM"
 * - "Sarah" -> "SA"
 * - "John Doe Smith" -> "JS"
 * - "" / undefined -> "AM"
 */
export function getUserInitials(name?: string): string {
  if (!name) return 'AM';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AM';
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
