import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  addCheckpointTime,
  deleteCheckpointTime,
  fetchAllCheckpointTimes,
  fetchBases,
  fetchCheckpoints,
  fetchRoutes,
  seedDefaultRoutes,
  updateCheckpointTime,
} from '../lib/data'
import type { Checkpoint, CheckpointDirection, CheckpointTime, Route, UserLevel } from '../lib/checador'

function tramoLabel(
  c: Checkpoint,
  centralName: string | undefined,
  destName: string | undefined,
): string {
  const origin = c.direction === 'salida' ? (centralName ?? 'CENTRAL') : (destName ?? 'destino')
  return `${origin} → ${c.name}`
}

export default function CheckpointTimesPage({ userId, level }: { userId: string; level: UserLevel }) {
  const isOwner = level === 'dueno'
  const [routes, setRoutes] = useState<Route[]>([])
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([])
  const [times, setTimes] = useState<CheckpointTime[]>([])
  const [centralName, setCentralName] = useState<string | undefined>(undefined)
  const [destName, setDestName] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [seeding, setSeeding] = useState(false)
  // Formulario de banda (uno por checada a la vez; editId null = nueva).
  const [bandCpId, setBandCpId] = useState<string | null>(null)
  const [bandStart, setBandStart] = useState('05:00')
  const [bandEnd, setBandEnd] = useState('08:00')
  const [bandMinutes, setBandMinutes] = useState('20')
  const [editId, setEditId] = useState<string | null>(null)

  async function loadRoutes(selectFirst = true) {
    const r = await fetchRoutes()
    setRoutes(r)
    if (selectFirst && r.length > 0 && !selectedRouteId) setSelectedRouteId(r[0].id)
    return r
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        await loadRoutes()
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  useEffect(() => {
    if (!selectedRouteId) {
      setCheckpoints([])
      setTimes([])
      return
    }
    let alive = true
    ;(async () => {
      try {
        const cps = await fetchCheckpoints(selectedRouteId)
        if (!alive) return
        setCheckpoints(cps)
        const t = await fetchAllCheckpointTimes(cps.map((c) => c.id))
        if (!alive) return
        setTimes(t)
        // Nombres de las bases para el rótulo ORIGEN → PUNTO.
        const bases = await fetchBases(selectedRouteId)
        if (!alive) return
        setCentralName(bases.find((b) => b.side === 'central')?.name)
        setDestName(bases.find((b) => b.side === 'destino')?.name)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [selectedRouteId])

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? null

  async function handleSeed() {
    setSeeding(true)
    setNotice(null)
    setError(null)
    try {
      await seedDefaultRoutes(userId)
      const r = await loadRoutes(false)
      setNotice(
        'Listo: quedaron las 4 rutas con sus 2 bases y los 4 tramos (CENTRAL → BRAVO, CENTRAL → CHURUBUSCO, CUAUTEPEC → PARAÍSO, PEDREGAL → PARAÍSO). Ahora captura los minutos por banda horaria en cada tramo.',
      )
      if (r.length > 0 && !selectedRouteId) setSelectedRouteId(r[0].id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setSeeding(false)
    }
  }

  async function reloadTimes() {
    if (!selectedRouteId) return
    const cps = await fetchCheckpoints(selectedRouteId)
    setCheckpoints(cps)
    setTimes(await fetchAllCheckpointTimes(cps.map((c) => c.id)))
  }

  function startBandForm(cpId: string, t?: CheckpointTime) {
    setBandCpId(cpId)
    setEditId(t?.id ?? null)
    setBandStart(t?.band_start ?? '05:00')
    setBandEnd(t?.band_end ?? '08:00')
    setBandMinutes(t ? String(t.expected_minutes) : '20')
  }

  async function handleSaveBand() {
    if (!bandCpId) return
    const minutes = Number(bandMinutes)
    if (!bandStart || !bandEnd || bandEnd <= bandStart || Number.isNaN(minutes) || minutes < 0) {
      setError('Revisa la banda: la hora de fin debe ser mayor que la de inicio y los minutos un número mayor o igual a 0.')
      return
    }
    try {
      if (editId) {
        await updateCheckpointTime(editId, { bandStart, bandEnd, expectedMinutes: minutes })
      } else {
        await addCheckpointTime({ checkpointId: bandCpId, bandStart, bandEnd, expectedMinutes: minutes })
      }
      setBandCpId(null)
      setEditId(null)
      setError(null)
      await reloadTimes()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleDeleteBand(id: string) {
    if (!window.confirm('¿Borrar esta banda horaria?')) return
    try {
      await deleteCheckpointTime(id)
      await reloadTimes()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  if (loading) {
    return (
      <div className="page">
        <p className="muted">Cargando…</p>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Tiempos de checada</h1>
        <p className="muted">
          Aquí se capturan y editan los minutos esperados de cada tramo por horario. Esos tiempos
          no están en la hoja: son los que tú conoces por experiencia, y varían con el tráfico
          según la hora del día.
        </p>
      </div>
      {error && <p className="bad">{error}</p>}
      {notice && <p className="good">{notice}</p>}

      <div className="card">
        <h2 className="section-title">Los 4 tramos de Cesar</h2>
        <p className="muted">
          CENTRAL → BRAVO · CENTRAL → CHURUBUSCO · CUAUTEPEC → PARAÍSO · PEDREGAL → PARAÍSO. Si
          aún no están cargados, el botón crea las 4 rutas con sus 2 bases (CENTRAL + destino) y
          los 4 tramos. Se puede pulsar varias veces: lo que ya existe no se duplica. Si un
          tramo quedó en la ruta que no es (BRAVO y CHURUBUSCO son salidas de Central), se corrige
          en «Rutas y checadas» borrándolo y agregándolo en la ruta que sea.
        </p>
        {isOwner ? (
          <Button onClick={handleSeed} busy={seeding}>
            Cargar las 4 rutas y los 4 tramos
          </Button>
        ) : (
          <p className="muted">Solo el dueño carga o edita tramos y tiempos.</p>
        )}
      </div>

      {routes.length > 0 && (
        <div className="card">
          <h2 className="section-title">Ruta</h2>
          <div className="row">
            {routes.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`chip ${r.id === selectedRouteId ? 'chip-ok' : 'chip-muted'}`}
                onClick={() => setSelectedRouteId(r.id)}
              >
                {r.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {selectedRoute && checkpoints.length === 0 && (
        <p className="muted">
          La ruta {selectedRoute.name} aún no tiene checadas. Agrégalas en «Rutas y checadas» o
          usa el botón de arriba.
        </p>
      )}

      {checkpoints.map((c) => {
        const bands = times
          .filter((t) => t.checkpoint_id === c.id)
          .sort((a, b) => a.band_start.localeCompare(b.band_start))
        const directionLabel: Record<CheckpointDirection, string> = {
          salida: 'Salida (desde Central)',
          retorno: 'Retorno (desde el destino)',
        }
        return (
          <div key={c.id} className="card">
            <div className="row-between">
              <h2 className="section-title">{tramoLabel(c, centralName, destName)}</h2>
              <span className="chip chip-muted">{directionLabel[c.direction]}</span>
            </div>
            {bands.length === 0 ? (
              <p className="muted">
                Sin tiempos capturados: sin banda horaria, las checadas de este tramo no pueden
                compararse contra un esperado.
              </p>
            ) : (
              <div className="list">
                {bands.map((t) => (
                  <div key={t.id} className="list-row">
                    <span>
                      <b>
                        {t.band_start} – {t.band_end}
                      </b>{' '}
                      → {t.expected_minutes} min
                    </span>
                    {isOwner && (
                      <span className="row">
                        <button type="button" className="link" onClick={() => startBandForm(c.id, t)}>
                          Editar
                        </button>
                        <button type="button" className="link bad" onClick={() => handleDeleteBand(t.id)}>
                          Borrar
                        </button>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {isOwner && bandCpId === c.id ? (
              <div className="row" style={{ marginTop: '0.6rem' }}>
                <Field label="Desde">
                  <input type="time" value={bandStart} onChange={(e) => setBandStart(e.target.value)} />
                </Field>
                <Field label="Hasta">
                  <input type="time" value={bandEnd} onChange={(e) => setBandEnd(e.target.value)} />
                </Field>
                <Field label="Minutos esperados">
                  <input
                    type="number"
                    min={0}
                    value={bandMinutes}
                    onChange={(e) => setBandMinutes(e.target.value)}
                    inputMode="numeric"
                  />
                </Field>
                <Button onClick={handleSaveBand}>{editId ? 'Guardar cambios' : 'Agregar banda'}</Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setBandCpId(null)
                    setEditId(null)
                  }}
                >
                  Cancelar
                </Button>
              </div>
            ) : isOwner ? (
              <div style={{ marginTop: '0.6rem' }}>
                <Button variant="ghost" onClick={() => startBandForm(c.id)}>
                  Agregar banda horaria
                </Button>
              </div>
            ) : null}
          </div>
        )
      })}

      {routes.length === 0 && (
        <p className="muted">
          No hay rutas todavía. Usa el botón de arriba para cargar las 4 rutas y los 4 tramos.
        </p>
      )}
    </div>
  )
}
