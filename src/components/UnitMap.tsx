// Mapa del Tablero: Leaflet + OpenStreetMap (gratis, sin llave).
// Unidades del rol del día como marcadores con su número (color = estado
// del día) y puntos de checada como METAS (bandera a cuadros) que se
// pueden arrastrar: al soltar, la nueva posición se guarda en el
// checkpoint. CENTRAL y el destino salen como referencia.
//
// Leaflet directo, sin react-leaflet: el mapa se crea una vez en un
// efecto y los marcadores se sincronizan en otro, para que React 18
// StrictMode (doble montaje en desarrollo) no deje dos mapas.

import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import '../map.css'
import type { LatLng } from '../lib/gps'
import type { UnitDayStatus } from '../lib/crossing'

export interface MapUnit {
  unitId: string
  unitNumber: string
  lat: number
  lng: number
  status: UnitDayStatus
}

export interface MapCheckpoint {
  id: string
  name: string
  lat: number
  lng: number
  radiusM: number
  /** true cuando la coordenada es aproximada (constante, no guardada
   *  en la base): el mapa lo marca y Cesar la arrastra a su lugar. */
  approximate: boolean
}

export interface MapBase {
  name: string
  lat: number
  lng: number
}

interface UnitMapProps {
  units: MapUnit[]
  checkpoints: MapCheckpoint[]
  bases: MapBase[]
  /** Centro inicial del mapa (el corredor CENTRAL–destino). */
  center: LatLng
  /** ¿Se pueden arrastrar las metas? (el dueño y los checadores con
   *  acceso a la ruta; RLS decide en el servidor si el cambio se guarda). */
  canDrag: boolean
  onCheckpointDragged: (checkpointId: string, lat: number, lng: number) => void
}

function unitIcon(unit: MapUnit): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div class="um-unit um-unit--${unit.status}">${unit.unitNumber}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  })
}

function checkpointIcon(cp: MapCheckpoint): L.DivIcon {
  const approx = cp.approximate ? ' um-flag-label--approx' : ''
  return L.divIcon({
    className: '',
    html:
      `<div class="um-flag-wrap"><div class="um-flag"></div><div class="um-flag-pole"></div>` +
      `<div class="um-flag-label${approx}">${cp.name}</div></div>`,
    iconSize: [64, 40],
    iconAnchor: [32, 20],
  })
}

function baseIcon(base: MapBase): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div class="um-base-wrap"><div class="um-base-dot"></div><div class="um-base-label">${base.name}</div></div>`,
    iconSize: [90, 24],
    iconAnchor: [45, 6],
  })
}

export default function UnitMap({ units, checkpoints, bases, center, canDrag, onCheckpointDragged }: UnitMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const unitMarkers = useRef(new Map<string, L.Marker>())
  const checkpointMarkers = useRef(new Map<string, L.Marker>())
  const checkpointCircles = useRef(new Map<string, L.Circle>())
  const baseMarkers = useRef(new Map<string, L.Marker>())
  const [map, setMap] = useState<L.Map | null>(null)
  const dragCallback = useRef(onCheckpointDragged)
  const canDragRef = useRef(canDrag)

  // Las metas se crean una vez; el callback y el permiso de arrastre
  // pueden cambiar sin recrear los marcadores.
  useEffect(() => {
    dragCallback.current = onCheckpointDragged
    canDragRef.current = canDrag
  })

  // Crear el mapa una sola vez; en StrictMode el desmontaje lo destruye.
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return
    const m = L.map(el, { zoomControl: true })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m)
    const bounds = L.latLngBounds([
      [center.lat, center.lng],
      ...bases.map((b) => [b.lat, b.lng] as [number, number]),
      ...checkpoints.map((c) => [c.lat, c.lng] as [number, number]),
    ])
    m.fitBounds(bounds.pad(0.15))
    mapRef.current = m
    setMap(m)
    // El contenedor puede medir 0 al montar: recalcular tamaño.
    const t = window.setTimeout(() => m.invalidateSize(), 100)
    const unitM = unitMarkers.current
    const cpM = checkpointMarkers.current
    const cpC = checkpointCircles.current
    const baseM = baseMarkers.current
    return () => {
      window.clearTimeout(t)
      m.remove()
      mapRef.current = null
      unitM.clear()
      cpM.clear()
      cpC.clear()
      baseM.clear()
      setMap(null)
    }
    // Solo al montar: el centro y los puntos iniciales fijan el encuadre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sincronizar marcadores de unidades (se mueven con el GPS).
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const unit of units) {
      seen.add(unit.unitId)
      const existing = unitMarkers.current.get(unit.unitId)
      if (existing) {
        existing.setLatLng([unit.lat, unit.lng])
        existing.setIcon(unitIcon(unit))
      } else {
        const marker = L.marker([unit.lat, unit.lng], { icon: unitIcon(unit), interactive: false })
        marker.addTo(map)
        unitMarkers.current.set(unit.unitId, marker)
      }
    }
    for (const [id, marker] of [...unitMarkers.current]) {
      if (!seen.has(id)) {
        marker.remove()
        unitMarkers.current.delete(id)
      }
    }
  }, [map, units])

  // Sincronizar metas (checadas) y sus radios; arrastrables si se puede.
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const cp of checkpoints) {
      seen.add(cp.id)
      const circle = checkpointCircles.current.get(cp.id)
      if (circle) {
        circle.setLatLng([cp.lat, cp.lng])
        circle.setRadius(cp.radiusM)
      } else {
        const c = L.circle([cp.lat, cp.lng], {
          radius: cp.radiusM,
          color: '#b45309',
          weight: 1,
          fillOpacity: 0.08,
        }).addTo(map)
        checkpointCircles.current.set(cp.id, c)
      }
      const existing = checkpointMarkers.current.get(cp.id)
      if (existing) {
        existing.setLatLng([cp.lat, cp.lng])
        existing.setIcon(checkpointIcon(cp))
        if (existing.dragging) {
          if (canDragRef.current) existing.dragging.enable()
          else existing.dragging.disable()
        }
      } else {
        const marker = L.marker([cp.lat, cp.lng], {
          icon: checkpointIcon(cp),
          draggable: canDrag,
        })
        marker.on('dragend', () => {
          const ll = marker.getLatLng()
          const lat = Number(ll.lat.toFixed(6))
          const lng = Number(ll.lng.toFixed(6))
          dragCallback.current(cp.id, lat, lng)
        })
        marker.addTo(map)
        checkpointMarkers.current.set(cp.id, marker)
      }
    }
    for (const [id, marker] of [...checkpointMarkers.current]) {
      if (!seen.has(id)) {
        marker.remove()
        checkpointMarkers.current.delete(id)
        checkpointCircles.current.get(id)?.remove()
        checkpointCircles.current.delete(id)
      }
    }
  }, [map, checkpoints, canDrag])

  // Sincronizar bases de referencia (CENTRAL / destino).
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const base of bases) {
      seen.add(base.name)
      const existing = baseMarkers.current.get(base.name)
      if (existing) {
        existing.setLatLng([base.lat, base.lng])
      } else {
        const marker = L.marker([base.lat, base.lng], {
          icon: baseIcon(base),
          interactive: false,
        })
        marker.addTo(map)
        baseMarkers.current.set(base.name, marker)
      }
    }
    for (const [name, marker] of [...baseMarkers.current]) {
      if (!seen.has(name)) {
        marker.remove()
        baseMarkers.current.delete(name)
      }
    }
  }, [map, bases])

  return <div ref={containerRef} className="unit-map" aria-label="Mapa de unidades en vivo" />
}
