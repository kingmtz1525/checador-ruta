import { describe, expect, it } from 'vitest'
import { parseGoogleMapsCoords } from './coords'

describe('parseGoogleMapsCoords', () => {
  it('acepta el formato que copia Google Maps', () => {
    expect(parseGoogleMapsCoords('20.08189, -98.37034')).toEqual({ lat: 20.08189, lng: -98.37034 })
  })

  it('tolera espacios extra y coordenadas sin espacios', () => {
    expect(parseGoogleMapsCoords('  20.08189,-98.37034  ')).toEqual({
      lat: 20.08189,
      lng: -98.37034,
    })
    expect(parseGoogleMapsCoords('20.08189 ,  -98.37034')).toEqual({
      lat: 20.08189,
      lng: -98.37034,
    })
  })

  it('acepta negativos en latitud y enteros sin decimales', () => {
    expect(parseGoogleMapsCoords('-33.45, -70.66')).toEqual({ lat: -33.45, lng: -70.66 })
    expect(parseGoogleMapsCoords('20, -98')).toEqual({ lat: 20, lng: -98 })
  })

  it('acepta punto y coma o salto de línea como separador', () => {
    expect(parseGoogleMapsCoords('20.08189; -98.37034')).toEqual({
      lat: 20.08189,
      lng: -98.37034,
    })
    expect(parseGoogleMapsCoords('20.08189\n-98.37034')).toEqual({
      lat: 20.08189,
      lng: -98.37034,
    })
  })

  it('acepta los límites del rango', () => {
    expect(parseGoogleMapsCoords('-90, 180')).toEqual({ lat: -90, lng: 180 })
    expect(parseGoogleMapsCoords('90, -180')).toEqual({ lat: 90, lng: -180 })
  })

  it('rechaza un solo número, texto vacío y texto', () => {
    expect(parseGoogleMapsCoords('20.08189')).toBeNull()
    expect(parseGoogleMapsCoords('')).toBeNull()
    expect(parseGoogleMapsCoords('   ')).toBeNull()
    expect(parseGoogleMapsCoords('Tulancingo, Hidalgo')).toBeNull()
    expect(parseGoogleMapsCoords('20.08189, -98.37034, 5')).toBeNull()
  })

  it('rechaza números con letras pegadas', () => {
    expect(parseGoogleMapsCoords('20.08abc, -98.37')).toBeNull()
    expect(parseGoogleMapsCoords('20.08, -98.37N')).toBeNull()
  })

  it('rechaza valores fuera de rango', () => {
    expect(parseGoogleMapsCoords('91, -98.37')).toBeNull()
    expect(parseGoogleMapsCoords('20.08, 200')).toBeNull()
    expect(parseGoogleMapsCoords('-91, 0')).toBeNull()
  })
})
