/**
 * What a client reads for a laboratory: "W&A Santos", "W&A Buenaventura",
 * "W&A Guatemala". laboratories.name is the registered company name (Santos
 * carries the full legal name), so the label comes from the city. A lab saved
 * without a city keeps its name; null when neither is recorded.
 */
export function portalLabLabel(lab: { name?: string | null; city?: string | null } | null | undefined): string | null {
  const city = lab?.city?.trim().replace(/\s+city$/i, '')
  if (city) return `W&A ${city}`
  return lab?.name?.trim() || null
}
