// Tabla editable del rol, tipo hoja de cálculo: renglones = unidades,
// columnas = TURNO y vueltas (o salidas en Jaltepec). Se edita EN LÍNEA
// en la celda, sin modales ni cambiar de pantalla, y se guarda sola al
// salir de la celda.
//
// Guardado sin recargar todo: cada celda tiene su borrador local y al
// confirmar actualiza el estado local de forma optimista; solo se
// recarga de la base cuando el padre lo pide (cambio de ruta/fecha o
// precarga). Si un guardado falla, el renglón vuelve a su valor anterior
// y se muestra el error junto a la tabla.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, Field } from '../ui/ui'
import {
  addItemRound,
  addItemWithDerivedRounds,
  addRoleItem,
  deleteItemRound,
  deleteRoleItem,
  fetchItemRounds,
  updateItemRound,
  updateRoleItem,
} from '../lib/data'
import {
  SPECIAL_STATUSES,
  deriveRounds,
  specialLabel,
} from '../lib/checador'
import { statusTone } from '../lib/statusTone'
import {
  DEFAULT_ROUND_COUNT,
  buildSalidasColumns,
  buildVueltasGroups,
  detectStatusWord,
  maxRoundsOf,
  nextRoundTimes,
  parseCellTime,
  previousTimeFor,
  roleShapeOf,
  roundShapeOf,
  sortSalidas,
  to12hDisplay,
} from '../lib/roleGrid'
import type {
  CheckinStatus,
  Driver,
  Role,
  RoleItem,
  RoleRound,
  Route,
  Unit,
} from '../lib/checador'

export type ItemWithRounds = RoleItem & { rounds: RoleRound[] }

type CommitResult = 'ok' | 'invalid' | 'error'

/** Celda de texto con borrador local: se edita sin recargar nada y se
 *  guarda al salir de la celda (blur) o con Enter. Escape cancela y
 *  vuelve al valor guardado. Si el guardado no procede ('invalid' o
 *  'error'), la celda vuelve a su valor anterior y parpadea en rojo. */
