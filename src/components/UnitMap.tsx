// Mapa del Tablero: Leaflet + OpenStreetMap (gratis, sin llave).
// Unidades del rol del día como marcadores con su número (color = estado
// del día) y puntos de checada como CÍRCULOS NUMERADOS (su orden en la
// ruta y sentido) sobre su LÍNEA de lado a lado de la carretera, sin
// etiqueta de nombre para que nada se encime (al tocar el círculo se ve
// el nombre: el dueño abre su sheet de edición; los demás, un popup).
// Arrastrar el círculo mueve TODA la línea; los extremos solo se
// muestran y arrastran cuando esa checada está seleccionada (su sheet
// abierto), para girarla o alargarla. Las bases son cuadros azules con
// su nombre en halo blanco. Los controles flotantes (capas, mapa
// completo, banner de modo, barra de trazo) los pinta Home encima.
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
import { mapLayerById } from '../lib/mapLayers'
import type { MapLayerId } from '../lib/mapLayers'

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
  /** Resaltado solo mientras se traza esa ruta; en reposo todos los
   *  recorridos se dibujan igual (azul sólido semitransparente). */
  highlighted: boolean
}

export interface MapCheckpoint {
  id: string
  name: string
  /** Número del punto dentro de su ruta y sentido (círculo numerado). */
  orderIndex: number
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
   *  para el mapa normal y el completo, recordada en localStorage).
   *  El switch Satélite/Calles lo pinta Home como control flotante. */
  layerId: MapLayerId
  /** ¿Se pueden arrastrar las metas? (el dueño y los checadores con
   *  acceso a la ruta; RLS decide en el servidor si el cambio se guarda). */
  canDrag: boolean
  onCheckpointDragged: (checkpointId: string, lat: number, lng: number) => void
  /** Al soltar un extremo de la línea: nueva orientación y largo. */
  onCheckpointLineChanged: (checkpointId: string, bearingDeg: number, lineLengthM: number) => void
  /** Modo de mapa activo (+ Base / + Checada / Trazar ruta): tocar el
   *  mapa ubica el punto o agrega un punto del recorrido. */
  placing?: boolean
  onMapClick?: (lat: number, lng: number) => void
  /** Punto nuevo pendiente de confirmar (se dibuja en el mapa mientras
   *  su sheet está abierto). */
  pendingPoint?: LatLng | null
  /** Texto del marcador pendiente (por defecto «Nuevo punto»). */
  pendingLabel?: string
  /** Al tocar una checada (solo el dueño, en estado limpio): abre su
   *  sheet de edición. Sin este callback, tocarla muestra su nombre en
   *  un popup. */
  onCheckpointClick?: (checkpointId: string) => void
  /** Checada seleccionada (su sheet de edición abierto): solo de ella
   *  se muestran y arrastran los extremos de la línea. */
  selectedCheckpointId?: string | null
  /** ¿Se puede editar bases tocándolas? (solo el dueño). Al tocar una
   *  base se abre su sheet de edición: las bases no se arrastran
   *  directo, para que no se muevan sin querer al desplazar el mapa. */
  canEditBases?: boolean
  /** Al tocar una base: abre su sheet de edición. */
  onBaseClick?: (name: string) => void
  /** Nombre de la base cuyo sheet de edición está abierto (null si
   *  ninguna): solo esa es arrastrable. */
  editingBaseName?: string | null
  /** Al arrastrar la base en edición: posición en pantalla, SIN
   *  guardar todavía (se guarda con Guardar en el sheet). */
  onBaseDrag?: (name: string, lat: number, lng: number) => void
  /** Recorridos guardados por ruta (polilíneas). */
  routePaths?: MapRoutePath[]
  /** Borrador del recorrido que se está trazando (null cuando no se
   *  está trazando): puntos arrastrables para moverlos; tocar un
   *  punto lo quita. */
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

/** Checada: círculo numerado ámbar (número = orden en su ruta y
 *  sentido), sin etiqueta de nombre. La aproximada lleva el borde
 *  punteado. */
