import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui/ui'
import {
  addPosition,
  autoCheckinFromPosition,
  fetchAllCheckpointTimes,
  fetchBases,
  fetchCheckpoints,
  fetchDeparturesByItems,
  fetchItemsWithRounds,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
} from '../lib/data'
import { timeLabel, todayLocal } from '../lib/checador'
import type {
  Checkin,
  Checkpoint,
  CheckpointTime,
  Role,
  RoleItem,
  RoleRound,
  RoundDeparture,
  Unit,
} from '../lib/checador'
import { toRoundDepartures } from '../lib/departures'

interface ItemOption {
  role: Role
  routeName: string
  item: RoleItem
  rounds: RoleRound[]
}

export default function DriverModePage({ userId }: { userId: string }) {
  const [units, setUnits] = useState<Unit[]>([])
  const [unitId, setUnitId] = useState('')
  const [options, setOptions] = useState<ItemOption[]>([])
  const [selectedKey, setSelectedKey] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [lastPos, setLastPos] = useState<{ lat: number; lng: number; at: Date } | null>(null)
  const [sent, setSent] = useState(0)
  const [lastAuto, setLastAuto] = useState<Checkin | null>(null)
  const watchId = useRef<number | null>(null)
  // Posición anterior: el cruce es el segmento entre la posición
  // anterior y la actual (no un punto aislado).
  const prevPosRef = useRef<{ lat: number; lng: number; at: Date } | null>(null)
  const dataRef = useRef({
    rounds: [] as RoleRound[],
    checkpoints: [] as Checkpoint[],
    times: [] as CheckpointTime[],
    // Salidas reales de este renglón: con ellas la hora esperada se
    // cuenta desde la salida real (como en el Tablero).
    departures: new Map<number, RoundDeparture>(),
  })
  const selectedRef = useRef<ItemOption | null>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const u = await fetchUnits()
        if (!alive) return
        setUnits(u)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [userId])

  useEffect(() => {
    if (!unitId) {
      setOptions([])
      setSelectedKey('')
      return
    }
    let alive = true
    ;(async () => {
      try {
        const [roles, routes] = await Promise.all([fetchRolesByDate(todayLocal()), fetchRoutes()])
        if (!alive) return
        const routeName = new Map(routes.map((r) => [r.id, r.name]))
        const found: ItemOption[] = []
        for (const role of roles) {
          const items = await fetchItemsWithRounds(role.id)
          for (const it of items) {
            if (it.unit_id === unitId) {
              found.push({ role, routeName: routeName.get(role.route_id) ?? '', item: it, rounds: it.rounds })
            }
          }
        }
        if (!alive) return
        setOptions(found)
        if (found.length === 1) setSelectedKey(`${found[0].role.id}:${found[0].item.id}`)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [unitId])

  const selected = options.find((o) => `${o.role.id}:${o.item.id}` === selectedKey) ?? null

  // El callback del watchPosition es un cierre sobre el momento en que se
  // creó; el ref siempre apunta al rol elegido actual.
  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  useEffect(() => {
    if (!selected) {
      dataRef.current = { rounds: [], checkpoints: [], times: [], departures: new Map() }
      return
    }
    let alive = true
    ;(async () => {
      try {
        const [cps, bases, deps] = await Promise.all([
          fetchCheckpoints(selected.role.route_id),
          fetchBases(selected.role.route_id),
          fetchDeparturesByItems([selected.item.id]),
        ])
        if (!alive) return
        const ts = await fetchAllCheckpointTimes(cps.map((c) => c.id))
        if (!alive) return
        const basesById = new Map(bases.map((b) => [b.id, b]))
        dataRef.current = {
          rounds: selected.rounds,
          checkpoints: cps,
          times: ts,
          departures: toRoundDepartures(deps, basesById),
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [selected])

  // Al salir de la pantalla, se detiene el envío.
  useEffect(
    () => () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
    },
    [],
  )

  async function handlePosition(pos: GeolocationPosition) {
    const sel = selectedRef.current
    if (!sel) return
    const now = new Date(pos.timestamp)
    const lat = pos.coords.latitude
    const lng = pos.coords.longitude
    try {
      await addPosition({ unitId, roleId: sel.role.id, lat, lng, recordedAt: now })
      const prevPos = prevPosRef.current
      prevPosRef.current = { lat, lng, at: now }
      setLastPos({ lat, lng, at: now })
      setSent((n) => n + 1)
      const { rounds, checkpoints: cps, times: ts, departures } = dataRef.current
      const auto = await autoCheckinFromPosition({
        role: sel.role,
        item: sel.item,
        rounds,
        checkpoints: cps,
        times: ts,
        prev: prevPos,
        lat,
        lng,
        now,
        departures,
      })
      if (auto) {
        const cp = cps.find((c) => c.id === auto.checkpoint_id)
        setLastAuto(auto)
        setNotice(
          `Checada registrada en automático: ${cp?.name ?? 'checada'} ${auto.round_index}ª vuelta, ${auto.actual_at ? timeLabel(auto.actual_at) : ''}.`,
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  function handleStart() {
    setError(null)
    setNotice(null)
    if (!unitId || !selected) {
      setError('Elige primero tu unidad y tu rol de hoy.')
      return
    }
    if (!('geolocation' in navigator)) {
      setError('Este teléfono o navegador no tiene GPS disponible.')
      return
    }
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => void handlePosition(pos),
      (err) => setError(`No se pudo leer el GPS: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
    setRunning(true)
  }

  function handleStop() {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current)
      watchId.current = null
    }
    setRunning(false)
  }

  const selectedUnit = units.find((u) => u.id === unitId)

  return (
    <div className="page">
      <div className="page-head">
        <h1>Modo chofer</h1>
        <p className="muted">
          Con la app abierta, el teléfono reporta tu posición y cuando pasas por una checada se
          registra sola. Si cierras la app, se detiene: el envío en segundo plano necesita una app
          nativa y es una fase posterior.
        </p>
      </div>
      {error && <p className="bad">{error}</p>}
      {notice && <p className="good">{notice}</p>}

      <div className="card">
        <div className="row">
          <label className="field">
            <span className="field-label">Tu unidad</span>
            <select value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={running}>
              <option value="">Elige tu unidad…</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.unit_number}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Tu rol de hoy</span>
            <select
              value={selectedKey}
              onChange={(e) => setSelectedKey(e.target.value)}
              disabled={running || options.length === 0}
            >
              <option value="">
                {options.length === 0 ? 'Sin rol hoy para esta unidad' : 'Elige tu rol…'}
              </option>
              {options.map((o) => (
                <option key={`${o.role.id}:${o.item.id}`} value={`${o.role.id}:${o.item.id}`}>
                  {o.routeName} · TURNO {o.item.departure_time}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row" style={{ marginTop: '0.6rem' }}>
          {!running ? (
            <Button onClick={handleStart} disabled={!unitId || !selected}>
              Iniciar envío de posición
            </Button>
          ) : (
            <Button variant="danger" onClick={handleStop}>
              Detener envío
            </Button>
          )}
        </div>
      </div>

      <div className="card">
        <h2 className="section-title">Estado</h2>
        <p>
          {running ? (
            <span className="good">● Enviando posición…</span>
          ) : (
            <span className="muted">○ Detenido</span>
          )}
        </p>
        <p className="muted">
          Unidad: {selectedUnit?.unit_number ?? '—'} · Posiciones enviadas: {sent}
        </p>
        {lastPos && (
          <p>
            Última posición: {lastPos.lat.toFixed(5)}, {lastPos.lng.toFixed(5)} ·{' '}
            {timeLabel(lastPos.at.toISOString())}
          </p>
        )}
        {lastAuto && (
          <p className="good">
            Última checada automática: {lastAuto.round_index}ª vuelta ·{' '}
            {lastAuto.actual_at ? timeLabel(lastAuto.actual_at) : ''} ·{' '}
            {lastAuto.status === 'tarde'
              ? `tarde ${lastAuto.delta_minutes} min`
              : lastAuto.status === 'temprano'
                ? `temprano ${Math.abs(lastAuto.delta_minutes ?? 0)} min`
                : 'a tiempo'}
          </p>
        )}
        <p className="muted">
          Solo se registra la checada cuando entras al radio del punto (100 m por defecto) y esa
          checada tiene su tiempo por banda horaria configurado. Si el checador ya la registró a
          mano, no se duplica.
        </p>
      </div>
    </div>
  )
}
