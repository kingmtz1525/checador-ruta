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
import { MAP_LAYERS, loadMapLayer, mapLayerById, saveMapLayer } from '../lib/mapLayers'
import type { MapLayerId } from '../lib/mapLayers'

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
  /** Modo "agregar punto": tocar el mapa ubica el punto nuevo. */
  placing?: boolean
  onMapClick?: (lat: number, lng: number) => void
  /** Punto nuevo pendiente de confirmar (se dibuja en el mapa). */
  pendingPoint?: LatLng | null
  /** ¿Se pueden quitar puntos desde el mapa? (solo el dueño). */
  canDelete?: boolean
  onCheckpointDelete?: (checkpointId: string, name: string) => void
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

function pendingIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: '<div class="um-pending">Nuevo punto</div>',
    iconSize: [110, 26],
    iconAnchor: [55, 13],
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

/** Contenido del popup de una meta: nombre y, si se puede borrar, el
 *  botón para quitarla. Se crea nuevo en cada apertura (sin innerHTML
 *  con datos del usuario). */
function deletePopupContent(name: string): HTMLElement {
  const wrap = L.DomUtil.create('div', 'um-popup')
  const title = L.DomUtil.create('b', 'um-popup-title', wrap)
  title.textContent = name
  const btn = L.DomUtil.create('button', 'um-popup-delete', wrap) as HTMLButtonElement
  btn.type = 'button'
  btn.textContent = 'Quitar punto'
  return wrap
}

export default function UnitMap({
  units,
  checkpoints,
  bases,
  center,
  canDrag,
  onCheckpointDragged,
  onCheckpointLineChanged,
  placing = false,
  onMapClick,
  pendingPoint = null,
  canDelete = false,
  onCheckpointDelete,
}: UnitMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const unitMarkers = useRef(new Map<string, L.Marker>())
  const checkpointMarkers = useRef(new Map<string, L.Marker>())
  const checkpointLines = useRef(new Map<string, L.Polyline>())
  const checkpointEnds = useRef(new Map<string, L.Marker[]>())
  const baseMarkers = useRef(new Map<string, L.Marker>())
  const pendingMarker = useRef<L.Marker | null>(null)
  const [map, setMap] = useState<L.Map | null>(null)
  // Capa del mapa: satélite por defecto (se recuerda en localStorage).
  const [layerId, setLayerId] = useState<MapLayerId>(() => loadMapLayer())
  const dragCallback = useRef(onCheckpointDragged)
  const lineCallback = useRef(onCheckpointLineChanged)
  const canDragRef = useRef(canDrag)
  const checkpointsRef = useRef(checkpoints)
  const placingRef = useRef(placing)
  const mapClickCallback = useRef(onMapClick)
  const deleteCallback = useRef(onCheckpointDelete)
  const canDeleteRef = useRef(canDelete)

  // Las metas se crean una vez; los callbacks, el permiso de arrastre y
  // los datos de la línea pueden cambiar sin recrear los marcadores.
  useEffect(() => {
    dragCallback.current = onCheckpointDragged
    lineCallback.current = onCheckpointLineChanged
    canDragRef.current = canDrag
    checkpointsRef.current = checkpoints
    placingRef.current = placing
    mapClickCallback.current = onMapClick
    deleteCallback.current = onCheckpointDelete
    canDeleteRef.current = canDelete
  })

  // Crear el mapa una sola vez; en StrictMode el desmontaje lo destruye.
  // La capa base la pone el efecto de capas (satélite por defecto).
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return
    const m = L.map(el, { zoomControl: true })
    const bounds = L.latLngBounds([
      [center.lat, center.lng],
      ...bases.map((b) => [b.lat, b.lng] as [number, number]),
      ...checkpoints.map((c) => [c.lat, c.lng] as [number, number]),
    ])
    m.fitBounds(bounds.pad(0.15))
    // Modo "agregar punto": tocar el mapa ubica el punto nuevo.
    m.on('click', (e: L.LeafletMouseEvent) => {
      if (!placingRef.current) return
      mapClickCallback.current?.(e.latlng.lat, e.latlng.lng)
    })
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

  // Capa base del mapa (satélite, calles o claro): se cambia sin
  // recrear el mapa y se recuerda en localStorage.
  useEffect(() => {
    if (!map) return
    const old = tileLayerRef.current
    if (old) old.remove()
    const def = mapLayerById(layerId)
    const layer = L.tileLayer(def.url, {
      maxZoom: def.maxZoom,
      attribution: def.attribution,
    })
    layer.addTo(map)
    tileLayerRef.current = layer
    saveMapLayer(layerId)
  }, [map, layerId])

  // Marcador del punto nuevo pendiente de confirmar.
  useEffect(() => {
    if (!map) return
    if (pendingPoint) {
      if (pendingMarker.current) {
        pendingMarker.current.setLatLng([pendingPoint.lat, pendingPoint.lng])
      } else {
        const m = L.marker([pendingPoint.lat, pendingPoint.lng], {
          icon: pendingIcon(),
          interactive: false,
        })
        m.addTo(map)
        pendingMarker.current = m
      }
    } else if (pendingMarker.current) {
      pendingMarker.current.remove()
      pendingMarker.current = null
    }
  }, [map, pendingPoint])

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
      // La línea (punteada cuando la posición es aproximada: falta
      // ubicarla en su lugar real).
      const poly = checkpointLines.current.get(cp.id)
      if (poly) {
        if (ends) {
          poly.setLatLngs(ends)
          poly.setStyle({ dashArray: cp.approximate ? '7 7' : undefined })
        }
      } else if (ends) {
        const p = L.polyline(ends, {
          color: '#b45309',
          weight: 4,
          opacity: 0.9,
          dashArray: cp.approximate ? '7 7' : undefined,
        }).addTo(map)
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
        existing.unbindPopup()
        if (canDeleteRef.current) existing.bindPopup(() => deletePopupContent(cp.name))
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
        // Popup con el botón para quitar el punto (solo el dueño).
        if (canDeleteRef.current) {
          marker.bindPopup(() => deletePopupContent(cp.name))
          marker.on('popupopen', (e) => {
            const btn = e.popup
              .getElement()
              ?.querySelector<HTMLButtonElement>('.um-popup-delete')
            if (btn) {
              btn.onclick = () => {
                deleteCallback.current?.(cp.id, cp.name)
                map.closePopup()
              }
            }
          })
        }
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
  }, [map, checkpoints, canDrag, canDelete])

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

  return (
    <div className={`unit-map-wrap${placing ? ' unit-map-wrap--placing' : ''}`}>
      <div ref={containerRef} className="unit-map" aria-label="Mapa de unidades en vivo" />
      <div className="um-layers" role="group" aria-label="Capa del mapa">
        {MAP_LAYERS.map((l) => (
          <button
            key={l.id}
            type="button"
            className={`um-layer-btn${l.id === layerId ? ' um-layer-btn--on' : ''}`}
            onClick={() => setLayerId(l.id)}
            aria-pressed={l.id === layerId}
          >
            {l.label}
          </button>
        ))}
      </div>
      {placing && (
        <div className="um-place-hint">Toca el mapa para ubicar el punto nuevo</div>
      )}
    </div>
  )
}
