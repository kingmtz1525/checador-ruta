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

## Mapa en vivo (Tablero)

- **Mapa**: Leaflet en el Tablero. Con la llave de MapTiler (plan Free,
  variable `VITE_MAPTILER_KEY`), las capas son **Satélite** (MapTiler
  híbrido: satélite con nombres, por defecto) y **Calles** (MapTiler);
  sin llave, las gratis sin llave de siempre quedan como respaldo:
  **Satélite Esri** (Esri World Imagery), **Calles OSM** (OpenStreetMap)
  y **Claro** (CartoDB Positron). El botón de capa está arriba a la
  derecha del mapa y la elección se recuerda en el teléfono. La llave se
  pone en `.env` (local) y como variable de entorno en Cloudflare Pages
  (ver `.env.example`); nunca va en el repo (`.env` está en .gitignore).
  Las unidades del rol del día son marcadores con su número; el color es
  su estado del día (verde a tiempo, rojo tarde, azul temprano, gris sin
  checadas). Los puntos de checada son METAS con bandera a cuadros y su
  LÍNEA de lado a lado de la carretera; CENTRAL y los destinos salen como
  referencia.
- **Metas arrastrables**: al soltar una meta, su lat/lng queda guardada en
  el checkpoint (`updateCheckpointPosition` en `src/lib/data.ts`). Los puntos
  sin coordenadas se dibujan en su posición aproximada (línea punteada y
  etiqueta «aprox.»); al arrastrarlos se guardan las coordenadas reales.
- **Agregar o quitar puntos (solo el dueño)**: en el Tablero, «＋ Agregar
  punto» y se toca el mapa para ubicarlo (nombre, ruta y sentido; la línea
  nace con los valores por defecto); para quitarlo, se toca la meta en el
  mapa o se usa «Quitar» en «Rutas y checadas». Quitar un punto borra sus
  tiempos por banda, pero NO se puede quitar si ya tiene checadas
  registradas (la historia no se borra).
- **Coordenadas aproximadas**: CENTRAL (Tulancingo) 20.08189, -98.37034 y
  Cuautepec 20.03737, -98.31381 son los puntos que dio Cesar; BRAVO,
  PARAÍSO y CHURUBUSCO se interpolan sobre ese corredor (25 %, 60 % y 40
  %). Son aproximaciones de arranque y viven SOLO en las constantes de
  `src/lib/gps.ts` (`APPROX_CHECKPOINT_COORDS`); nunca se escriben en la
  base de datos. El mapa marca las metas aproximadas como «aprox.» hasta
  que Cesar las arrastra a su lugar real.
- **Cruce de meta**: cuando una unidad entra en el radio de una checada
  (100 m por defecto, editable por punto), se registra la checada en
  automático con fuente 'gps', con su hora esperada según la banda
  horaria y su diferencia (a tiempo / tarde / temprano). Sin duplicados:
  un mismo cruce (unidad + punto + vuelta del día) solo se registra una
  vez (deduplicación en sesión + `registerCheckin`, igual que el Modo
  chofer). El cruce sale en el feed de «Avisos» del Tablero y en
  «Checadas de hoy» con fuente GPS. Las posiciones se guardan en
  `checador_positions` (máx. 1 cada 10 s por unidad). El aviso por
  WhatsApp para tardanzas sigue donde estaba, en «Checadas de hoy».
- **Proveedores de posiciones** (`src/lib/gps.ts`, interfaz
  `PositionProvider` con `subscribe`, `getLatest`, `start`, `stop`):
  - `SimulatedProvider` (demo): mueve las unidades del rol del día por el
    corredor CENTRAL–destino a velocidad realista, va y vuelve, y cruza
    los puntos. Se activa con el interruptor «Simulación» del Tablero,
    apagado por defecto.
  - `HttpPollingProvider` (esqueleto del GPS real): consulta cada 10 s el
    endpoint de `VITE_GPS_API_URL`. El endpoint debe devolver JSON con
    este formato (también se acepta el arreglo pelado):
    ```json
    { "units": [{ "unit": "20", "unit_id": "uuid…", "lat": 20.05518, "lng": -98.33642, "at": "2026-12-06T12:02:00-06:00", "speed_kmh": 32 }] }
    ```
    `unit` es el número o nombre de la unidad como en la hoja; `unit_id`
    es opcional; `at` y `speed_kmh` también. Las entradas inválidas se
    ignoran. Conectar la API real es ajustar el `fetch` de este proveedor
    (URL, cabeceras, autenticación); el mapa y la lógica de cruces no
    cambian. Lo que falta para conectarla: la URL del endpoint y su
    documentación (cómo autenticarse, qué campo identifica a la unidad y
    cada cuánto se actualiza).

## Desarrollo

```bash
npm install
npm test
npm run build
npm run lint
npm run dev
```

Las variables están en `.env` (URL y clave pública de Supabase, y la
llave opcional de MapTiler para el mapa; ver `.env.example`).
