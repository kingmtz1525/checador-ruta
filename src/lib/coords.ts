// Coordenadas pegadas desde Google Maps: al mantener presionado un
// punto en la app se copian como "20.08189, -98.37034" (latitud,
// longitud en grados decimales). Puro y sin Supabase, para probarlo.

/** Un número decimal simple, con signo opcional ("-98.37", "20.08"). */
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/

/** Parsea lo que se copia de Google Maps y devuelve {lat, lng}, o null
 *  si no son dos coordenadas válidas. Acepta coma, punto y coma o salto
 *  de línea como separador y espacios extra alrededor. Valida rangos
 *  (latitud -90..90, longitud -180..180). */
export function parseGoogleMapsCoords(text: string): { lat: number; lng: number } | null {
  const parts = text
    .split(/[,;\n]/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (parts.length !== 2) return null
  const [latText, lngText] = parts
  if (!DECIMAL.test(latText) || !DECIMAL.test(lngText)) return null
  const lat = Number(latText)
  const lng = Number(lngText)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}
