import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  addBase,
  addCheckpoint,
  addRoute,
  deleteCheckpoint,
  fetchBases,
  fetchCheckpoints,
  fetchRoutes,
} from '../lib/data'
import type { Base, BaseSide, Checkpoint, CheckpointDirection, Route, UserLevel } from '../lib/checador'

export default function RoutesPage({ userId, level }: { userId: string; level: UserLevel }) {
  const isOwner = level === 'dueno'
  const [routes, setRoutes] = useState<Route[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [bases, setBases] = useState<Base[]>([])
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [routeName, setRouteName] = useState('')
  const [routeDesc, setRouteDesc] = useState('')
  const [baseName, setBaseName] = useState('')
  const [baseSide, setBaseSide] = useState<BaseSide>('central')
  const [baseLat, setBaseLat] = useState('')
  const [baseLng, setBaseLng] = useState('')
  const [cpName, setCpName] = useState('')
  const [cpDirection, setCpDirection] = useState<CheckpointDirection>('salida')
  const [cpLat, setCpLat] = useState('')
  const [cpLng, setCpLng] = useState('')
  const [cpRadius, setCpRadius] = useState('100')

  async function loadRoutes() {
    try {
      const r = await fetchRoutes()
      setRoutes(r)
      if (r.length > 0 && !selectedId) setSelectedId(r[0].id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      await loadRoutes()
      if (alive) setLoading(false)
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  useEffect(() => {
    if (!selectedId) {
      setBases([])
      setCheckpoints([])
      return
    }
    let alive = true
    ;(async () => {
      try {
        const [b, c] = await Promise.all([fetchBases(selectedId), fetchCheckpoints(selectedId)])
        if (!alive) return
        setBases(b)
        setCheckpoints(c)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [selectedId])

  const selected = routes.find((r) => r.id === selectedId) ?? null
  const centralBase = bases.find((b) => b.side === 'central')
  const destBase = bases.find((b) => b.side === 'destino')
  const originFor = (direction: CheckpointDirection) =>
    direction === 'salida' ? (centralBase?.name ?? 'CENTRAL') : (destBase?.name ?? 'destino')

  async function handleAddRoute() {
    if (!routeName.trim()) return
    try {
      await addRoute(userId, routeName, routeDesc)
      setRouteName('')
      setRouteDesc('')
      await loadRoutes()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleAddBase() {
    if (!selectedId || !baseName.trim()) return
    try {
      await addBase(selectedId, baseName, baseSide, baseLat, baseLng)
      setBaseName('')
      setBaseLat('')
      setBaseLng('')
      setBases(await fetchBases(selectedId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleAddCheckpoint() {
    if (!selectedId || !cpName.trim()) return
    try {
      await addCheckpoint({
        routeId: selectedId,
        name: cpName,
        orderIndex: checkpoints.length,
        direction: cpDirection,
        lat: cpLat,
        lng: cpLng,
        radiusM: Number(cpRadius) || 100,
      })
      setCpName('')
      setCpLat('')
      setCpLng('')
      setCheckpoints(await fetchCheckpoints(selectedId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleDeleteCheckpoint(id: string, name: string) {
    if (!selectedId) return
    if (!window.confirm(`¿Quitar la checada ${name}? Sus tiempos por horario también se borran.`)) return
    try {
      await deleteCheckpoint(id)
      setCheckpoints(await fetchCheckpoints(selectedId))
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
        <h1>Rutas y checadas</h1>
        <p className="muted">
          Cada ruta tiene 2 bases (CENTRAL + destino) y sus checadas: puntos intermedios por
          sentido. Los tiempos esperados de cada checada se capturan en «Tiempos de checada».
        </p>
      </div>
      {error && <p className="bad">{error}</p>}

      <div className="card">
        <h2 className="section-title">Rutas</h2>
        <div className="list">
          {routes.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`list-row ${r.id === selectedId ? 'list-row-on' : ''}`}
              onClick={() => setSelectedId(r.id)}
            >
              <b>{r.name}</b>
              {r.description ? <span className="muted">{r.description}</span> : null}
            </button>
          ))}
          {routes.length === 0 && (
            <p className="muted">
              Aún no hay rutas. Cárgalas con el botón «Cargar las 4 rutas y los 4 tramos» en
              «Tiempos de checada», o agrega una aquí.
            </p>
          )}
        </div>
        <div className="row" style={{ marginTop: '0.6rem' }}>
          {isOwner ? (
            <>
              <Field label="Nombre de la ruta">
                <input value={routeName} onChange={(e) => setRouteName(e.target.value)} placeholder="CUAUTEPEC" />
              </Field>
              <Field label="Descripción (opcional)">
                <input value={routeDesc} onChange={(e) => setRouteDesc(e.target.value)} placeholder="" />
              </Field>
              <Button onClick={handleAddRoute} disabled={!routeName.trim()}>
                Agregar ruta
              </Button>
            </>
          ) : (
            <p className="muted">Solo el dueño crea rutas.</p>
          )}
        </div>
      </div>

      {selected && (
        <>
          <div className="card">
            <h2 className="section-title">Bases de {selected.name}</h2>
            <div className="list">
              {bases.map((b) => (
                <div key={b.id} className="list-row">
                  <b>{b.name}</b>
                  <span className="chip chip-muted">{b.side === 'central' ? 'Central' : 'Destino'}</span>
                  {b.lat !== null && b.lng !== null && (
                    <span className="muted">
                      {b.lat}, {b.lng}
                    </span>
                  )}
                </div>
              ))}
              {bases.length === 0 && <p className="muted">Sin bases todavía.</p>}
            </div>
            <div className="row" style={{ marginTop: '0.6rem' }}>
              {isOwner ? (
                <>
                  <Field label="Nombre de la base">
                <input value={baseName} onChange={(e) => setBaseName(e.target.value)} placeholder="CENTRAL" />
              </Field>
              <Field label="Extremo">
                <div className="row">
                  <button
                    type="button"
                    className={`chip ${baseSide === 'central' ? 'chip-ok' : 'chip-muted'}`}
                    onClick={() => setBaseSide('central')}
                  >
                    Central
                  </button>
                  <button
                    type="button"
                    className={`chip ${baseSide === 'destino' ? 'chip-ok' : 'chip-muted'}`}
                    onClick={() => setBaseSide('destino')}
                  >
                    Destino
                  </button>
                </div>
              </Field>
              <Field label="Latitud (opcional)">
                <input value={baseLat} onChange={(e) => setBaseLat(e.target.value)} inputMode="decimal" placeholder="20.0858" />
              </Field>
              <Field label="Longitud (opcional)">
                <input value={baseLng} onChange={(e) => setBaseLng(e.target.value)} inputMode="decimal" placeholder="-98.3594" />
              </Field>
              <Button onClick={handleAddBase} disabled={!baseName.trim()}>
                Agregar base
              </Button>
                </>
              ) : (
                <p className="muted">Solo el dueño agrega bases.</p>
              )}
            </div>
          </div>

          <div className="card">
            <h2 className="section-title">Checadas de {selected.name} (puntos intermedios)</h2>
            <p className="muted">
              Cada tramo es ORIGEN → PUNTO: en salida la unidad sale de Central; en retorno sale
              del destino. El tiempo esperado de cada una se captura por horario en «Tiempos de
              checada».
            </p>
            <div className="list">
              {checkpoints.map((c) => (
                <div key={c.id} className="list-row">
                  <b>
                    {originFor(c.direction)} → {c.name}
                  </b>
                  <span className="chip chip-muted">
                    {c.direction === 'salida' ? 'Salida' : 'Retorno'}
                  </span>
                  <span className="muted">radio {c.radius_m} m</span>
                  {c.lat !== null && c.lng !== null && (
                    <span className="muted">
                      {c.lat}, {c.lng}
                    </span>
                  )}
                  {isOwner && (
                    <button
                      type="button"
                      className="link bad"
                      onClick={() => handleDeleteCheckpoint(c.id, c.name)}
                    >
                      Quitar
                    </button>
                  )}
                </div>
              ))}
              {checkpoints.length === 0 && <p className="muted">Sin checadas todavía.</p>}
            </div>
            <div className="row" style={{ marginTop: '0.6rem' }}>
              {isOwner ? (
                <>
              <Field label="Punto de checada">
                <input value={cpName} onChange={(e) => setCpName(e.target.value)} placeholder="BRAVO" />
              </Field>
              <Field label="Sentido">
                <div className="row">
                  <button
                    type="button"
                    className={`chip ${cpDirection === 'salida' ? 'chip-ok' : 'chip-muted'}`}
                    onClick={() => setCpDirection('salida')}
                  >
                    Salida (desde Central)
                  </button>
                  <button
                    type="button"
                    className={`chip ${cpDirection === 'retorno' ? 'chip-ok' : 'chip-muted'}`}
                    onClick={() => setCpDirection('retorno')}
                  >
                    Retorno (desde el destino)
                  </button>
                </div>
              </Field>
              <Field label="Latitud (opcional)">
                <input value={cpLat} onChange={(e) => setCpLat(e.target.value)} inputMode="decimal" placeholder="20.09" />
              </Field>
              <Field label="Longitud (opcional)">
                <input value={cpLng} onChange={(e) => setCpLng(e.target.value)} inputMode="decimal" placeholder="-98.36" />
              </Field>
              <Field label="Radio (m)">
                <input value={cpRadius} onChange={(e) => setCpRadius(e.target.value)} inputMode="numeric" />
              </Field>
              <Button onClick={handleAddCheckpoint} disabled={!cpName.trim()}>
                Agregar checada
              </Button>
                </>
              ) : (
                <p className="muted">Solo el dueño agrega checadas.</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
