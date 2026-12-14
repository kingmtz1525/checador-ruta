// Módulo Choferes (solo dueño): catálogo de operadores con teléfono
// de llamada directa y semáforos de licencia y tarjetón. Tocar una
// tarjeta abre la edición en bottom sheet.

import { useCallback, useEffect, useState } from 'react'
import type { Driver } from '../lib/checador'
import { fetchDrivers } from '../lib/data'
import { formatPhone, matchesSearch } from '../lib/fleet'
import { CallButton, DocBadge, DriverFormSheet, SearchIcon, TarjetonBadge } from '../components/FleetSheets'

export default function DriversPage({ userId }: { userId: string }) {
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  /** Sheet abierto: 'nuevo' o el chofer a editar; null = ninguno. */
  const [sheet, setSheet] = useState<'nuevo' | Driver | null>(null)

  const load = useCallback(async () => {
    try {
      setDrivers(await fetchDrivers())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, userId])

  const visible = drivers.filter((d) => matchesSearch(query, [d.name, d.phone]))

  return (
    <div className="fleet-page">
      <div className="fleet-head">
        <div className="fleet-search">
          <SearchIcon />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar chofer o teléfono…"
            aria-label="Buscar chofer"
            type="search"
          />
        </div>
        <button
          type="button"
          className="btn btn-primary fleet-add"
          onClick={() => setSheet('nuevo')}
        >
          + Nuevo Chofer
        </button>
      </div>

      {error && <p className="bad">{error}</p>}
      {loading ? (
        <p className="muted">Cargando choferes…</p>
      ) : drivers.length === 0 ? (
        <p className="fleet-empty">
          Aún no hay choferes. Toca + Nuevo Chofer para registrar el primero.
        </p>
      ) : visible.length === 0 ? (
        <p className="fleet-empty">Ningún chofer coincide con “{query}”.</p>
      ) : (
        <div className="fleet-list">
          {visible.map((d) => (
            <article
              key={d.id}
              className="fleet-card fleet-card--tap"
              onClick={() => setSheet(d)}
            >
              <div className="fleet-card-main">
                <div className="fleet-card-text">
                  <h3 className="fleet-name">{d.name}</h3>
                  <p className="fleet-sub">
                    {d.phone ? formatPhone(d.phone) : 'Sin teléfono'}
                    {d.license_type ? ` · ${d.license_type}` : ''}
                  </p>
                </div>
                <CallButton phone={d.phone} name={d.name} />
              </div>
              <div className="fleet-badges">
                <DocBadge name="Licencia" expiredWord="vencida" expiry={d.license_expiry} />
                <TarjetonBadge driver={d} />
              </div>
            </article>
          ))}
        </div>
      )}

      {sheet !== null && (
        <DriverFormSheet
          driver={sheet === 'nuevo' ? null : sheet}
          userId={userId}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null)
            void load()
          }}
        />
      )}
    </div>
  )
}
