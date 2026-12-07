// Mapa del Tablero: Leaflet + OpenStreetMap (gratis, sin llave).
// Unidades del rol del día como marcadores con su número (color = estado
// del día) y puntos de checada como LÍNEAS de lado a lado de la carretera
// (una meta de carrera), con un punto en el centro y el nombre del punto.
// La línea se puede ajustar: arrastrar el centro mueve TODA la línea;
// arrastrar un extremo la gira o la alarga. Al soltar, el cambio se
// guarda en el checkpoint. CENTRAL y el destino salen como referencia.
//
// Leaflet directo, sin react-leaflet: el mapa se crea una vez en un
// efecto y los marcadores se sincronizan en otro, para que React 18
// StrictMode (doble montaje en desarrollo) no deje dos mapas.

import { useEffect, useId, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import '../map.css'
import type { LatLng } from '../lib/gps'
import type { UnitDayStatus } from '../lib/crossing'
import { parseGoogleMapsCoords } from '../lib/coords'
import { checkpointLine, lineBearingAndLength } from '../lib/crossing'
import { MAP_LAYERS, mapLayerById } from '../lib/mapLayers'
import type { MapLayerId } from '../lib/mapLayers'
import type { BaseEditState } from '../lib/baseEdit'

export interface MapUnit {
  unitId: string
  unitNumber: string
  lat: number
  lng: number
  /** 'prueba' es una unidad de prueba (color y etiqueta de su ruta). */
  status: UnitDayStatus | 'prueba'
  /** Color de fondo del círculo (por defecto, el de su estado). Las
   *  unidades de prueba llevan el color de su ruta. */
  color?: string
  /** Etiqueta corta bajo el círculo (la ruta de una unidad de prueba). */
  label?: string
}

/** Recorrido guardado de una ruta, para dibujarlo en el mapa. */
export interface MapRoutePath {
  routeId: string
  routeName: string
  points: LatLng[]
  /** La ruta seleccionada se dibuja fuerte; las demás, tenues. */
  selected: boolean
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
  /** true cuando la coordenada es la aproximada de arranque (la base
   *  aún no tiene coordenadas guardadas). */
  approximate?: boolean
}

interface UnitMapProps {
  units: MapUnit[]
  checkpoints: MapCheckpoint[]
  bases: MapBase[]
  /** Centro inicial del mapa (el corredor CENTRAL–destino). */
  center: LatLng
  /** Capa activa del mapa: la lleva Home (una sola fuente de verdad
   *  para el mapa normal y el completo, recordada en localStorage). */
  layerId: MapLayerId
  /** Al cambiar de capa en el selector: Home la guarda y la pasa a
   *  los dos mapas. */
  onLayerChange: (id: MapLayerId) => void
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
  /** Texto del marcador pendiente (por defecto «Nuevo punto»). */
  pendingLabel?: string
  /** ¿Se pueden quitar puntos desde el mapa? (solo el dueño). */
  canDelete?: boolean
  onCheckpointDelete?: (checkpointId: string, name: string) => void
  /** ¿Se puede editar bases tocándolas? (solo el dueño). Al tocar
   *  una base se abre su diálogo (Editar / Guardar / Cancelar): las
   *  bases no se arrastran directo, para que no se muevan sin querer
   *  al desplazar el mapa. */
  canEditBases?: boolean
  /** Al tocar una base: abre su diálogo de edición. */
  onBaseClick?: (name: string) => void
  /** Nombre de la base que se está editando ahora (null si ninguna):
   *  solo esa es arrastrable. */
  editingBaseName?: string | null
  /** Al arrastrar la base en edición: posición en pantalla, SIN
   *  guardar todavía (se guarda con Guardar en el diálogo). */
  onBaseDrag?: (name: string, lat: number, lng: number) => void
  /** Estado del diálogo de edición de bases (null = cerrado). */
  baseEdit?: BaseEditState | null
  /** "Editar" en el diálogo: esa base se vuelve arrastrable. */
  onBaseEditStart?: (name: string) => void
  /** "Guardar" en el diálogo: persiste la posición arrastrada. */
  onBaseSave?: (name: string) => void
  /** "Cancelar" en el diálogo: descarta el movimiento. */
  onBaseCancel?: () => void
  /** "Ubicar" en el diálogo: coordenadas pegadas de Google Maps; el
   *  marcador salta a esa posición como borrador (sin guardar). */
  onBaseCoords?: (name: string, coords: LatLng) => void
  /** Recorridos guardados por ruta (polilíneas). */
  routePaths?: MapRoutePath[]
  /** Borrador del recorrido que se está marcando (null cuando no se
   *  está marcando): puntos arrastrables para moverlos. */
  draftPath?: LatLng[] | null
  onDraftPointDragged?: (index: number, lat: number, lng: number) => void
  onDraftPointDelete?: (index: number) => void
}

function unitIcon(unit: MapUnit): L.DivIcon {
  const style = unit.color ? ` style="background:${unit.color}"` : ''
  if (unit.label) {
    return L.divIcon({
      className: '',
      html:
        `<div class="um-unit-wrap"><div class="um-unit um-unit--${unit.status}"${style}>${unit.unitNumber}</div>` +
        `<div class="um-unit-label">${unit.label}</div></div>`,
      iconSize: [72, 52],
      iconAnchor: [36, 15],
    })
  }
  return L.divIcon({
    className: '',
    html: `<div class="um-unit um-unit--${unit.status}"${style}>${unit.unitNumber}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  })
}

function checkpointIcon(cp: MapCheckpoint): L.DivIcon {
  const approx = cp.approximate ? ' um-cp-label--approx' : ''
  return L.divIcon({
    className: '',
    html:
      `<div class="um-cp-wrap"><div class="um-cp-dot"></div>` +
      `<div class="um-cp-label${approx}">${cp.name}</div></div>`,
    iconSize: [90, 34],
    iconAnchor: [45, 7],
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

function pendingIcon(label: string): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div class="um-pending">${label}</div>`,
    iconSize: [110, 26],
    iconAnchor: [55, 13],
  })
}

function baseIcon(base: MapBase): L.DivIcon {
  const label = base.approximate ? `${base.name} (aprox.)` : base.name
  const dotCls = base.approximate ? 'um-base-dot um-base-dot--approx' : 'um-base-dot'
  return L.divIcon({
    className: '',
    html: `<div class="um-base-wrap"><div class="${dotCls}"></div><div class="um-base-label">${label}</div></div>`,
    iconSize: [90, 24],
    iconAnchor: [45, 6],
  })
}

/** Campo para pegar las coordenadas copiadas de Google Maps en el
 *  diálogo de una base: "Ubicar" pone el marcador en esa posición
 *  como borrador (sin guardar todavía; se guarda con Guardar). */
function BaseCoordsField({ onLocate }: { onLocate: (coords: LatLng) => void }) {
  const inputId = useId()
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)

  function handleLocate() {
    const parsed = parseGoogleMapsCoords(text)
    if (!parsed) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    onLocate(parsed)
  }

  return (
    <div className="um-base-coords">
      <label className="um-base-coords-label" htmlFor={inputId}>
        Coordenadas de Google Maps
      </label>
      <div className="um-base-coords-row">
        <input
          id={inputId}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setInvalid(false)
          }}
          inputMode="text"
          placeholder="20.08189, -98.37034"
        />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={handleLocate}
          disabled={!text.trim()}
        >
          Ubicar
        </button>
      </div>
      <span className="um-base-coords-help">
        En Google Maps mantén presionado el punto, copia las coordenadas y pégalas aquí (p. ej.
        20.08189, -98.37034).
      </span>
      {invalid && (
        <span className="um-base-coords-error">
          Coordenadas no válidas. Pégalas como 20.08189, -98.37034
        </span>
      )}
    </div>
  )
}

