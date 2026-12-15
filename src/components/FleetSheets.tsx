// Piezas compartidas de los módulos Unidades y Choferes: bottom
// sheets (mismo estilo que las del Tablero, una a la vez), badges
// semáforo de documentos y botón de llamada directa.
//
// Cada sheet lleva su propio formulario; guardar persiste con data.ts
// y avisa a la página (que recarga y cierra). Si algo falla, el error
// se muestra dentro del sheet, que se queda abierto.

import { useState, type ReactNode } from 'react'
import type { Driver, Route, Unit, UnitStatus } from '../lib/checador'
import { changeDriver, deleteDriver, deleteUnit, saveDriver, saveUnit } from '../lib/data'
import {
  DOC_STATUS_LABELS,
  LICENSE_TYPES,
  UNIT_STATUS_LABELS,
  docStatus,
  driverDeleteConfirmText,
  expiryLabel,
  formatPhone,
  isValidPhone,
  phoneDigits,
  telHref,
  unitDeleteConfirmText,
  type DocStatus,
} from '../lib/fleet'
import { orderRouteTabs } from '../lib/routeTabs'
import { handleSheetFocus } from './sheetFocus'
import { SheetDelete } from './SheetDelete'

// ---------- Iconos (SVG de trazo, heredan el color) ----------

function SvgIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export function PhoneIcon() {
  return (
    <SvgIcon>
      <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
    </SvgIcon>
  )
}

