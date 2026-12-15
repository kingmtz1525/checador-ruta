// Paneles emergentes (bottom sheets) del Tablero compacto: ocultos por
// defecto, uno a la vez, pegados abajo con asa, título y X. Sin fondo
// que bloquee el mapa: mientras el sheet de edición está abierto, la
// base se arrastra y los extremos de la línea de la checada se ajustan
// en el mapa que queda visible arriba del sheet.
//
// Cada sheet lleva su propio formulario; guardar llama a Home (que
// persiste y cierra) y si algo falla el error se muestra dentro del
// sheet, que se queda abierto.

import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Checkpoint, CheckpointDirection, Route } from '../lib/checador'
import { clampToleranceMin, DEFAULT_TOLERANCE_MIN } from '../lib/checador'
import { fetchCheckpointTimes } from '../lib/data'
import { parseGoogleMapsCoords } from '../lib/coords'
import type { LatLng } from '../lib/gps'
import {
  checkpointOrderOptions,
  checkpointPosition,
} from '../lib/checkpointOrder'
import { baseDeleteConfirmText } from '../lib/mapBases'
import { routePathStatusLabel } from '../lib/routeTabs'
import { handleSheetFocus } from './sheetFocus'
import { SheetDelete } from './SheetDelete'

/** Radios de geocerca que ofrece el selector de base. */
export const BASE_RADIUS_OPTIONS = [30, 50, 100, 150]

function BottomSheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="sheet" role="dialog" aria-label={title} onFocus={handleSheetFocus}>
      <div className="sheet-handle" aria-hidden="true" />
      <div className="sheet-head">
        <h2>{title}</h2>
        <button type="button" className="modal-x" onClick={onClose} aria-label="Cerrar">
          ×
        </button>
      </div>
      {children}
    </div>
  )
}

function SheetField({
  label,
  children,
  hint,
}: {
  label: string
  children: ReactNode
  hint?: string
}) {
  return (
    <label className="sheet-field">
      <span className="sheet-label">{label}</span>
      {children}
      {hint && <span className="sheet-hint">{hint}</span>}
    </label>
  )
}

/** Selector de radio de geocerca (30/50/100/150 m; si el valor actual
 *  es otro, también aparece). */
function RadiusSelect({
  value,
  onChange,
}: {
  value: number
  onChange: (radiusM: number) => void
}) {
  const options = BASE_RADIUS_OPTIONS.includes(value)
    ? BASE_RADIUS_OPTIONS
    : [...BASE_RADIUS_OPTIONS, value].sort((a, b) => a - b)
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {options.map((r) => (
        <option key={r} value={r}>
          {r} m
        </option>
      ))}
    </select>
  )
}

/** Botón principal del sheet con estado de guardando y error. */
function SheetSave({
  label,
  busy,
  disabled,
  error,
  onSave,
}: {
  label: string
  busy: boolean
  disabled?: boolean
  error: string | null
  onSave: () => void
}) {
  return (
    <>
      {error && <p className="sheet-error">{error}</p>}
      <button
        type="button"
        className="btn btn-primary sheet-cta"
        onClick={onSave}
        disabled={busy || disabled}
      >
        {busy ? 'Guardando…' : label}
      </button>
    </>
  )
}

/** Envuelve un guardado: ocupado mientras tanto; si falla, el error se
 *  queda en el sheet. */
function useSheetSave() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function coordsLabel(p: LatLng): string {
  return `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`
}

// ---------- Nueva base ----------