/** Punto de paso del borrador de recorrido: círculo azul con su número. */
function draftPointIcon(index: number): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div class="um-path-point">${index + 1}</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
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

/** Contenido del popup de un punto de checada: nombre y, si se puede
 *  borrar, el botón para quitarla. Se crea nuevo en cada apertura (sin
 *  innerHTML con datos del usuario). */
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
  layerId,
  onLayerChange,
  canDrag,
  onCheckpointDragged,
  onCheckpointLineChanged,
  placing = false,
  onMapClick,
  pendingPoint = null,
  pendingLabel = 'Nuevo punto',
  canDelete = false,
  onCheckpointDelete,
  canEditBases = false,
  onBaseClick,
  editingBaseName = null,
  onBaseDrag,
  baseEdit = null,
  onBaseEditStart,
  onBaseSave,
  onBaseCancel,
  onBaseCoords,
  routePaths = [],
  draftPath = null,
  onDraftPointDragged,
  onDraftPointDelete,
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
  // La capa la lleva Home (prop): los dos mapas muestran la misma.
  const dragCallback = useRef(onCheckpointDragged)
  const lineCallback = useRef(onCheckpointLineChanged)
  const canDragRef = useRef(canDrag)
  const checkpointsRef = useRef(checkpoints)
  const placingRef = useRef(placing)
  const mapClickCallback = useRef(onMapClick)
  const deleteCallback = useRef(onCheckpointDelete)
  const canDeleteRef = useRef(canDelete)
  const canEditBasesRef = useRef(canEditBases)
  const baseClickCallback = useRef(onBaseClick)
  const baseDragCallback = useRef(onBaseDrag)
  const draftDragCallback = useRef(onDraftPointDragged)
  const draftDeleteCallback = useRef(onDraftPointDelete)
  const pathLines = useRef(new Map<string, L.Polyline>())
  const draftLine = useRef<L.Polyline | null>(null)
  const draftMarkers = useRef(new Map<number, L.Marker>())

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
    canEditBasesRef.current = canEditBases
    baseClickCallback.current = onBaseClick
    baseDragCallback.current = onBaseDrag
    draftDragCallback.current = onDraftPointDragged
    draftDeleteCallback.current = onDraftPointDelete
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

  // Capa base del mapa (satélite de Esri o calles de OSM): se cambia
  // sin recrear el mapa. Home la recuerda en localStorage.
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
  }, [map, layerId])

  // Marcador del punto nuevo pendiente de confirmar.
  useEffect(() => {
    if (!map) return
    if (pendingPoint) {
      if (pendingMarker.current) {
        pendingMarker.current.setLatLng([pendingPoint.lat, pendingPoint.lng])
        pendingMarker.current.setIcon(pendingIcon(pendingLabel))
      } else {
        const m = L.marker([pendingPoint.lat, pendingPoint.lng], {
          icon: pendingIcon(pendingLabel),
          interactive: false,
        })
        m.addTo(map)
        pendingMarker.current = m
      }
    } else if (pendingMarker.current) {
      pendingMarker.current.remove()
      pendingMarker.current = null
    }
  }, [map, pendingPoint, pendingLabel])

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

  // Sincronizar metas: línea de lado a lado con un punto en el centro
  // y dos extremos arrastrables. El centro mueve toda la línea; un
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
      // El punto del centro (arrastrable: mueve toda la línea).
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

  // Sincronizar bases de referencia (CENTRAL / destino): un cuadro azul
  // por lugar. No se arrastran directo (se movían sin querer al
  // desplazar el mapa): el dueño toca una base, elige Editar y solo
  // entonces esa base es arrastrable; el movimiento solo vive en
  // pantalla hasta Guardar. Al guardar se actualizan todas las filas
  // con ese nombre.
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const base of bases) {
      seen.add(base.name)
      const isEditing = editingBaseName === base.name
      const existing = baseMarkers.current.get(base.name)
      if (existing) {
        existing.setLatLng([base.lat, base.lng])
        existing.setIcon(baseIcon(base))
        if (existing.dragging) {
          if (isEditing) existing.dragging.enable()
          else existing.dragging.disable()
        }
      } else {
        const marker = L.marker([base.lat, base.lng], {
          icon: baseIcon(base),
          draggable: isEditing,
        })
        // Tocar una base abre su diálogo de edición (solo el dueño y
        // fuera de los modos de agregar punto / base / recorrido).
        marker.on('click', () => {
          if (!canEditBasesRef.current || placingRef.current) return
          baseClickCallback.current?.(base.name)
        })
        // Al arrastrar la base en edición: el borrador se mueve en
        // pantalla, SIN guardar todavía.
        marker.on('drag', () => {
          const ll = marker.getLatLng()
          baseDragCallback.current?.(
            base.name,
            Number(ll.lat.toFixed(6)),
            Number(ll.lng.toFixed(6)),
          )
        })
        marker.on('dragend', () => {
          const ll = marker.getLatLng()
          baseDragCallback.current?.(
            base.name,
            Number(ll.lat.toFixed(6)),
            Number(ll.lng.toFixed(6)),
          )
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
  }, [map, bases, editingBaseName])

  // Sincronizar recorridos guardados: la ruta seleccionada en azul
  // fuerte; las demás, tenues (para no saturar el mapa).
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const rp of routePaths) {
      if (rp.points.length < 2) continue
      seen.add(rp.routeId)
      const latLngs = rp.points.map((p) => [p.lat, p.lng] as [number, number])
      const existing = pathLines.current.get(rp.routeId)
      if (existing) {
        existing.setLatLngs(latLngs)
        existing.setStyle(
          rp.selected
            ? { color: '#2563eb', weight: 4, opacity: 0.9 }
            : { color: '#94a3b8', weight: 2, opacity: 0.45, dashArray: '5 7' },
        )
      } else {
        const line = L.polyline(latLngs, {
          color: rp.selected ? '#2563eb' : '#94a3b8',
          weight: rp.selected ? 4 : 2,
          opacity: rp.selected ? 0.9 : 0.45,
          dashArray: rp.selected ? undefined : '5 7',
        })
        line.addTo(map)
        pathLines.current.set(rp.routeId, line)
      }
    }
    for (const [routeId, line] of [...pathLines.current]) {
      if (!seen.has(routeId)) {
        line.remove()
        pathLines.current.delete(routeId)
      }
    }
  }, [map, routePaths])

  // Sincronizar el borrador del recorrido que se está marcando:
  // polilínea punteada + un marcador arrastrable por punto (con popup
  // para quitarlo).
  useEffect(() => {
    if (!map) return
    const line = draftLine.current
    if (!draftPath || draftPath.length === 0) {
      line?.remove()
      draftLine.current = null
      for (const [, marker] of [...draftMarkers.current]) marker.remove()
      draftMarkers.current.clear()
      return
    }
    const latLngs = draftPath.map((p) => [p.lat, p.lng] as [number, number])
    if (line) {
      line.setLatLngs(latLngs)
    } else {
      const created = L.polyline(latLngs, {
        color: '#2563eb',
        weight: 3,
        opacity: 0.9,
        dashArray: '2 6',
      })
      created.addTo(map)
      draftLine.current = created
    }
    const seen = new Set<number>()
    draftPath.forEach((p, index) => {
      seen.add(index)
      const existing = draftMarkers.current.get(index)
      if (existing) {
        existing.setLatLng([p.lat, p.lng])
        existing.setIcon(draftPointIcon(index))
      } else {
        const marker = L.marker([p.lat, p.lng], {
          icon: draftPointIcon(index),
          draggable: true,
        })
        marker.on('dragend', () => {
          const ll = marker.getLatLng()
          const lat = Number(ll.lat.toFixed(6))
          const lng = Number(ll.lng.toFixed(6))
          draftDragCallback.current?.(index, lat, lng)
        })
        marker.bindPopup(() => deletePopupContent(`Punto ${index + 1}`))
        marker.on('popupopen', (e) => {
          const btn = e.popup
            .getElement()
            ?.querySelector<HTMLButtonElement>('.um-popup-delete')
          if (btn) {
            btn.onclick = () => {
              draftDeleteCallback.current?.(index)
              map.closePopup()
            }
          }
        })
        marker.addTo(map)
        draftMarkers.current.set(index, marker)
      }
    })
    for (const [index, marker] of [...draftMarkers.current]) {
      if (!seen.has(index)) {
        marker.remove()
        draftMarkers.current.delete(index)
      }
    }
  }, [map, draftPath])

  return (
    <div className={`unit-map-wrap${placing ? ' unit-map-wrap--placing' : ''}`}>
      <div ref={containerRef} className="unit-map" aria-label="Mapa de unidades en vivo" />
      <div className="um-layers" role="group" aria-label="Capa del mapa">
        {MAP_LAYERS.map((l) => (
          <button
            key={l.id}
            type="button"
            className={`um-layer-btn${l.id === layerId ? ' um-layer-btn--on' : ''}`}
            onClick={() => onLayerChange(l.id)}
            aria-pressed={l.id === layerId}
          >
            {l.label}
          </button>
        ))}
      </div>
      {placing && (
        <div className="um-place-hint">Toca el mapa para ubicar el punto nuevo</div>
      )}
      {baseEdit && baseEdit.status !== 'idle' && (
        <div className="um-base-dialog" role="dialog" aria-label={`Base ${baseEdit.name}`}>
          <b>Base {baseEdit.name}</b>
          {baseEdit.status === 'editing' ? (
            <span>Arrastra la base a su lugar y luego toca Guardar</span>
          ) : (
            <span>¿Qué quieres hacer con esta base?</span>
          )}
          <div className="um-base-dialog-row">
            {baseEdit.status === 'selected' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onBaseEditStart?.(baseEdit.name)}
              >
                Editar
              </button>
            )}
            {baseEdit.status === 'editing' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onBaseSave?.(baseEdit.name)}
              >
                Guardar
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => onBaseCancel?.()}>
              Cancelar
            </button>
          </div>
          <BaseCoordsField
            key={baseEdit.name}
            onLocate={(coords) => onBaseCoords?.(baseEdit.name, coords)}
          />
        </div>
      )}
    </div>
  )
}