export function AlertIcon() {
  return (
    <SvgIcon>
      <path d="M12 3.5 22 20H2L12 3.5Z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.2" r="0.7" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function SearchIcon() {
  return (
    <SvgIcon>
      <circle cx="11" cy="11" r="7" />
      <path d="m20.5 20.5-4.6-4.6" />
    </SvgIcon>
  )
}

export function CalendarIcon() {
  return (
    <SvgIcon>
      <rect x="3.5" y="5" width="17" height="16" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3v4M16 3v4" />
    </SvgIcon>
  )
}

// ---------- Semáforo de documentos ----------

const DOC_DOT_CLASS: Record<DocStatus, string> = {
  vigente: 'doc-dot--ok',
  por_vencer: 'doc-dot--warn',
  vencido: 'doc-dot--bad',
  sin_fecha: 'doc-dot--none',
}

/** Punto semáforo de una vigencia (verde/ámbar/rojo/gris). */
export function DocDot({ expiry }: { expiry: string | null | undefined }) {
  const { status } = docStatus(expiry)
  return <span className={`doc-dot ${DOC_DOT_CLASS[status]}`} aria-hidden="true" />
}

/** Badge semáforo de un documento: "Licencia vigente · vence 12 mar
 *  2027", "Seguro por vencer · vence mañana · …", "Tarjetón sin
 *  fecha". Con `compact` solo la palabra de estado ("Vigente"). */
export function DocBadge({
  name,
  expiredWord,
  expiry,
  compact = false,
}: {
  name: string
  expiredWord: 'vencido' | 'vencida'
  expiry: string | null | undefined
  compact?: boolean
}) {
  const { status } = docStatus(expiry)
  const word =
    status === 'vencido'
      ? expiredWord
      : status === 'sin_fecha'
        ? 'sin fecha'
        : DOC_STATUS_LABELS[status].toLowerCase()
  const text = compact
    ? DOC_STATUS_LABELS[status]
    : status === 'sin_fecha'
      ? `${name} sin fecha`
      : `${name} ${word} · ${expiryLabel(expiry)}`
  return (
    <span className={`doc-badge doc-badge--${status}`}>
      <DocDot expiry={expiry} />
      {text}
    </span>
  )
}

/** Badge del tarjetón de un chofer (o "Sin tarjetón" en gris). */
export function TarjetonBadge({ driver }: { driver: Driver }) {
  if (!driver.has_tarjeton) {
    return <span className="doc-badge doc-badge--sin_fecha">Sin tarjetón</span>
  }
  return <DocBadge name="Tarjetón" expiredWord="vencido" expiry={driver.tarjeton_expiry} />
}

/** Botón de llamada directa (tel:+52…). Sin número válido no se
 *  muestra. `withLabel` agrega el texto "Llamar" y el número. */
export function CallButton({
  phone,
  name,
  withLabel = false,
}: {
  phone: string | null | undefined
  name: string
  withLabel?: boolean
}) {
  const href = telHref(phone)
  if (!href) return null
  return (
    <a
      className={`call-btn${withLabel ? ' call-btn--label' : ''}`}
      href={href}
      aria-label={`Llamar a ${name}`}
      onClick={(e) => e.stopPropagation()}
    >
      <PhoneIcon />
      {withLabel && <span>Llamar · {formatPhone(phone)}</span>}
    </a>
  )
}

// ---------- Bottom sheet base (mismo estilo que el Tablero) ----------

/** Bottom sheet de flotilla: fondo oscurecido detrás (tocarlo cierra),
 *  encabezado fijo con título y ✕, cuerpo con scroll interno y pie
 *  fijo con el botón de guardar, siempre visible. El cuerpo es el
 *  que desplaza; el sheet completo se encoge con el teclado
 *  (max-height en dvh) y el pie queda sobre él. */
function BottomSheet({
  title,
  onClose,
  footer,
  children,
}: {
  title: string
  onClose: () => void
  /** Pie fijo (botón de guardar y su error). */
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        className="sheet sheet--fleet"
        role="dialog"
        aria-label={title}
        onFocus={handleSheetFocus}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </>
  )
}

function SheetField({
  label,
  children,
  hint,
}: {
  label: ReactNode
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

/** Campo de fecha con su punto semáforo en vivo junto a la etiqueta.
 *  Sin flecha desplegable: ícono de calendario a la derecha y texto
 *  "Seleccionar fecha" cuando está vacío; el toque sigue abriendo el
 *  selector nativo (el indicador nativo invisible cubre el campo). */
function ExpiryField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <SheetField
      label={
        <span className="expiry-label">
          {label}
          <DocDot expiry={value || null} />
          <span className="expiry-label-text">{expiryLabel(value || null)}</span>
        </span>
      }
    >
      <span className="date-field">
        <input
          type="date"
          className={value ? undefined : 'date-field-empty'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        />
        {!value && (
          <span className="date-field-placeholder" aria-hidden="true">
            Seleccionar fecha
          </span>
        )}
        <span className="date-field-icon" aria-hidden="true">
          <CalendarIcon />
        </span>
      </span>
    </SheetField>
  )
}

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
  return { busy, error, setError, run }
}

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

// ---------- Sheet: nuevo / editar chofer ----------

export function DriverFormSheet({
  driver,
  userId,
  units = [],
  onClose,
  onSaved,
  onDeleted,
}: {
  /** Null = nuevo chofer. */
  driver: Driver | null
  userId: string
  /** Unidades actuales: para avisar en la confirmación de eliminar si
   *  el chofer está asignado como planta o suplente en alguna. */
  units?: Unit[]
  onClose: () => void
  onSaved: () => void
  /** Tras eliminar el chofer (la página cierra y refresca). Sin esto,
   *  no se ofrece eliminar. */
  onDeleted?: () => void
}) {
  const [name, setName] = useState(driver?.name ?? '')
  const [phone, setPhone] = useState(driver ? formatPhone(driver.phone) : '')
  const [licenseType, setLicenseType] = useState(driver?.license_type ?? '')
  const [licenseExpiry, setLicenseExpiry] = useState(driver?.license_expiry ?? '')
  const [hasTarjeton, setHasTarjeton] = useState(driver?.has_tarjeton ?? false)
  const [tarjetonFolio, setTarjetonFolio] = useState(driver?.tarjeton_folio ?? '')
  const [tarjetonExpiry, setTarjetonExpiry] = useState(driver?.tarjeton_expiry ?? '')
  const { busy, error, setError, run } = useSheetSave()

  const licenseOptions: string[] = [...LICENSE_TYPES]
  if (licenseType && !licenseOptions.includes(licenseType)) licenseOptions.push(licenseType)

  function save() {
    if (!name.trim()) {
      setError('Escribe el nombre completo del chofer')
      return
    }
    if (!isValidPhone(phone)) {
      setError('El teléfono debe tener 10 dígitos')
      return
    }
    void run(async () => {
      await saveDriver({
        id: driver?.id,
        userId,
        name,
        phone: phoneDigits(phone) ?? '',
        licenseType,
        licenseExpiry: licenseExpiry || null,
        hasTarjeton,
        tarjetonFolio,
        tarjetonExpiry: tarjetonExpiry || null,
      })
      onSaved()
    })
  }

  return (
    <BottomSheet
      title={driver ? 'Editar chofer' : 'Nuevo Chofer'}
      onClose={onClose}
      footer={
        <SheetSave
          label={driver ? 'Guardar cambios' : 'Guardar chofer'}
          busy={busy}
          error={error}
          onSave={save}
        />
      }
    >
      <div className="sheet-form">
        <SheetField label="Nombre completo">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Juan Pérez López"
            maxLength={80}
            autoComplete="name"
          />
        </SheetField>
        <SheetField label="Teléfono (10 dígitos)" hint="Opcional; sirve para llamar directo.">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="771 123 4567"
            inputMode="tel"
            autoComplete="tel"
            maxLength={20}
          />
        </SheetField>
        <SheetField label="Tipo de licencia">
          <select value={licenseType} onChange={(e) => setLicenseType(e.target.value)}>
            <option value="">Sin especificar</option>
            {licenseOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </SheetField>
        <ExpiryField
          label="Vigencia de licencia"
          value={licenseExpiry}
          onChange={setLicenseExpiry}
        />
        <div className="switch-row">
          <span className="sheet-label">¿Cuenta con Tarjetón?</span>
          <button
            type="button"
            role="switch"
            aria-checked={hasTarjeton}
            aria-label="¿Cuenta con Tarjetón?"
            className={`switch${hasTarjeton ? ' switch--on' : ''}`}
            onClick={() => setHasTarjeton((v) => !v)}
          >
            <span className="switch-knob" />
          </button>
        </div>
        {hasTarjeton && (
          <>
            <SheetField label="Número / Folio del tarjetón">
              <input
                value={tarjetonFolio}
                onChange={(e) => setTarjetonFolio(e.target.value)}
                placeholder="Ej. TJ-12345"
                maxLength={40}
              />
            </SheetField>
            <ExpiryField
              label="Vigencia del tarjetón"
              value={tarjetonExpiry}
              onChange={setTarjetonExpiry}
            />
          </>
        )}
        {driver && onDeleted && (
          <SheetDelete
            label="Eliminar chofer"
            confirmText={driverDeleteConfirmText(driver, units)}
            busy={busy}
            onDelete={() =>
              void run(async () => {
                await deleteDriver(driver.id)
                onDeleted()
              })
            }
          />
        )}
      </div>
    </BottomSheet>
  )
}

// ---------- Sheet: nueva / editar unidad ----------

export function UnitFormSheet({
  unit,
  userId,
  routes,
  drivers,
  onClose,
  onSaved,
  onDeleted,
}: {
  /** Null = nueva unidad. */
  unit: Unit | null
  userId: string
  routes: Route[]
  drivers: Driver[]
  onClose: () => void
  onSaved: () => void
  /** Tras eliminar la unidad (la página cierra/refresca o regresa a
   *  /unidades si se eliminó desde el detalle). Sin esto, no se
   *  ofrece eliminar. */
  onDeleted?: () => void
}) {
  const [unitNumber, setUnitNumber] = useState(unit?.unit_number ?? '')
  const [plates, setPlates] = useState(unit?.plates ?? '')
  const [brand, setBrand] = useState(unit?.brand ?? '')
  const [model, setModel] = useState(unit?.model ?? '')
  const [modelYear, setModelYear] = useState(
    unit?.model_year != null ? String(unit.model_year) : '',
  )
  const [routeId, setRouteId] = useState(unit?.route_id ?? '')
  const [status, setStatus] = useState<UnitStatus>(unit?.status ?? 'activa')
  const [driverId, setDriverId] = useState(unit?.driver_id ?? '')
  const [concessionNumber, setConcessionNumber] = useState(unit?.concession_number ?? '')
  const [concessionExpiry, setConcessionExpiry] = useState(unit?.concession_expiry ?? '')
  const [insurancePolicy, setInsurancePolicy] = useState(unit?.insurance_policy ?? '')
  const [insuranceExpiry, setInsuranceExpiry] = useState(unit?.insurance_expiry ?? '')
  const [circulationExpiry, setCirculationExpiry] = useState(unit?.circulation_expiry ?? '')
  const { busy, error, setError, run } = useSheetSave()

  function save() {
    if (!unitNumber.trim()) {
      setError('Escribe el número económico de la unidad')
      return
    }
    let year: number | null = null
    if (modelYear.trim()) {
      year = Number(modelYear)
      if (!Number.isInteger(year) || year < 1900 || year > 2100) {
        setError('El año debe ser de 4 dígitos, ej. 2020')
        return
      }
    }
    void run(async () => {
      await saveUnit({
        id: unit?.id,
        userId,
        unitNumber,
        plates,
        brand,
        model,
        modelYear: year,
        routeId: routeId || null,
        status,
        driverId: driverId || null,
        concessionNumber,
        concessionExpiry: concessionExpiry || null,
        insurancePolicy,
        insuranceExpiry: insuranceExpiry || null,
        circulationExpiry: circulationExpiry || null,
      })
      onSaved()
    })
  }

  return (
    <BottomSheet
      title={unit ? `Editar unidad ${unit.unit_number}` : 'Nueva Unidad'}
      onClose={onClose}
      footer={
        <SheetSave
          label={unit ? 'Guardar cambios' : 'Guardar unidad'}
          busy={busy}
          error={error}
          onSave={save}
        />
      }
    >
      <div className="sheet-form">
        <div className="sheet-row">
          <SheetField label="Número económico">
            <input
              value={unitNumber}
              onChange={(e) => setUnitNumber(e.target.value)}
              placeholder="Ej. ECO-04"
              maxLength={30}
            />
          </SheetField>
          <SheetField label="Placas">
            <input
              value={plates}
              onChange={(e) => setPlates(e.target.value.toUpperCase())}
              placeholder="ABC-123-D"
              maxLength={20}
              autoCapitalize="characters"
            />
          </SheetField>
        </div>
        <div className="sheet-row">
          <SheetField label="Marca">
            <input
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="Ej. Nissan"
              maxLength={40}
            />
          </SheetField>
          <SheetField label="Modelo">
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Ej. Urvan"
              maxLength={40}
            />
          </SheetField>
        </div>
        <div className="sheet-row">
          <SheetField label="Año">
            <input
              value={modelYear}
              onChange={(e) => setModelYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="2020"
              inputMode="numeric"
              maxLength={4}
            />
          </SheetField>
          <SheetField label="Estado operativo">
            <select value={status} onChange={(e) => setStatus(e.target.value as UnitStatus)}>
              {(Object.keys(UNIT_STATUS_LABELS) as UnitStatus[]).map((s) => (
                <option key={s} value={s}>
                  {UNIT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </SheetField>
        </div>
        <SheetField label="Ruta asignada">
          <select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
            <option value="">Sin ruta</option>
            {orderRouteTabs(routes).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </SheetField>
        <SheetField label="Chofer de planta">
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
            <option value="">Sin asignar</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </SheetField>
        <div className="sheet-docs">
          <p className="sheet-section">Documentación de la unidad</p>
          <SheetField label="Número de concesión / permiso">
            <input
              value={concessionNumber}
              onChange={(e) => setConcessionNumber(e.target.value)}
              maxLength={40}
            />
          </SheetField>
          <ExpiryField
            label="Vigencia de concesión"
            value={concessionExpiry}
            onChange={setConcessionExpiry}
          />
          <SheetField label="Número de póliza de seguro">
            <input
              value={insurancePolicy}
              onChange={(e) => setInsurancePolicy(e.target.value)}
              maxLength={40}
            />
          </SheetField>
          <ExpiryField
            label="Vigencia de seguro"
            value={insuranceExpiry}
            onChange={setInsuranceExpiry}
          />
          <ExpiryField
            label="Vigencia de tarjeta de circulación"
            value={circulationExpiry}
            onChange={setCirculationExpiry}
          />
        </div>
        {unit && onDeleted && (
          <SheetDelete
            label="Eliminar unidad"
            confirmText={unitDeleteConfirmText(unit)}
            busy={busy}
            onDelete={() =>
              void run(async () => {
                await deleteUnit(unit.id)
                onDeleted()
              })
            }
          />
        )}
      </div>
    </BottomSheet>
  )
}

// ---------- Sheet: cambiar chofer (suplente / definitivo / regreso) ----------

type ChangeMode = 'suplente' | 'definitivo' | 'regreso'

export function ChangeDriverSheet({
  unit,
  drivers,
  userId,
  onClose,
  onSaved,
}: {
  unit: Unit
  drivers: Driver[]
  userId: string
  onClose: () => void
  onSaved: () => void
}) {
  const planta = drivers.find((d) => d.id === unit.driver_id) ?? null
  const suplente = drivers.find((d) => d.id === unit.substitute_driver_id) ?? null
  const [mode, setMode] = useState<ChangeMode>('suplente')
  const [driverId, setDriverId] = useState('')
  const { busy, error, setError, run } = useSheetSave()

  // El de planta no puede ser su propio suplente ni "cambiar" a sí mismo.
  const options = drivers.filter((d) => d.id !== unit.driver_id)

  function save() {
    if (mode !== 'regreso') {
      if (!driverId) {
        setError('Elige el chofer de la lista')
        return
      }
      if (mode === 'suplente' && driverId === unit.driver_id) {
        setError('El suplente no puede ser el mismo chofer de planta')
        return
      }
    }
    void run(async () => {
      await changeDriver({
        userId,
        unit,
        kind: mode,
        driverId: mode === 'regreso' ? null : driverId,
      })
      onSaved()
    })
  }

  const cta =
    mode === 'suplente'
      ? 'Guardar suplente'
      : mode === 'definitivo'
        ? 'Guardar cambio definitivo'
        : 'Confirmar regreso'

  return (
    <BottomSheet
      title={`Cambiar chofer · ${unit.unit_number}`}
      onClose={onClose}
      footer={
        <SheetSave
          label={cta}
          busy={busy}
          disabled={mode !== 'regreso' && options.length === 0}
          error={error}
          onSave={save}
        />
      }
    >
      <div className="sheet-form">
        <p className="sheet-hint">
          Chofer de planta: <b>{planta?.name ?? 'Sin asignar'}</b>
          {suplente && (
            <>
              {' · '}Suplente actual: <b>{suplente.name}</b>
            </>
          )}
        </p>
        <div className="option-list" role="radiogroup" aria-label="Tipo de cambio">
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'suplente'}
            className={`option-row${mode === 'suplente' ? ' option-row--on' : ''}`}
            onClick={() => setMode('suplente')}
          >
            <span className="option-title">Suplente temporal</span>
            <span className="option-hint">Releva hoy; el de planta se conserva</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'definitivo'}
            className={`option-row${mode === 'definitivo' ? ' option-row--on' : ''}`}
            onClick={() => setMode('definitivo')}
          >
            <span className="option-title">Cambio definitivo</span>
            <span className="option-hint">Nuevo chofer de planta; se quita el suplente</span>
          </button>
          {suplente && (
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'regreso'}
              className={`option-row${mode === 'regreso' ? ' option-row--on' : ''}`}
              onClick={() => setMode('regreso')}
            >
              <span className="option-title">Regresa el de planta</span>
              <span className="option-hint">Termina la suplencia de {suplente.name}</span>
            </button>
          )}
        </div>
        {mode !== 'regreso' &&
          (options.length === 0 ? (
            <p className="sheet-hint">
              No hay choferes para elegir. Registra choferes en el módulo Choferes.
            </p>
          ) : (
            <SheetField label={mode === 'suplente' ? 'Chofer suplente' : 'Nuevo chofer de planta'}>
              <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                <option value="">Elige un chofer…</option>
                {options.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </SheetField>
          ))}
      </div>
    </BottomSheet>
  )
}