export function NuevaBaseSheet({
  point,
  routes,
  defaultRouteId,
  onClose,
  onSave,
}: {
  point: LatLng
  routes: Route[]
  defaultRouteId: string
  onClose: () => void
  onSave: (input: { name: string; routeId: string; radiusM: number }) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [routeId, setRouteId] = useState(defaultRouteId)
  const [radiusM, setRadiusM] = useState(30)
  const { busy, error, run } = useSheetSave()

  return (
    <BottomSheet title="Nueva Base" onClose={onClose}>
      <div className="sheet-form">
        <SheetField label="Nombre de la base">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Base Cuautepec"
            autoFocus
          />
        </SheetField>
        <SheetField label="Ruta asignada">
          <select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </SheetField>
        <div className="sheet-row">
          <SheetField label="Coordenadas">
            <div className="sheet-coords-value">{coordsLabel(point)}</div>
          </SheetField>
          <SheetField label="Radio de geocerca">
            <RadiusSelect value={radiusM} onChange={setRadiusM} />
          </SheetField>
        </div>
        <SheetSave
          label="Guardar base"
          busy={busy}
          disabled={!name.trim() || !routeId}
          error={error}
          onSave={() => void run(() => onSave({ name: name.trim(), routeId, radiusM }))}
        />
      </div>
    </BottomSheet>
  )
}

// ---------- Nueva checada / editar checada ----------

/** Segmentado de sentido: Salida | Retorno. */
function DirectionSegmented({
  value,
  onChange,
  disabled = false,
}: {
  value: CheckpointDirection
  onChange?: (direction: CheckpointDirection) => void
  disabled?: boolean
}) {
  return (
    <div className="segmented" role="group" aria-label="Sentido">
      {(
        [
          ['salida', 'Salida'],
          ['retorno', 'Retorno'],
        ] as [CheckpointDirection, string][]
      ).map(([dir, label]) => (
        <button
          key={dir}
          type="button"
          className={`segmented-btn${value === dir ? ' segmented-btn--on' : ''}`}
          aria-pressed={value === dir}
          disabled={disabled}
          onClick={() => onChange?.(dir)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** Minutos + tolerancia lado a lado. */
function MinutesToleranceRow({
  minutes,
  onMinutes,
  minutesDisabled,
  minutesHint,
  tolerance,
  onTolerance,
}: {
  minutes: string
  onMinutes: (value: string) => void
  minutesDisabled?: boolean
  minutesHint?: string
  tolerance: string
  onTolerance: (value: string) => void
}) {
  return (
    <div className="sheet-row">
      <SheetField label="Minutos desde punto anterior" hint={minutesHint}>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={minutes}
          disabled={minutesDisabled}
          onChange={(e) => onMinutes(e.target.value)}
          placeholder="8"
        />
      </SheetField>
      <SheetField label="Tolerancia (min)">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={30}
          value={tolerance}
          onChange={(e) => onTolerance(e.target.value)}
          placeholder={String(DEFAULT_TOLERANCE_MIN)}
        />
      </SheetField>
    </div>
  )
}

function parseMinutes(value: string): number | null {
  const n = Number(value)
  if (!value.trim() || !Number.isFinite(n) || n <= 0) return null
  return Math.round(n)
}

function parseTolerance(value: string): number {
  if (!value.trim()) return DEFAULT_TOLERANCE_MIN
  return clampToleranceMin(Number(value))
}

export function NuevaChecadaSheet({
  routes,
  defaultRouteId,
  checkpoints,
  originNameFor,
  onClose,
  onSave,
}: {
  /** Rutas para el selector (orden canónico); el mapa ya no lleva
   *  selector de ruta, se elige aquí. */
  routes: Route[]
  /** Última ruta usada, preseleccionada. */
  defaultRouteId: string
  /** Checadas de TODAS las rutas (ambos sentidos); se filtran por la
   *  ruta y el sentido elegidos para el orden "#k — después de X". */
  checkpoints: Checkpoint[]
  /** Nombre de la base de origen según ruta y sentido (CENTRAL /
   *  destino). */
  originNameFor: (routeId: string, direction: CheckpointDirection) => string
  onClose: () => void
  onSave: (input: {
    routeId: string
    name: string
    direction: CheckpointDirection
    order: number
    minutes: number | null
    toleranceMin: number
  }) => Promise<void>
}) {
  const [routeId, setRouteId] = useState(defaultRouteId)
  const [name, setName] = useState('')
  const [direction, setDirection] = useState<CheckpointDirection>('salida')
  const [order, setOrder] = useState<number | null>(null)
  const [minutes, setMinutes] = useState('')
  const [tolerance, setTolerance] = useState(String(DEFAULT_TOLERANCE_MIN))
  const { busy, error, run } = useSheetSave()

  const options = checkpointOrderOptions(
    checkpoints.filter((c) => c.route_id === routeId && c.direction === direction),
    originNameFor(routeId, direction),
  )
  // Por defecto, al final de la ruta.
  const selectedOrder = order ?? options.length

  return (
    <BottomSheet title="Nuevo Punto de Checada" onClose={onClose}>
      <div className="sheet-form">
        <SheetField label="Ruta">
          <select
            value={routeId}
            onChange={(e) => {
              setRouteId(e.target.value)
              setOrder(null)
            }}
          >
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </SheetField>
        <SheetField label="Sentido">
          <DirectionSegmented
            value={direction}
            onChange={(dir) => {
              setDirection(dir)
              setOrder(null)
            }}
          />
        </SheetField>
        <SheetField label="Nombre del punto / meta">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Crucero Central"
            autoFocus
          />
        </SheetField>
        <SheetField label="Orden en la ruta">
          <select
            value={selectedOrder}
            onChange={(e) => setOrder(Number(e.target.value))}
          >
            {options.map((o) => (
              <option key={o.order} value={o.order}>
                {o.label}
              </option>
            ))}
          </select>
        </SheetField>
        <MinutesToleranceRow
          minutes={minutes}
          onMinutes={setMinutes}
          tolerance={tolerance}
          onTolerance={setTolerance}
        />
        <SheetSave
          label="Guardar checada"
          busy={busy}
          disabled={!name.trim() || !routeId}
          error={error}
          onSave={() =>
            void run(() =>
              onSave({
                routeId,
                name: name.trim(),
                direction,
                order: selectedOrder,
                minutes: parseMinutes(minutes),
                toleranceMin: parseTolerance(tolerance),
              }),
            )
          }
        />
      </div>
    </BottomSheet>
  )
}

export function EditarChecadaSheet({
  checkpoint,
  routeName,
  checkpoints,
  originName,
  onClose,
  onSave,
  onDelete,
}: {
  checkpoint: Checkpoint
  routeName: string
  /** Checadas de la ruta (ambos sentidos; se filtra por el suyo). */
  checkpoints: Checkpoint[]
  originName: string
  onClose: () => void
  onSave: (input: {
    name: string
    order: number
    /** Minutos a guardar como banda de todo el día; null = sin tiempo
     *  esperado; 'keep' = tiene tiempos por banda, no tocarlos. */
    minutes: number | null | 'keep'
    toleranceMin: number
  }) => Promise<void>
  onDelete: () => Promise<void>
}) {
  const sameDirection = checkpoints.filter((c) => c.direction === checkpoint.direction)
  const [name, setName] = useState(checkpoint.name)
  const [order, setOrder] = useState(() => checkpointPosition(sameDirection, checkpoint.id))
  const [minutes, setMinutes] = useState('')
  const [tolerance, setTolerance] = useState(
    String(checkpoint.tolerance_min ?? DEFAULT_TOLERANCE_MIN),
  )
  // Tiempos guardados: cargando / ninguno / una banda / varias bandas.
  const [timesKind, setTimesKind] = useState<'loading' | 'none' | 'single' | 'multi'>(
    'loading',
  )
  const { busy, error, run } = useSheetSave()

  useEffect(() => {
    let alive = true
    fetchCheckpointTimes(checkpoint.id)
      .then((times) => {
        if (!alive) return
        if (times.length === 0) setTimesKind('none')
        else if (times.length === 1) {
          setTimesKind('single')
          setMinutes(String(times[0].expected_minutes))
        } else setTimesKind('multi')
      })
      .catch(() => {
        if (alive) setTimesKind('none')
      })
    return () => {
      alive = false
    }
  }, [checkpoint.id])

  const options = checkpointOrderOptions(sameDirection, originName, checkpoint.id)
  const minutesDisabled = timesKind === 'loading' || timesKind === 'multi'

  return (
    <BottomSheet title="Editar punto de checada" onClose={onClose}>
      <div className="sheet-form">
        <SheetField label="Ruta">
          <div className="sheet-coords-value">{routeName}</div>
        </SheetField>
        <SheetField label="Sentido">
          <DirectionSegmented value={checkpoint.direction} disabled />
        </SheetField>
        <SheetField label="Nombre del punto / meta">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </SheetField>
        <SheetField label="Orden en la ruta">
          <select value={order} onChange={(e) => setOrder(Number(e.target.value))}>
            {options.map((o) => (
              <option key={o.order} value={o.order}>
                {o.label}
              </option>
            ))}
          </select>
        </SheetField>
        <MinutesToleranceRow
          minutes={minutes}
          onMinutes={setMinutes}
          minutesDisabled={minutesDisabled}
          minutesHint={
            timesKind === 'multi'
              ? 'Tiempos por banda definidos en Tiempos de checada'
              : undefined
          }
          tolerance={tolerance}
          onTolerance={setTolerance}
        />
        <p className="sheet-hint">
          Arrastra el círculo numerado para mover la línea; los extremos la giran o la
          alargan.
        </p>
        <SheetSave
          label="Guardar"
          busy={busy}
          disabled={!name.trim() || timesKind === 'loading'}
          error={error}
          onSave={() =>
            void run(() =>
              onSave({
                name: name.trim(),
                order,
                minutes: timesKind === 'multi' ? 'keep' : parseMinutes(minutes),
                toleranceMin: parseTolerance(tolerance),
              }),
            )
          }
        />
        <button
          type="button"
          className="btn btn-danger sheet-cta"
          disabled={busy}
          onClick={() => void run(onDelete)}
        >
          Quitar punto
        </button>
      </div>
    </BottomSheet>
  )
}

// ---------- Editar base ----------

export function EditarBaseSheet({
  name: initialName,
  draft,
  radiusM: initialRadiusM,
  routeCount = 1,
  onDraftChange,
  onClose,
  onSave,
  onDelete,
}: {
  name: string
  /** Posición en pantalla (borrador): se actualiza al arrastrar la base
   *  en el mapa o al ubicarla con coordenadas de Google Maps. */
  draft: LatLng
  radiusM: number
  /** En cuántas rutas vive esta base (CENTRAL: 4); la confirmación de
   *  eliminar avisa que se borra de todas. */
  routeCount?: number
  onDraftChange: (coords: LatLng) => void
  onClose: () => void
  onSave: (input: { name: string; radiusM: number }) => Promise<void>
  /** Elimina la base (todas sus filas); Home cierra y el marcador
   *  desaparece. Sin esto, no se ofrece eliminar. */
  onDelete?: () => Promise<void>
}) {
  const [name, setName] = useState(initialName)
  const [radiusM, setRadiusM] = useState(initialRadiusM)
  const { busy, error, run } = useSheetSave()
  const coordsInputId = useId()
  const [coordsText, setCoordsText] = useState('')
  const [coordsInvalid, setCoordsInvalid] = useState(false)
  const parsedCoords = parseGoogleMapsCoords(coordsText)

  function handleLocate() {
    if (!parsedCoords) {
      setCoordsInvalid(true)
      return
    }
    setCoordsInvalid(false)
    onDraftChange(parsedCoords)
  }

  return (
    <BottomSheet title="Editar base" onClose={onClose}>
      <div className="sheet-form">
        <SheetField label="Nombre de la base">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Base Cuautepec"
          />
        </SheetField>
        <div className="sheet-row">
          <SheetField label="Coordenadas">
            <div className="sheet-coords-value">{coordsLabel(draft)}</div>
          </SheetField>
          <SheetField label="Radio de geocerca">
            <RadiusSelect value={radiusM} onChange={setRadiusM} />
          </SheetField>
        </div>
        <div className="sheet-field">
          <label className="sheet-label" htmlFor={coordsInputId}>
            Coordenadas de Google Maps
          </label>
          <div className="sheet-coords-row">
            <input
              id={coordsInputId}
              value={coordsText}
              onChange={(e) => {
                setCoordsText(e.target.value)
                setCoordsInvalid(false)
              }}
              placeholder="20.08189, -98.37034"
            />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleLocate}
              disabled={!parsedCoords}
            >
              Ubicar
            </button>
          </div>
          <span className="sheet-hint">
            En Google Maps mantén presionado el punto, copia las coordenadas y pégalas aquí.
          </span>
          {coordsInvalid && (
            <span className="sheet-error">
              Coordenadas no válidas. Pégalas como 20.08189, -98.37034
            </span>
          )}
        </div>
        <p className="sheet-hint">Arrastra la base en el mapa para moverla.</p>
        <SheetSave
          label="Guardar"
          busy={busy}
          disabled={!name.trim()}
          error={error}
          onSave={() => void run(() => onSave({ name: name.trim(), radiusM }))}
        />
        <button
          type="button"
          className="btn btn-ghost sheet-cta"
          disabled={busy}
          onClick={onClose}
        >
          Cancelar
        </button>
        {onDelete && (
          <SheetDelete
            label="Eliminar base"
            confirmText={baseDeleteConfirmText(initialName, routeCount)}
            busy={busy}
            onDelete={() => void run(onDelete)}
          />
        )}
      </div>
    </BottomSheet>
  )
}

// ---------- Elegir ruta para trazar ----------

/** Picker de "Trazar ruta": el mapa ya no lleva selector de ruta, así
 *  que al tocar Trazar ruta se pregunta qué ruta trazar. Cada botón
 *  dice el estado de su recorrido guardado. */
export function TrazarRutaSheet({
  routes,
  pathsByRoute,
  lastRouteId,
  onClose,
  onChoose,
}: {
  routes: Route[]
  /** Recorridos guardados por ruta (para el estado de cada una). */
  pathsByRoute: Map<string, LatLng[]>
  /** Última ruta usada: se marca en la lista. */
  lastRouteId: string
  onClose: () => void
  onChoose: (routeId: string) => void
}) {
  return (
    <BottomSheet title="¿Qué ruta vas a trazar?" onClose={onClose}>
      <div className="sheet-form">
        <div className="option-list" role="listbox" aria-label="Ruta a trazar">
          {routes.map((r) => {
            const count = pathsByRoute.get(r.id)?.length ?? 0
            return (
              <button
                key={r.id}
                type="button"
                role="option"
                aria-selected={r.id === lastRouteId}
                className={`option-row${r.id === lastRouteId ? ' option-row--on' : ''}`}
                onClick={() => onChoose(r.id)}
              >
                <span className="option-title">{r.name}</span>
                <span className="option-hint">
                  {routePathStatusLabel(count)}
                  {r.id === lastRouteId ? ' · última usada' : ''}
                </span>
              </button>
            )
          })}
        </div>
        <button
          type="button"
          className="btn btn-ghost sheet-cta"
          onClick={onClose}
        >
          Cancelar
        </button>
      </div>
    </BottomSheet>
  )
}
