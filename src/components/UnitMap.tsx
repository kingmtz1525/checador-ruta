// Mapa del Tablero: Leaflet + OpenStreetMap (gratis, sin llave).
// Unidades del rol del día como marcadores con su número (color = estado
// del día) y puntos de checada como LÍNEAS de lado a lado de la carretera
// (una meta de carrera), con la bandera a cuadros en el centro. La línea
// se puede ajustar: arrastrar el centro mueve TODA la línea; arrastrar
// un extremo la gira o la alarga. Al soltar, el cambio se guarda en el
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
import { checkpointLine, lineBearingAndLength } from '../lib/crossing'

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
  /** Orientación de la línea en grados desde el norte (null = 40°,
   *  perpendicular al corredor). */
  bearingDeg: number | null
  /** Largo de la línea en metros (null = 30 m). */
  lineLengthM: number | null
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
  /** Al soltar un extremo de la línea: nueva orientación y largo. */
  onCheckpointLineChanged: (checkpointId: string, bearingDeg: number, lineLengthM: number) => void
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

function lineEndIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: '<div class="um-line-end"></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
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

/** Extremos de la línea de un checkpoint (null si no tiene coordenadas). */
function lineLatLngs(cp: MapCheckpoint): [L.LatLng, L.LatLng] | null {
  const line = checkpointLine({
    lat: cp.lat,
    lng: cp.lng,
    bearing_deg: cp.bearingDeg,
    line_length_m: cp.lineLengthM,
  })
  if (line === null) return null
  return [
    L.latLng(line.a.lat, line.a.lng),
    L.latLng(line.b.lat, line.b.lng),
  ]
}

export default function UnitMap({
  units,
  checkpoints,
  bases,
  center,
  canDrag,
  onCheckpointDragged,
  onCheckpointLineChanged,
}: UnitMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const unitMarkers = useRef(new Map<string, L.Marker>())
  const checkpointMarkers = useRef(new Map<string, L.Marker>())
  const checkpointLines = useRef(new Map<string, L.Polyline>())
  const checkpointEnds = useRef(new Map<string, L.Marker[]>())
  const baseMarkers = useRef(new Map<string, L.Marker>())
  const [map, setMap] = useState<L.Map | null>(null)
  const dragCallback = useRef(onCheckpointDragged)
  const lineCallback = useRef(onCheckpointLineChanged)
  const canDragRef = useRef(canDrag)
  const checkpointsRef = useRef(checkpoints)

  // Las metas se crean una vez; los callbacks, el permiso de arrastre y
  // los datos de la línea pueden cambiar sin recrear los marcadores.
  useEffect(() => {
    dragCallback.current = onCheckpointDragged
    lineCallback.current = onCheckpointLineChanged
    canDragRef.current = canDrag
    checkpointsRef.current = checkpoints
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
    const cpL = checkpointLines.current
    const cpE = checkpointEnds.current
    const baseM = baseMarkers.current
    return () => {
      window.clearTimeout(t)
      m.remove()
      mapRef.current = null
      unitM.clear()
      cpM.clear()
      cpL.clear()
      cpE.clear()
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

  // Sincronizar metas: línea de lado a lado con bandera en el centro y
  // dos extremos arrastrables. El centro mueve toda la línea; un
  // extremo la gira o la alarga.
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const cp of checkpoints) {
      seen.add(cp.id)
      const ends = lineLatLngs(cp)
      // La línea.
      const poly = checkpointLines.current.get(cp.id)
      if (poly) {
        if (ends) poly.setLatLngs(ends)
      } else if (ends) {
        const p = L.polyline(ends, { color: '#b45309', weight: 4, opacity: 0.9 }).addTo(map)
        checkpointLines.current.set(cp.id, p)
      }
      // Los extremos.
      const endMarkers = checkpointEnds.current.get(cp.id)
      if (endMarkers) {
        if (ends) {
          endMarkers[0].setLatLng(ends[0])
          endMarkers[1].setLatLng(ends[1])
        }
        for (const em of endMarkers) {
          if (em.dragging) {
            if (canDragRef.current) em.dragging.enable()
            else em.dragging.disable()
          }
        }
      } else if (ends) {
        const created: L.Marker[] = ends.map((end, index) => {
          const marker = L.marker(end, { icon: lineEndIcon(), draggable: canDrag })
          // Al arrastrar un extremo: la línea sigue en vivo (el otro
          // extremo se espeja respecto al centro).
          marker.on('drag', () => {
            const flag = checkpointMarkers.current.get(cp.id)
            const centerLl = flag ? flag.getLatLng() : L.latLng(cp.lat, cp.lng)
            const e = marker.getLatLng()
            const { bearingDeg, lengthM } = lineBearingAndLength(
              { lat: centerLl.lat, lng: centerLl.lng },
              { lat: e.lat, lng: e.lng },
            )
            const moved = checkpointLine({
              lat: centerLl.lat,
              lng: centerLl.lng,
              bearing_deg: bearingDeg,
              line_length_m: lengthM,
            })
            if (!moved) return
            const latLngs: [L.LatLng, L.LatLng] = [
              L.latLng(moved.a.lat, moved.a.lng),
              L.latLng(moved.b.lat, moved.b.lng),
            ]
            checkpointLines.current.get(cp.id)?.setLatLngs(latLngs)
            const others = checkpointEnds.current.get(cp.id)
            if (others) others[1 - index].setLatLng(latLngs[1 - index])
          })
          // Al soltar: se guarda la nueva orientación y el largo.
          marker.on('dragend', () => {
            const flag = checkpointMarkers.current.get(cp.id)
            const centerLl = flag ? flag.getLatLng() : L.latLng(cp.lat, cp.lng)
            const e = marker.getLatLng()
            const { bearingDeg, lengthM } = lineBearingAndLength(
              { lat: centerLl.lat, lng: centerLl.lng },
              { lat: e.lat, lng: e.lng },
            )
            lineCallback.current(cp.id, bearingDeg, lengthM)
          })
          marker.addTo(map)
          return marker
        })
        checkpointEnds.current.set(cp.id, created)
      }
      // La bandera del centro (arrastrable: mueve toda la línea).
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
        // Al arrastrar el centro: la línea y los extremos siguen en vivo.
        marker.on('drag', () => {
          const ll = marker.getLatLng()
          const current = checkpointsRef.current.find((c) => c.id === cp.id) ?? cp
          const moved = checkpointLine({
            lat: ll.lat,
            lng: ll.lng,
            bearing_deg: current.bearingDeg,
            line_length_m: current.lineLengthM,
          })
          if (!moved) return
          const latLngs: [L.LatLng, L.LatLng] = [
            L.latLng(moved.a.lat, moved.a.lng),
            L.latLng(moved.b.lat, moved.b.lng),
          ]
          checkpointLines.current.get(cp.id)?.setLatLngs(latLngs)
          const endsNow = checkpointEnds.current.get(cp.id)
          if (endsNow) {
            endsNow[0].setLatLng(latLngs[0])
            endsNow[1].setLatLng(latLngs[1])
          }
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
        checkpointLines.current.get(id)?.remove()
        checkpointLines.current.delete(id)
        for (const em of checkpointEnds.current.get(id) ?? []) em.remove()
        checkpointEnds.current.delete(id)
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