function CellText({
  value,
  onCommit,
  disabled,
  className,
  placeholder,
  label,
  inputMode,
}: {
  value: string
  onCommit: (v: string) => Promise<CommitResult>
  disabled?: boolean
  className?: string
  placeholder?: string
  label: string
  inputMode?: 'numeric' | 'text'
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    setDraft(null)
  }, [value])
  const shown = draft ?? value
  async function commit() {
    if (draft === null || draft === value) {
      setDraft(null)
      return
    }
    const res = await onCommit(draft)
    setDraft(null)
    if (res !== 'ok') {
      setFlash(true)
      window.setTimeout(() => setFlash(false), 1200)
    }
  }
  return (
    <input
      type="text"
      className={`${className ?? ''}${flash ? ' rg-invalid' : ''}`}
      value={shown}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={label}
      inputMode={inputMode}
      onFocus={() => setDraft((d) => d ?? value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

export default function RoleGrid({
  role,
  route,
  items,
  units,
  drivers,
  canEdit,
  version,
}: {
  role: Role
  route: Route
  items: ItemWithRounds[]
  units: Unit[]
  drivers: Driver[]
  canEdit: boolean
  /** Cambia cada vez que el padre recarga el rol de la base. */
  version: number
}) {
  const isSalidas = route.format === 'salidas'
  const [rows, setRows] = useState<ItemWithRounds[]>(items)
  const [gridError, setGridError] = useState<string | null>(null)
  const [gridNotice, setGridNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newUnitId, setNewUnitId] = useState('')
  const [newShift, setNewShift] = useState('5:10')
  const [newManyShifts, setNewManyShifts] = useState('')

  // Sincroniza con la base solo cuando el padre recarga el rol (cambio
  // de ruta/fecha o precarga): los guardados de celda actualizan el
  // estado local sin recargar, para no perder el foco.
  useEffect(() => {
    setRows(items)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const activeDrivers = useMemo(
    () => drivers.filter((d) => d.status === 'activo'),
    [drivers],
  )

  const shape = useMemo(() => roleShapeOf(rows), [rows])
  const maxRounds = useMemo(() => maxRoundsOf(rows), [rows])
  const columns = useMemo(() => (isSalidas ? buildSalidasColumns() : []), [isSalidas])
  // Encabezado de dos filas para vueltas (como la hoja): arriba el nombre
  // de la vuelta, debajo CENTRAL y el destino. El destino es el nombre
  // de la ruta en mayúsculas (CUAUTEPEC / PEDREGAL / RINCONES).
  const groups = useMemo(
    () =>
      isSalidas
        ? []
        : buildVueltasGroups(shape, maxRounds, route.name.toUpperCase()),
    [isSalidas, shape, maxRounds, route.name],
  )
  const displayRows = useMemo(
    () => (isSalidas ? sortSalidas(rows) : rows),
    [isSalidas, rows],
  )

  function fail(e: unknown): CommitResult {
    setGridError(e instanceof Error ? e.message : 'Error de conexión')
    return 'error'
  }

  /** Actualización optimista de un renglón: cambia el estado local,
   *  guarda en la base y, si falla, restaura el renglón como estaba. */
  async function commitRowPatch(
    item: ItemWithRounds,
    next: ItemWithRounds,
    save: () => Promise<void>,
  ): Promise<CommitResult> {
    setRows((prev) => prev.map((r) => (r.id === item.id ? next : r)))
    try {
      await save()
      return 'ok'
    } catch (e) {
      setRows((prev) => prev.map((r) => (r.id === item.id ? item : r)))
      return fail(e)
    }
  }

  function patchRound(
    item: ItemWithRounds,
    roundId: string,
    patch: Partial<RoleRound>,
  ): ItemWithRounds {
    return {
      ...item,
      rounds: item.rounds.map((r) => (r.id === roundId ? { ...r, ...patch } : r)),
    }
  }

  /** TURNO (o HORA de salida en Jaltepec). `previous24` es la hora de
   *  la salida anterior en Jaltepec, para la regla de secuencia; el
   *  TURNO de un renglón de vueltas no tiene anterior. */
  async function commitTurno(
    item: ItemWithRounds,
    raw: string,
    previous24?: string | null,
  ): Promise<CommitResult> {
    const time = parseCellTime(raw, previous24)
    if (!time) {
      setGridError(
        `"${raw.trim()}" no es una hora válida. Escribe la hora como 6:02, 2:00 o 6:02 pm.`,
      )
      return 'invalid'
    }
    if (time === item.departure_time) return 'ok'
    return commitRowPatch(item, { ...item, departure_time: time }, () =>
      updateRoleItem(item.id, { departureTime: time }),
    )
  }

  async function commitRowNote(item: ItemWithRounds, raw: string): Promise<CommitResult> {
    const note = raw.trim()
    if (note === item.note) return 'ok'
    return commitRowPatch(item, { ...item, note }, () =>
      updateRoleItem(item.id, { note }),
    )
  }

  async function commitUnit(item: ItemWithRounds, unitId: string): Promise<void> {
    const id = unitId || null
    if (id === item.unit_id) return
    const unit = id ? unitById.get(id) : undefined
    await commitRowPatch(
      item,
      { ...item, unit_id: id, driver_id: unit?.driver_id ?? item.driver_id },
      () =>
        updateRoleItem(item.id, {
          unitId: id,
          driverId: unit?.driver_id ?? item.driver_id,
        }),
    )
  }

  async function commitDriver(item: ItemWithRounds, driverId: string): Promise<void> {
    const id = driverId || null
    if (id === item.driver_id) return
    await commitRowPatch(item, { ...item, driver_id: id }, () =>
      updateRoleItem(item.id, { driverId: id }),
    )
  }

  async function commitRoundTime(
    item: ItemWithRounds,
    round: RoleRound,
    field: 'centralAt' | 'destinationAt',
    raw: string,
  ): Promise<CommitResult> {
    const trimmed = raw.trim()
    if (trimmed === '') {
      if (field === 'centralAt') {
        if (round.central_at === null) return 'ok'
        return commitRowPatch(
          item,
          patchRound(item, round.id, { central_at: null }),
          () => updateItemRound(round.id, { centralAt: null }),
        )
      }
      if (round.destination_at === null) return 'ok'
      return commitRowPatch(
        item,
        patchRound(item, round.id, { destination_at: null }),
        () => updateItemRound(round.id, { destinationAt: null }),
      )
    }
    const time = parseCellTime(
      trimmed,
      previousTimeFor(item.rounds, round.round_index, field, item.departure_time),
    )
    if (time) {
      if (field === 'centralAt') {
        if (time === round.central_at) return 'ok'
        return commitRowPatch(
          item,
          patchRound(item, round.id, { central_at: time }),
          () => updateItemRound(round.id, { centralAt: time }),
        )
      }
      if (time === round.destination_at) return 'ok'
      return commitRowPatch(
        item,
        patchRound(item, round.id, { destination_at: time }),
        () => updateItemRound(round.id, { destinationAt: time }),
      )
    }
    // Si lo escrito es un estado de la hoja, la vuelta queda marcada con
    // ese estado (las horas se conservan y reaparecen al quitarlo).
    const status = detectStatusWord(trimmed)
    if (status) {
      if (round.status === status) return 'ok'
      return commitRowPatch(item, patchRound(item, round.id, { status }), () =>
        updateItemRound(round.id, { status }),
      )
    }
    setGridError(
      `"${trimmed}" no es una hora ni un estado. Escribe una hora como 6:02 o un estado como TALACHA.`,
    )
    return 'invalid'
  }

  async function commitRoundNote(
    item: ItemWithRounds,
    round: RoleRound,
    raw: string,
  ): Promise<CommitResult> {
    const note = raw.trim()
    if (note === round.note) return 'ok'
    return commitRowPatch(item, patchRound(item, round.id, { note }), () =>
      updateItemRound(round.id, { note }),
    )
  }

  async function commitRoundStatus(
    item: ItemWithRounds,
    round: RoleRound,
    value: string,
  ): Promise<void> {
    const status = (value || null) as CheckinStatus | null
    if (status === round.status) return
    await commitRowPatch(item, patchRound(item, round.id, { status }), () =>
      updateItemRound(round.id, { status }),
    )
  }

  /** Celda vacía de una vuelta que el renglón aún no tiene: escribir una
   *  hora (o un estado) crea la vuelta con esa hora. La hora usa la regla
   *  de secuencia con la última hora que trae el renglón. */
  async function commitMissingRoundTime(
    item: ItemWithRounds,
    roundIndex: number,
    field: 'centralAt' | 'destinationAt',
    raw: string,
  ): Promise<CommitResult> {
    const trimmed = raw.trim()
    if (!trimmed) return 'ok'
    const time = parseCellTime(
      trimmed,
      previousTimeFor(item.rounds, roundIndex, field, item.departure_time),
    )
    const status = time ? null : detectStatusWord(trimmed)
    if (!time && !status) {
      setGridError(
        `"${trimmed}" no es una hora ni un estado. Escribe una hora como 6:02 o un estado como TALACHA.`,
      )
      return 'invalid'
    }
    try {
      const created = await addItemRound({
        itemId: item.id,
        roundIndex,
        centralAt: field === 'centralAt' ? time : null,
        destinationAt: field === 'destinationAt' ? time : null,
        status,
      })
      setRows((prev) =>
        prev.map((r) =>
          r.id === item.id
            ? {
                ...r,
                rounds: [...r.rounds, created].sort((a, b) => a.round_index - b.round_index),
              }
            : r,
        ),
      )
      return 'ok'
    } catch (e) {
      return fail(e)
    }
  }

  async function commitSd(item: ItemWithRounds, checked: boolean): Promise<void> {
    const mark = checked ? 'SD' : ''
    if (mark === item.mark) return
    await commitRowPatch(item, { ...item, mark }, () =>
      updateRoleItem(item.id, { mark }),
    )
  }

  /** Agrega un renglón. Con unidad, las vueltas se generan desde el
   *  TURNO (8 si el rol está vacío, como la hoja). Sin unidad — como en
   *  la hoja, donde los turnos se prellenan y la unidad se asigna
   *  después — el renglón se crea sin vueltas: las celdas quedan vacías
   *  y escribir una hora crea la vuelta. En Jaltepec la unidad también
   *  es opcional: hay salidas sin unidad (vacías en la hoja). */
  async function handleAddItem() {
    if (!newShift) return
    const time = parseCellTime(newShift)
    if (!time) {
      setGridError(
        `"${newShift}" no es una hora válida para el TURNO. Escribe la hora como 5:10 o 5:10 pm.`,
      )
      return
    }
    setBusy(true)
    setGridError(null)
    setGridNotice(null)
    try {
      const unit = newUnitId ? unitById.get(newUnitId) : undefined
      if (isSalidas || !newUnitId) {
        const created = await addRoleItem({
          roleId: role.id,
          unitId: newUnitId || null,
          orderIndex: rows.length,
          departureTime: time,
          driverId: unit?.driver_id ?? null,
        })
        const createdRow = { ...created, rounds: [] }
        setRows((prev) =>
          isSalidas ? sortSalidas([...prev, createdRow]) : [...prev, createdRow],
        )
      } else {
        const created = await addItemWithDerivedRounds({
          roleId: role.id,
          unitId: newUnitId,
          orderIndex: rows.length,
          departureTime: time,
          driverId: unit?.driver_id ?? null,
          roundCount: rows.length > 0 ? rows[0].rounds.length : DEFAULT_ROUND_COUNT,
          lastCentralOnly: shape.lastCentralOnly,
          singleTimeAfterFirst: shape.singleTimeAfterFirst,
        })
        const rounds = await fetchItemRounds(created.id)
        setRows((prev) => [...prev, { ...created, rounds }])
      }
      setNewUnitId('')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Agrega varios turnos a la vez, separados por coma ("5:00, 5:10,
   *  5:20…"), cada uno como renglón sin unidad ni vueltas, en orden —
   *  como en la hoja, donde los turnos se prellenan primero. Las horas
   *  se interpretan en secuencia dentro de la lista ("11:30, 12:00,
   *  1:00" → 11:30, 12:00, 13:00). Si alguna no es válida, no se crea
   *  ningún renglón. */
  async function handleAddManyTurnos() {
    const parts = newManyShifts
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length === 0) return
    const times: string[] = []
    let prev: string | null = null
    for (const p of parts) {
      const t = parseCellTime(p, prev)
      if (!t) {
        setGridError(
          `"${p}" no es una hora válida. Escribe los turnos como 5:00, 5:10, 5:20… (sin AM/PM, en secuencia).`,
        )
        return
      }
      times.push(t)
      prev = t
    }
    setBusy(true)
    setGridError(null)
    setGridNotice(null)
    try {
      const created: ItemWithRounds[] = []
      for (const [k, time] of times.entries()) {
        const item = await addRoleItem({
          roleId: role.id,
          unitId: null,
          orderIndex: rows.length + k,
          departureTime: time,
          driverId: null,
        })
        created.push({ ...item, rounds: [] })
      }
      setRows((prevRows) => [...prevRows, ...created])
      setNewManyShifts('')
      setGridNotice(
        `${times.length} ${times.length === 1 ? 'turno agregado' : 'turnos agregados'} sin unidad. Asigna la unidad en la columna UNIDAD cuando se sepa.`,
      )
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteItem(item: ItemWithRounds) {
    const unitNumber = unitById.get(item.unit_id ?? '')?.unit_number
    const label = unitNumber
      ? `de la unidad ${unitNumber}`
      : `del turno ${to12hDisplay(item.departure_time)}`
    if (!window.confirm(`¿Quitar el renglón ${label}?`)) return
    setBusy(true)
    try {
      await deleteRoleItem(item.id)
      setRows((prev) => prev.filter((r) => r.id !== item.id))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Agrega una vuelta al renglón, con sus horas derivadas de la última
   *  que trae (patrón 70 min) o del TURNO si no trae ninguna (primera
   *  Central a los 65 min); respeta la forma de la ruta: en Rincones
   *  la vuelta nueva trae una sola hora, y la última de Cuautepec /
   *  Pedregal solo trae Central. */
  async function handleAddRound(item: ItemWithRounds) {
    const itemShape = roundShapeOf(item.rounds)
    const { centralAt, destinationAt } = nextRoundTimes(
      item.rounds,
      item.departure_time,
      itemShape,
    )
    setBusy(true)
    try {
      const created = await addItemRound({
        itemId: item.id,
        // Máximo + 1, no cantidad + 1: el renglón puede traer huecos
        // (ej. vueltas 1, 2, 3 y 5, sin la 4).
        roundIndex:
          item.rounds.reduce((m, r) => Math.max(m, r.round_index), 0) + 1,
        centralAt,
        destinationAt,
      })
      setRows((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, rounds: [...r.rounds, created] } : r)),
      )
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Agrega UNA vuelta a TODOS los renglones a la vez (la siguiente de
   *  cada uno: derivada de su última vuelta, o del TURNO si no trae
   *  ninguna). Es el "más columnas" de la hoja: la tabla crece una
   *  vuelta para todos. */
  async function handleAddRoundAll() {
    const snapshot = rows
    setBusy(true)
    setGridError(null)
    setGridNotice(null)
    try {
      const createdByItem = new Map<string, RoleRound>()
      for (const item of rows) {
        const itemShape =
          item.rounds.length > 0 ? roundShapeOf(item.rounds) : shape
        const { centralAt, destinationAt } = nextRoundTimes(
          item.rounds,
          item.departure_time,
          itemShape,
        )
        const created = await addItemRound({
          itemId: item.id,
          // Máximo + 1, no cantidad + 1: el renglón puede traer huecos.
          roundIndex:
            item.rounds.reduce((m, r) => Math.max(m, r.round_index), 0) + 1,
          centralAt,
          destinationAt,
        })
        createdByItem.set(item.id, created)
      }
      setRows((prev) =>
        prev.map((r) => {
          const created = createdByItem.get(r.id)
          return created ? { ...r, rounds: [...r.rounds, created] } : r
        }),
      )
      setGridNotice('Vuelta agregada a todos los renglones.')
    } catch (e) {
      setRows(snapshot)
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Quita la ÚLTIMA vuelta de todos los renglones que la tengan. Es el
   *  "menos columnas" de la hoja. Con confirmación, porque borra horas. */
  async function handleDeleteLastRoundAll() {
    const lastByItem = rows
      .map((item) => ({
        item,
        last: item.rounds.reduce<RoleRound | undefined>(
          (a, b) => (a === undefined || b.round_index > a.round_index ? b : a),
          undefined,
        ),
      }))
      .filter(
        (x): x is { item: ItemWithRounds; last: RoleRound } =>
          x.last !== undefined,
      )
    if (lastByItem.length === 0) return
    if (
      !window.confirm(
        '¿Quitar la última vuelta de todos los renglones? Se borran sus horas.',
      )
    )
      return
    const snapshot = rows
    const lastIds = new Set(lastByItem.map((x) => x.last.id))
    setBusy(true)
    try {
      for (const { last } of lastByItem) {
        await deleteItemRound(last.id)
      }
      setRows((prev) =>
        prev.map((r) => ({
          ...r,
          rounds: r.rounds.filter((x) => !lastIds.has(x.id)),
        })),
      )
      setGridNotice('Última vuelta quitada de todos los renglones.')
    } catch (e) {
      setRows(snapshot)
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Estado común de todas las vueltas de un renglón, o null si no
   *  tienen estado o lo tienen distinto (renglón mezclado). */
  function rowCommonStatus(item: ItemWithRounds): CheckinStatus | null {
    if (item.rounds.length === 0) return null
    const first = item.rounds[0].status
    return item.rounds.every((r) => r.status === first) ? first : null
  }

  /** Marca TODO el renglón con un estado (todas sus vueltas) o lo quita
   *  con "Hora normal" (las horas se conservan). Es como la hoja, donde
   *  un renglón entero dice TALLER o SIN CHOFER. */
  async function handleRowStatus(item: ItemWithRounds, value: string) {
    const status = (value || null) as CheckinStatus | null
    const current = rowCommonStatus(item)
    if (status === current) return
    const snapshot = item
    const next: ItemWithRounds = {
      ...item,
      rounds: item.rounds.map((r) => ({ ...r, status })),
    }
    setRows((prev) => prev.map((r) => (r.id === item.id ? next : r)))
    setBusy(true)
    try {
      for (const r of item.rounds) {
        await updateItemRound(r.id, { status })
      }
    } catch (e) {
      setRows((prev) => prev.map((r) => (r.id === item.id ? snapshot : r)))
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Solo se puede quitar la última vuelta del renglón (quitar una del
   *  medio descuadraría la numeración). */
  async function handleDeleteRound(item: ItemWithRounds, round: RoleRound) {
    const unitNumber = unitById.get(item.unit_id ?? '')?.unit_number
    const label = unitNumber
      ? `la unidad ${unitNumber}`
      : `el turno ${to12hDisplay(item.departure_time)}`
    if (!window.confirm(`¿Quitar la ${round.round_index}ª vuelta de ${label}?`))
      return
    setBusy(true)
    try {
      await deleteItemRound(round.id)
      setRows((prev) =>
        prev.map((r) =>
          r.id === item.id
            ? { ...r, rounds: r.rounds.filter((x) => x.id !== round.id) }
            : r,
        ),
      )
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecalc(item: ItemWithRounds) {
    const itemShape = roundShapeOf(item.rounds)
    const derived = deriveRounds(item.departure_time, item.rounds.length, itemShape)
    const snapshot = item
    const next: ItemWithRounds = {
      ...item,
      rounds: item.rounds.map((r, i) => ({
        ...r,
        central_at: derived[i].centralAt,
        destination_at: derived[i].destinationAt,
      })),
    }
    setRows((prev) => prev.map((r) => (r.id === item.id ? next : r)))
    setBusy(true)
    try {
      for (const [i, r] of item.rounds.entries()) {
        await updateItemRound(r.id, {
          centralAt: derived[i].centralAt,
          destinationAt: derived[i].destinationAt,
        })
      }
      setGridNotice(
        'Horas recalculadas desde el TURNO (patrón 65/70 min). Revísalas y ajústalas.',
      )
    } catch (e) {
      setRows((prev) => prev.map((r) => (r.id === item.id ? snapshot : r)))
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  /** Celdas de las vueltas de un renglón (una por columna de la tabla).
   *  La vuelta con estado ocupa sus dos celdas con el chip; la nota va
   *  pequeña bajo la primera hora de la vuelta. */
  function roundCells(item: ItemWithRounds): ReactNode[] {
    const cells: ReactNode[] = []
    const lastIndex =
      item.rounds.length > 0 ? Math.max(...item.rounds.map((r) => r.round_index)) : 0
    for (let i = 1; i <= maxRounds; i++) {
      const round = item.rounds.find((r) => r.round_index === i)
      const isLast = round !== undefined && round.round_index === lastIndex
      const single = shape.singleTimeAfterFirst && i > 1
      const lastOnly = shape.lastCentralOnly && i === maxRounds
      const removeLast =
        isLast && canEdit ? (
          <button
            type="button"
            className="rg-x"
            title="Quitar esta vuelta"
            disabled={busy}
            onClick={() => void handleDeleteRound(item, round as RoleRound)}
          >
            ×
          </button>
        ) : null
      if (!round) {
        // Vuelta que este renglón aún no tiene: celdas vacías; escribir
        // una hora la crea.
        if (single) {
          cells.push(
            <td key={`r${i}`} className="rg-cell">
              <CellText
                value=""
                label={`Vuelta ${i}`}
                inputMode="numeric"
                disabled={!canEdit}
                onCommit={(v) => commitMissingRoundTime(item, i, 'centralAt', v)}
              />
            </td>,
          )
        } else if (lastOnly) {
          cells.push(
            <td key={`r${i}c`} className="rg-cell">
              <CellText
                value=""
                label={`Vuelta ${i} Central`}
                inputMode="numeric"
                disabled={!canEdit}
                onCommit={(v) => commitMissingRoundTime(item, i, 'centralAt', v)}
              />
            </td>,
          )
        } else {
          cells.push(
            <td key={`r${i}c`} className="rg-cell">
              <CellText
                value=""
                label={`Vuelta ${i} Central`}
                inputMode="numeric"
                disabled={!canEdit}
                onCommit={(v) => commitMissingRoundTime(item, i, 'centralAt', v)}
              />
            </td>,
            <td key={`r${i}d`} className="rg-cell">
              <CellText
                value=""
                label={`Vuelta ${i} Destino`}
                inputMode="numeric"
                disabled={!canEdit}
                onCommit={(v) => commitMissingRoundTime(item, i, 'destinationAt', v)}
              />
            </td>,
          )
        }
        continue
      }
      if (round.status) {
        const span = single || lastOnly ? 1 : 2
        cells.push(
          <td key={`r${i}`} colSpan={span} className="rg-cell rg-status-cell">
            <span className={`chip chip-status st-${statusTone(round.status)}`}>{specialLabel(round.status)}</span>
            {canEdit && (
              <select
                value={round.status}
                aria-label={`Estado de la vuelta ${i}`}
                onChange={(e) => void commitRoundStatus(item, round, e.target.value)}
              >
                <option value="">Hora normal</option>
                {SPECIAL_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
            <CellText
              value={round.note}
              label={`Nota de la vuelta ${i}`}
              placeholder="＋ nota"
              className="rg-note-input"
              disabled={!canEdit}
              onCommit={(v) => commitRoundNote(item, round, v)}
            />
            {removeLast}
          </td>,
        )
        continue
      }
      if (single) {
        cells.push(
          <td key={`r${i}`} className="rg-cell">
            <div className="rg-cell-main">
              <CellText
                value={round.central_at ? to12hDisplay(round.central_at) : ''}
                label={`Vuelta ${i}`}
                inputMode="numeric"
                disabled={!canEdit}
                onCommit={(v) => commitRoundTime(item, round, 'centralAt', v)}
              />
              {removeLast}
            </div>
            <CellText
              value={round.note}
              label={`Nota de la vuelta ${i}`}
              placeholder="＋ nota"
              className="rg-note-input"
              disabled={!canEdit}
              onCommit={(v) => commitRoundNote(item, round, v)}
            />
          </td>,
        )
        continue
      }
      // Última vuelta con solo Central (Cuautepec/Pedregal): una sola
      // celda, como el encabezado. Si la vuelta trajera destino, se
      // pintan las dos (y la forma del rol ya abre esa columna).
      if (lastOnly && round.destination_at === null) {
        cells.push(
          <td key={`r${i}c`} className="rg-cell">
            <div className="rg-cell-main">
              <CellText
                value={round.central_at ? to12hDisplay(round.central_at) : ''}
                label={`Vuelta ${i} Central`}
                inputMode="numeric"
                disabled={!canEdit}
                onCommit={(v) => commitRoundTime(item, round, 'centralAt', v)}
              />
              {removeLast}
            </div>
            <CellText
              value={round.note}
              label={`Nota de la vuelta ${i}`}
              placeholder="＋ nota"
              className="rg-note-input"
              disabled={!canEdit}
              onCommit={(v) => commitRoundNote(item, round, v)}
            />
          </td>,
        )
        continue
      }
      cells.push(
        <td key={`r${i}c`} className="rg-cell">
          <div className="rg-cell-main">
            <CellText
              value={round.central_at ? to12hDisplay(round.central_at) : ''}
              label={`Vuelta ${i} Central`}
              inputMode="numeric"
              disabled={!canEdit}
              onCommit={(v) => commitRoundTime(item, round, 'centralAt', v)}
            />
            {removeLast}
          </div>
          <CellText
            value={round.note}
            label={`Nota de la vuelta ${i}`}
            placeholder="＋ nota"
            className="rg-note-input"
            disabled={!canEdit}
            onCommit={(v) => commitRoundNote(item, round, v)}
          />
        </td>,
        <td key={`r${i}d`} className="rg-cell">
          <CellText
            value={round.destination_at ? to12hDisplay(round.destination_at) : ''}
            label={`Vuelta ${i} Destino`}
            inputMode="numeric"
            disabled={!canEdit}
            onCommit={(v) => commitRoundTime(item, round, 'destinationAt', v)}
          />
        </td>,
      )
    }
    return cells
  }

  const unitSelect = (item: ItemWithRounds) => (
    <select
      value={item.unit_id ?? ''}
      disabled={!canEdit}
      aria-label="Unidad"
      onChange={(e) => void commitUnit(item, e.target.value)}
    >
      <option value="">Elige…</option>
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.unit_number}
        </option>
      ))}
    </select>
  )

  return (
    <div className="card">
      <h2 className="section-title">
        {isSalidas ? 'Salidas de Jaltepec' : 'Rol del día — tabla editable'}
      </h2>
      <p className="muted">
        {isSalidas
          ? 'Lista de salidas HORARIO/UNIDAD (sin turnos ni vueltas). Marca «SD» cuando la hora la lleva.'
          : 'Como la hoja: toca una celda y escribe la hora. Se guarda sola al salir de la celda.'}
      </p>
      {gridError && <p className="bad">{gridError}</p>}
      {gridNotice && <p className="good">{gridNotice}</p>}
      {canEdit && !isSalidas && rows.length > 0 && (
        <div className="row" style={{ marginBottom: '0.6rem' }}>
          <Button variant="ghost" onClick={() => void handleAddRoundAll()} busy={busy}>
            ＋ Vuelta a todos
          </Button>
          <Button
            variant="ghost"
            onClick={() => void handleDeleteLastRoundAll()}
            busy={busy}
            disabled={maxRounds === 0}
          >
            − Vuelta a todos
          </Button>
          <span className="muted">
            Agrega o quita una columna de vuelta para toda la hoja.
          </span>
        </div>
      )}
      <div className="role-grid-wrap">
        <table className="role-grid">
          <thead>
            {isSalidas ? (
              <tr>
                {columns.map((c, idx) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={
                      idx === 0 ? 'rg-sticky' : idx === 1 ? 'rg-sticky2' : undefined
                    }
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            ) : (
              <>
                <tr>
                  <th scope="col" rowSpan={2} className="rg-sticky">
                    #
                  </th>
                  <th scope="col" rowSpan={2} className="rg-sticky2">
                    UNIDAD
                  </th>
                  <th scope="col" rowSpan={2} className="rg-sticky3">
                    TURNO
                  </th>
                  <th scope="col" rowSpan={2}>
                    CHOFER
                  </th>
                  {groups.map((g) => (
                    <th
                      key={g.label}
                      scope="col"
                      colSpan={g.span > 1 ? g.span : undefined}
                      rowSpan={g.sub ? undefined : 2}
                      className="rg-group"
                    >
                      {g.label}
                    </th>
                  ))}
                  <th scope="col" rowSpan={2}>
                    NOTA
                  </th>
                  <th scope="col" rowSpan={2} aria-label="Acciones" />
                </tr>
                <tr>
                  {groups.flatMap((g) =>
                    (g.sub ?? []).map((s) => (
                      <th key={`${g.label}-${s}`} scope="col" className="rg-sub">
                        {s}
                      </th>
                    )),
                  )}
                </tr>
              </>
            )}
          </thead>
          <tbody>
            {displayRows.map((item, idx) =>
              isSalidas ? (
                <tr key={item.id}>
                  <td className="rg-order rg-sticky">{idx + 1}</td>
                  <td className="rg-turno rg-sticky2">
                    <CellText
                      value={to12hDisplay(item.departure_time)}
                      label="Hora de salida"
                      inputMode="numeric"
                      disabled={!canEdit}
                      onCommit={(v) =>
                        commitTurno(
                          item,
                          v,
                          idx > 0 ? displayRows[idx - 1].departure_time : null,
                        )
                      }
                    />
                  </td>
                  <td className="rg-unit">{unitSelect(item)}</td>
                  <td className="rg-sd">
                    <input
                      type="checkbox"
                      checked={item.mark === 'SD'}
                      disabled={!canEdit}
                      aria-label="SD"
                      onChange={(e) => void commitSd(item, e.target.checked)}
                    />
                  </td>
                  <td className="rg-note">
                    <CellText
                      value={item.note}
                      label="Nota"
                      placeholder="Nota"
                      className="rg-note-input"
                      disabled={!canEdit}
                      onCommit={(v) => commitRowNote(item, v)}
                    />
                  </td>
                  <td className="rg-actions">
                    {canEdit && (
                      <button
                        type="button"
                        className="rg-icon-btn danger"
                        title="Quitar salida"
                        disabled={busy}
                        onClick={() => void handleDeleteItem(item)}
                      >
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                <tr key={item.id}>
                  <td className="rg-order rg-sticky">{idx + 1}</td>
                  <td className="rg-unit rg-sticky2">{unitSelect(item)}</td>
                  <td className="rg-turno rg-sticky3">
                    <CellText
                      value={to12hDisplay(item.departure_time)}
                      label="TURNO"
                      inputMode="numeric"
                      disabled={!canEdit}
                      onCommit={(v) => commitTurno(item, v)}
                    />
                  </td>
                  <td className="rg-driver">
                    <select
                      value={item.driver_id ?? ''}
                      disabled={!canEdit}
                      aria-label="Chofer"
                      onChange={(e) => void commitDriver(item, e.target.value)}
                    >
                      <option value="">Sin chofer</option>
                      {activeDrivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  {roundCells(item)}
                  <td className="rg-note">
                    <CellText
                      value={item.note}
                      label="Nota del renglón"
                      placeholder="Nota"
                      className="rg-note-input"
                      disabled={!canEdit}
                      onCommit={(v) => commitRowNote(item, v)}
                    />
                  </td>
                  <td className="rg-actions">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          className="rg-icon-btn"
                          title="Agregar vuelta"
                          disabled={busy}
                          onClick={() => void handleAddRound(item)}
                        >
                          ＋
                        </button>
                        <button
                          type="button"
                          className="rg-icon-btn"
                          title="Recalcular horas desde el TURNO"
                          disabled={busy}
                          onClick={() => void handleRecalc(item)}
                        >
                          ↻
                        </button>
                        <button
                          type="button"
                          className="rg-icon-btn danger"
                          title="Quitar renglón"
                          disabled={busy}
                          onClick={() => void handleDeleteItem(item)}
                        >
                          ×
                        </button>
                        <select
                          className="rg-row-status"
                          value={rowCommonStatus(item) ?? ''}
                          disabled={busy || item.rounds.length === 0}
                          aria-label="Estado de todo el renglón"
                          title="Estado de todo el renglón: marca todas sus vueltas (o quítalo con Hora normal). El TURNO sigue mostrando su hora."
                          onChange={(e) => void handleRowStatus(item, e.target.value)}
                        >
                          <option value="">Hora normal</option>
                          {SPECIAL_STATUSES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
        {displayRows.length === 0 && <p className="muted">Sin renglones todavía.</p>}
      </div>
      {canEdit && (
        <>
          <div className="row" style={{ marginTop: '0.8rem' }}>
            <Field label="Unidad (opcional)">
              <select value={newUnitId} onChange={(e) => setNewUnitId(e.target.value)}>
                <option value="">Elige la unidad…</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unit_number}
                    {u.status !== 'activa' ? ` (${u.status})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={isSalidas ? 'Hora de salida' : 'TURNO'}>
              <input
                type="text"
                inputMode="numeric"
                value={newShift}
                onChange={(e) => setNewShift(e.target.value)}
                placeholder="5:10"
              />
            </Field>
            <Button
              onClick={() => void handleAddItem()}
              busy={busy}
              disabled={!newShift}
            >
              {isSalidas ? '＋ Agregar salida' : '＋ Agregar renglón'}
            </Button>
          </div>
          {!isSalidas && (
            <div className="row" style={{ marginTop: '0.6rem' }}>
              <Field label="Varios turnos (separados por coma)">
                <textarea
                  value={newManyShifts}
                  onChange={(e) => setNewManyShifts(e.target.value)}
                  rows={2}
                  placeholder="5:00, 5:10, 5:20, 5:30…"
                />
              </Field>
              <Button
                onClick={() => void handleAddManyTurnos()}
                busy={busy}
                disabled={!newManyShifts.trim()}
              >
                ＋ Agregar varios turnos
              </Button>
            </div>
          )}
        </>
      )}
      {!isSalidas && (
        <p className="muted">
          Como la hoja: primero se arman los turnos y la unidad se asigna después, en la
          columna UNIDAD. Con unidad, las vueltas se generan desde el TURNO (primera
          Central a los 65 min, luego cada tramo 70 min) y quedan editables; sin unidad,
          el renglón queda sin vueltas y se va llenando según la situación. Si la unidad
          no está en la lista, el dueño la registra en «Unidades y datos». Las horas se
          escriben como en la hoja, sin AM/PM: después de las 12:58, "2:00" es las 2 de
          la tarde. Tip: en una hora puedes escribir un estado de la hoja (TALACHA,
          TALLER, PERMISO, SIN CHOFER, NO TRABAJO…) y la vuelta queda marcada con ese
          estado; para volver a las horas, elige «Hora normal» en la vuelta. Arriba de la tabla, «＋ Vuelta a todos» agrega una columna de vuelta
          para toda la hoja y «− Vuelta a todos» quita la última; en cada renglón, el
          desplegable de abajo de los botones marca TODO el renglón con un estado (o lo
          quita con «Hora normal»).
        </p>
      )}
    </div>
  )
}