function checkpointIcon(cp: MapCheckpoint): L.DivIcon {
  const label = cp.orderIndex >= 1 ? String(cp.orderIndex) : '•'
  const cls = cp.approximate ? 'um-cp-num um-cp-num--approx' : 'um-cp-num'
  return L.divIcon({
    className: '',
    html: `<div class="${cls}">${label}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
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

/** Contenido del popup de una checada para quien no la edita: solo su
 *  nombre (el círculo numerado no lleva etiqueta). Se crea nuevo en
 *  cada apertura (sin innerHTML con datos del usuario). */
function namePopupContent(name: string): HTMLElement {
  const wrap = L.DomUtil.create('div', 'um-popup')
  const title = L.DomUtil.create('b', 'um-popup-title', wrap)
  title.textContent = name
  return wrap
}

export default function UnitMap({
  units,
  checkpoints,
  bases,
  center,
  layerId,
  canDrag,
  onCheckpointDragged,
  onCheckpointLineChanged,
  placing = false,
  onMapClick,
  pendingPoint = null,
  pendingLabel = 'Nuevo punto',
  onCheckpointClick,
  selectedCheckpointId = null,
  canEditBases = false,
  onBaseClick,
  editingBaseName = null,
  onBaseDrag,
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
  // Último arrastre por marcador: el toque que sigue a un arrastre no
  // debe contar como click (abriría el sheet al soltar la meta).
  const lastDragEnd = useRef(new Map<string, number>())
  const dragCallback = useRef(onCheckpointDragged)
  const lineCallback = useRef(onCheckpointLineChanged)
  const canDragRef = useRef(canDrag)
  const checkpointsRef = useRef(checkpoints)
  const placingRef = useRef(placing)
  const mapClickCallback = useRef(onMapClick)
  const checkpointClickCallback = useRef(onCheckpointClick)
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
    checkpointClickCallback.current = onCheckpointClick
    canEditBasesRef.current = canEditBases
    baseClickCallback.current = onBaseClick
    baseDragCallback.current = onBaseDrag
    draftDragCallback.current = onDraftPointDragged
    draftDeleteCallback.current = onDraftPointDelete
  })

  // Crear el mapa una sola vez; en StrictMode el desmontaje lo destruye.
  // La capa base la pone el efecto de capas (satélite por defecto). El
  // zoom va abajo a la izquierda: arriba viven los controles flotantes
  // (mapa completo y switch de capas).
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return
    const m = L.map(el, { zoomControl: false })
    L.control.zoom({ position: 'bottomleft' }).addTo(m)
    const bounds = L.latLngBounds([
      [center.lat, center.lng],
      ...bases.map((b) => [b.lat, b.lng] as [number, number]),
      ...checkpoints.map((c) => [c.lat, c.lng] as [number, number]),
    ])
    m.fitBounds(bounds.pad(0.15))
    // Modo de mapa activo: tocar el mapa ubica el punto o agrega un
    // punto del recorrido.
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

  // Capa base del mapa (satélite híbrido o calles, retina con llave
  // de MapTiler): se cambia sin recrear el mapa. Home la recuerda en
  // localStorage.
  useEffect(() => {
    if (!map) return
    const old = tileLayerRef.current
    if (old) old.remove()
    const def = mapLayerById(layerId)
    const layer = L.tileLayer(def.url, {
      maxZoom: def.maxZoom,
      attribution: def.attribution,
      tileSize: def.tileSize,
      zoomOffset: def.zoomOffset,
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

  // Sincronizar metas: línea delgada de lado a lado con un círculo
  // numerado en el centro. El círculo mueve toda la línea; los
  // extremos (girar/alargar) solo existen en la checada seleccionada.
  useEffect(() => {
    if (!map) return
    const seen = new Set<string>()
    for (const cp of checkpoints) {
      seen.add(cp.id)
      const ends = lineLatLngs(cp)
      const isSelected = cp.id === selectedCheckpointId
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
          weight: 3,
          opacity: 0.85,
          dashArray: cp.approximate ? '7 7' : undefined,
        }).addTo(map)
        checkpointLines.current.set(cp.id, p)
      }
      // Los extremos: solo en la checada seleccionada.
      const endMarkers = checkpointEnds.current.get(cp.id)
      if (!isSelected) {
        if (endMarkers) {
          for (const em of endMarkers) em.remove()
          checkpointEnds.current.delete(cp.id)
        }
      } else if (endMarkers) {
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
      // El círculo numerado del centro (arrastrable: mueve toda la línea).
      const existing = checkpointMarkers.current.get(cp.id)
      if (existing) {
        existing.setLatLng([cp.lat, cp.lng])
        existing.setIcon(checkpointIcon(cp))
        if (existing.dragging) {
          if (canDragRef.current) existing.dragging.enable()
          else existing.dragging.disable()
        }
        existing.unbindPopup()
        if (!checkpointClickCallback.current) {
          existing.bindPopup(() => namePopupContent(cp.name))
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
          lastDragEnd.current.set(cp.id, Date.now())
          const ll = marker.getLatLng()
          const lat = Number(ll.lat.toFixed(6))
          const lng = Number(ll.lng.toFixed(6))
          dragCallback.current(cp.id, lat, lng)
        })
        // Tocar la checada: el dueño abre su sheet de edición (Home
        // decide si el estado lo permite); sin callback, popup con el
        // nombre. El toque justo después de arrastrar no cuenta.
        marker.on('click', () => {
          if (Date.now() - (lastDragEnd.current.get(cp.id) ?? 0) < 350) return
          checkpointClickCallback.current?.(cp.id)
        })
        if (!checkpointClickCallback.current) {
          marker.bindPopup(() => namePopupContent(cp.name))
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
  }, [map, checkpoints, canDrag, selectedCheckpointId, onCheckpointClick])

  // Sincronizar bases de referencia (CENTRAL / destino): un cuadro azul
  // por lugar. No se arrastran directo (se movían sin querer al
  // desplazar el mapa): el dueño toca una base, se abre su sheet y solo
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
        // Tocar una base abre su sheet de edición (solo el dueño y
        // fuera de los modos de mapa; Home confirma el estado limpio).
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

  // Sincronizar recorridos guardados: todos en azul sólido
  // semitransparente; el de la ruta que se está trazando, resaltado.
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
          rp.highlighted
            ? { color: '#2563eb', weight: 5, opacity: 0.95, dashArray: '' }
            : { color: '#2563eb', weight: 3, opacity: 0.55, dashArray: '' },
        )
      } else {
        const line = L.polyline(latLngs, {
          color: '#2563eb',
          weight: rp.highlighted ? 5 : 3,
          opacity: rp.highlighted ? 0.95 : 0.55,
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

  // Sincronizar el borrador del recorrido que se está trazando:
  // polilínea azul continua + un marcador arrastrable por punto.
  // Tocar un punto lo quita; arrastrarlo lo mueve.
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
          lastDragEnd.current.set(`draft-${index}`, Date.now())
          const ll = marker.getLatLng()
          const lat = Number(ll.lat.toFixed(6))
          const lng = Number(ll.lng.toFixed(6))
          draftDragCallback.current?.(index, lat, lng)
        })
        // Tocar el punto lo quita (el toque tras arrastrar no cuenta).
        marker.on('click', () => {
          if (Date.now() - (lastDragEnd.current.get(`draft-${index}`) ?? 0) < 350) return
          draftDeleteCallback.current?.(index)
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
    </div>
  )
}
