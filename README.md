# Checador Ruta

App para el checador de una ruta de transporte público: control de unidades,
choferes, roles del día (fiel a la hoja "TRABAJO CENTRAL"), checadas
intermedias con tiempos esperados por banda horaria, registro manual y por
GPS del celular del chofer, y avisos de retraso por WhatsApp.

Mismo stack gratis que el POS y MIS FINANZAS: React 18 + Vite 5 +
TypeScript + Supabase (mismo proyecto del POS, ref
`wjaqdcetptqtfpecgvup`). PWA instalable.

## Qué hace la v0

- **Login** con correo y contraseña (Supabase Auth; el registro sigue
  desactivado a nivel proyecto).
- **Tablero**: unidades trabajando hoy, retrasos de hoy, permisos por
  vencer (15 días) y roles del día.
- **Roles**: el rol del día por ruta, precargado copiando el del día
  anterior o una base guardada por ruta, y editable (unidad, turno, horas
  de cada vuelta, estados especiales, notas del día). Cuautepec y Pedregal:
  vueltas con 2 horas (Central y destino); Rincones: primera vuelta con 2
  horas y las demás con 1; Jaltepec: lista de salidas (hora, unidad,
  marca "SD").
- **Checadas de hoy**: por cada unidad, sus checadas intermedias con hora
  esperada según la banda horaria de su salida, hora real y diferencia
  (a tiempo / tarde / temprano), registro manual ("Registrar paso") o
  estado especial (TALACHA, TALLER, NO LLEGO…), y botón "Avisar por
  WhatsApp" cuando hay retraso.
- **Tiempos de checada**: configuración de los tramos (CENTRAL → BRAVO,
  CENTRAL → CHURUBUSCO, CUAUTEPEC → PARAÍSO, PEDREGAL → PARAÍSO) y sus
  minutos esperados por banda horaria. Los 4 tramos se precargan con un
  botón (idempotente); los minutos los captura el checador, porque no
  están en la hoja.
- **Modo chofer**: con la app abierta, el teléfono reporta su posición y
  cuando entra al radio de una checada esperada se registra sola con
  fuente 'gps' (si ya estaba registrada a mano, no se duplica). La
  ubicación en segundo plano queda para una fase posterior (necesita app
  nativa/Capacitor).
- **Unidades y datos** (apartado OCULTO, solo el dueño): unidades con
  talleres y permisos, y choferes. No aparece en el menú para nadie más.
- **Checadores** (solo el dueño): crear cuentas de los 3 niveles y
  asignar rutas a los checadores.

## Niveles de cuenta

- **Dueño** (Cesar): ve todo + apartado oculto + gestiona cuentas.
- **Jefe**: ve todos los roles y el tablero, solo lectura; no ve el
  apartado oculto ni gestiona cuentas.
- **Checador**: solo ve las rutas que se le asignaron.

El primer usuario que entra se vuelve DUEÑO (debe ser Cesar); los demás
entran como checadores sin rutas hasta que el dueño les asigne. El acceso
se hace cumplir en el servidor con RLS (ver `supabase/MIGRACIONES.md`),
no solo en la interfaz.

## Base de datos

Migración `supabase/migrations/0001_checador_tables.sql` (PENDIENTE de
aplicar, con aprobación de Cesar, en el Editor SQL de Supabase): 16
tablas con prefijo `checador_` + funciones SECURITY DEFINER de acceso.
Detalle en `supabase/MIGRACIONES.md`.

La Edge Function `supabase/functions/checador-users` crea cuentas
(solo el dueño). Despliegue: `supabase functions deploy checador-users`.

## GPS

La plataforma de las unidades (movilidad.com) es PARTICULAR y NO se usa.
Las posiciones las reporta el celular del chofer desde la app.

## Desarrollo

```bash
npm install
npm test
npm run build
npm run lint
npm run dev
```

Las variables están en `.env` (URL y clave pública de Supabase; ver
`.env.example`).
