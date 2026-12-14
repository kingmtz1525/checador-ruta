import { useState, type ReactNode } from 'react'
import { VAN_LOGO } from '../assets/vanLogo'

// Tarjeta de acceso (Login y Recuperar contraseña): cobalto #1348B8 y
// azul pizarra #0F1E36, Inter + Plus Jakarta Sans. Solo estas pantallas
// usan esta estética; el resto de la app conserva su acento #1d4ed8.
// Los estilos viven en index.css bajo las clases .auth-*.

function MailIcon() {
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
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7.5 8 5.5 8-5.5" />
    </svg>
  )
}

function LockIcon() {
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
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

function EyeIcon({ off }: { off?: boolean }) {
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
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4.5 4.5l15 15" />}
    </svg>
  )
}

/** Línea de ruta punteada con nodos, acento discreto bajo la combi. */
function RouteAccent() {
  return (
    <svg
      className="auth-hero-route"
      viewBox="0 0 320 28"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M8 20 C 84 6, 168 26, 312 10"
        fill="none"
        stroke="#1348B8"
        strokeWidth="2"
        strokeDasharray="1 7"
        strokeLinecap="round"
        opacity="0.45"
      />
      <circle cx="8" cy="20" r="3.5" fill="#1348B8" opacity="0.6" />
      <circle cx="112" cy="14" r="3" fill="#1348B8" opacity="0.45" />
      <circle cx="214" cy="19" r="3" fill="#1348B8" opacity="0.45" />
      <circle cx="312" cy="10" r="3.5" fill="#1348B8" opacity="0.6" />
    </svg>
  )
}

/** Marco completo de la pantalla de acceso: fondo, tarjeta, combi
 *  enmarcada, título, subtítulo, contenido y pie SUCSA. */
export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-hero">
          <img className="auth-hero-van" src={VAN_LOGO} alt="Combi de la ruta SUCSA" />
          <RouteAccent />
        </div>
        <h1 className="auth-title">{title}</h1>
        <p className="auth-sub">{subtitle}</p>
        {children}
        <div className="auth-foot">
          <span className="auth-foot-brand">SUCSA · Sistema de Control</span>
          <span className="auth-foot-version">Versión 2.4.1</span>
        </div>
      </div>
    </div>
  )
}

/** Campo de acceso con etiqueta e icono a la izquierda; con eyeToggle
 *  lleva el botón ojo a la derecha para mostrar/ocultar la contraseña. */
export function AuthField({
  label,
  icon,
  type = 'text',
  value,
  onChange,
  placeholder,
  autoComplete,
  required = true,
  eyeToggle = false,
}: {
  label: string
  icon: 'mail' | 'lock'
  type?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoComplete?: string
  required?: boolean
  eyeToggle?: boolean
}) {
  const [visible, setVisible] = useState(false)
  const inputType = eyeToggle ? (visible ? 'text' : 'password') : type
  return (
    <label className="auth-field">
      <span className="auth-label">{label}</span>
      <span className="auth-input-wrap">
        <span className="auth-input-icon" aria-hidden="true">
          {icon === 'mail' ? <MailIcon /> : <LockIcon />}
        </span>
        <input
          type={inputType}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
        />
        {eyeToggle && (
          <button
            type="button"
            className="auth-eye"
            aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            onClick={() => setVisible((v) => !v)}
          >
            <EyeIcon off={visible} />
          </button>
        )}
      </span>
    </label>
  )
}
