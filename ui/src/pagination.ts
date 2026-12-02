// Seitenlogik für lange Listen: Seitenzahl, gültige Seite und der Ausschnitt einer Seite. Seiten sind null-basiert.
export const PAGE_SIZES = [12, 24, 48, 96]

// Anzahl der Seiten; eine leere Liste hat trotzdem eine (leere) Seite.
export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, size)))
}

// Begrenzt eine Seitennummer auf den gültigen Bereich, etwa wenn Einträge gelöscht wurden oder ein Filter greift.
export function clampPage(page: number, total: number, size: number): number {
  return Math.min(Math.max(0, page), pageCount(total, size) - 1)
}

// Anfangs- (inklusive) und Endindex (exklusiv) der Seite im Array.
export function pageBounds(total: number, size: number, page: number): { start: number; end: number } {
  const safeSize = Math.max(1, size)
  const current = clampPage(page, total, safeSize)
  const start = current * safeSize
  return { start, end: Math.min(total, start + safeSize) }
}
