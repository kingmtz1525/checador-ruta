import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  addBase,
  addCheckpoint,
  addRoute,
  deleteBase,
  deleteCheckpoint,
  fetchBases,
  fetchCheckpoints,
  fetchRoutes,
  updateBase,
} from '../lib/data'
import type { Base, BaseSide, Checkpoint, CheckpointDirection, Route, UserLevel } from '../lib/checador'
import { parseGoogleMapsCoords } from '../lib/coords'

/** Pegar las coordenadas copiadas de Google Maps: "Ubicar" las pone en
 *  los campos de latitud y longitud (esos son los que se guardan). */
function CoordsPasteField({ onLocate }: { onLocate: (coords: { lat: number; lng: number }) => void }) {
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
    <Field
      label="Coordenadas de Google Maps"
      hint="En Google Maps mantén presionado el punto, copia las coordenadas y pégalas aquí (p. ej. 20.08189, -98.37034)."
    >
      <div className="row">
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setInvalid(false)
          }}
          inputMode="text"
          placeholder="20.08189, -98.37034"
        />
        <Button onClick={handleLocate} disabled={!text.trim()}>
          Ubicar
        </Button>
      </div>
      {invalid && (
        <span className="bad">Coordenadas no válidas. Pégalas como 20.08189, -98.37034</span>
      )}
    </Field>
  )
}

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
  // Para limpiar el campo de coordenadas pegadas tras agregar una base.
  const [baseFormKey, setBaseFormKey] = useState(0)
  // Edición de una base (solo el dueño): nombre y coordenadas. El
  // extremo (Central/Destino) no se cambia: es lo que la hace ser
  // CENTRAL o destino.
  const [editingBaseId, setEditingBaseId] = useState<string | null>(null)
  const [editBaseName, setEditBaseName] = useState('')
  const [editBaseLat, setEditBaseLat] = useState('')
  const [editBaseLng, setEditBaseLng] = useState('')
  const [cpName, setCpName] = useState('')
  const [cpDirection, setCpDirection] = useState<CheckpointDirection>('salida')
  const [cpLat, setCpLat] = useState('')
  const [cpLng, setCpLng] = useState('')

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
      setBaseFormKey((k) => k + 1)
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
    if (!window.confirm(`¿Quitar el punto ${name}? Sus tiempos por banda se borran con él.`)) return
    try {
      await deleteCheckpoint(id, name)
      setCheckpoints(await fetchCheckpoints(selectedId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  function handleStartEditBase(b: Base) {
    setEditingBaseId(b.id)
    setEditBaseName(b.name)
    setEditBaseLat(b.lat !== null ? String(b.lat) : '')
    setEditBaseLng(b.lng !== null ? String(b.lng) : '')
  }

  async function handleSaveBase() {
    if (!selectedId || !editingBaseId || !editBaseName.trim()) return
    try {
      await updateBase(editingBaseId, {
        name: editBaseName,
        lat: editBaseLat,
        lng: editBaseLng,
      })
      setEditingBaseId(null)
      setBases(await fetchBases(selectedId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleDeleteBase(b: Base) {
    if (!selectedId) return
    if (
      !window.confirm(
        `¿Quitar la base ${b.name}? Las salidas ya registradas desde ella se quedan, con su nombre.`,
      )
    )
      return
    try {
      await deleteBase(b.id)
      setBases(await fetchBases(selectedId))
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
            <p className="muted">
              Desde una base se cuenta el tiempo de salida de las unidades: en «Checadas de
              hoy» se anota «Salió de BASE X» y el GPS también la registra solo cuando la unidad
              sale de ella. Las bases con el mismo nombre son el mismo lugar en el mapa (CENTRAL
              es una sola aunque cada ruta tenga su fila): también se ubican arrastrándolas en el
              Tablero, o se crean tocando el mapa con «＋ Agregar base».
            </p>
            <div className="list">
              {bases.map((b) =>
                editingBaseId === b.id ? (
                  <div key={b.id} className="list-row">
                    <div className="row">
                      <Field label="Nombre de la base">
                        <input
                          value={editBaseName}
                          onChange={(e) => setEditBaseName(e.target.value)}
                          placeholder="CENTRAL"
                        />
                      </Field>
                      <Field label="Latitud (opcional)">
                        <input
                          value={editBaseLat}
                          onChange={(e) => setEditBaseLat(e.target.value)}
                          inputMode="decimal"
                          placeholder="20.0858"
                        />
                      </Field>
                      <Field label="Longitud (opcional)">
                        <input
                          value={editBaseLng}
                          onChange={(e) => setEditBaseLng(e.target.value)}
                          inputMode="decimal"
                          placeholder="-98.3594"
                        />
                      </Field>
                      <CoordsPasteField
                        onLocate={(coords) => {
                          setEditBaseLat(String(coords.lat))
                          setEditBaseLng(String(coords.lng))
                        }}
                      />
                      <Button onClick={handleSaveBase} disabled={!editBaseName.trim()}>
                        Guardar
                      </Button>
                      <Button onClick={() => setEditingBaseId(null)}>Cancelar</Button>
                    </div>
                  </div>
                ) : (
                  <div key={b.id} className="list-row">
                    <b>{b.name}</b>
                    <span className="chip chip-muted">{b.side === 'central' ? 'Central' : 'Destino'}</span>
                    {b.lat !== null && b.lng !== null ? (
                      <span className="muted">
                        {b.lat}, {b.lng}
                      </span>
                    ) : (
                      <span className="muted">sin ubicación — aparece aproximada en el mapa</span>
                    )}
                    {isOwner && (
                      <>
                        <button
                          type="button"
                          className="link"
                          onClick={() => handleStartEditBase(b)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="link bad"
                          onClick={() => handleDeleteBase(b)}
                        >
                          Quitar
                        </button>
                      </>
                    )}
                  </div>
                ),
              )}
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
              <CoordsPasteField
                key={baseFormKey}
                onLocate={(coords) => {
                  setBaseLat(String(coords.lat))
                  setBaseLng(String(coords.lng))
                }}
              />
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
                  <span className="muted">
                    {c.lat !== null && c.lng !== null
                      ? `${c.lat}, ${c.lng}`
                      : 'sin ubicación — aparece aproximado en el mapa'}
                  </span>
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
