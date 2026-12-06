#!/usr/bin/env python3
"""Importa el rol de hoy (DOMINGO 06DICIEMBRE) del archivo real de Cesar
`TRABAJO_CENTRAL_1_tecw.xlsx` y genera `supabase/seed_roles_2026-12-06.sql`.

NO toca la base de datos: solo lee el .xlsx y escribe el .sql. Tampoco
siembra plantillas (role_templates): el rol de hoy basta; mañana se copia
del día anterior en la app.

Uso:
    python3 scripts/import_rol_hoy.py
    # Imprime un resumen (renglones/vueltas/estados por ruta + avisos) y
    # escribe supabase/seed_roles_2026-12-06.sql

Para aplicar el SQL (NO hacerlo todavía):
    1. Que Cesar entre PRIMERO a la app (queda DUEÑO) y copiar su uid de
       Supabase Authentication.
    2. Aplicar ANTES la migración 0003 (supabase/migrations/
       0003_mas_estados.sql): el seed usa NO TRABAJO y SIN CHOFER y el
       CHECK viejo lo rechazaría.
    3. Que existan las 4 rutas (botón de la app en "Tiempos de checada").
    4. Con psql:  psql -v owner_id=<uid del dueño> -f supabase/seed_roles_2026-12-06.sql
       En el Editor SQL: reemplazar :'owner_id' por '<uid>' en todo el archivo.
    5. El seed es de UNA sola vez: si hay que repetirlo, borrar primero los
       4 roles del 2026-12-06 (los renglones y vueltas se borran en cascada).

Reglas de conversión (fieles a la hoja):
- Horas 12 h sin AM/PM -> 24 h con la regla de secuencia de la app
  (parseCellTime): dentro de un renglón, las horas crecen durante el día;
  si una hora escrita (1-11) queda menor o igual que la anterior, es PM
  (+12 h). Si el resultado pasa de las 23:00, se deja literal y se avisa
  (casi seguro es un typo de la hoja, ej. JUNIOR V3 Pedregal "11:58"
  después de las 12:00).
- "10:00   (20)" -> hora 10:00 + nota "(20)".
- Rangos "6:15-7:56" (y con typo "6:15-756") -> nota de la vuelta tal cual.
- Renglón con estado en la celda TURNO (NO TRABAJO, TALLER, SIN CHOFER)
  -> renglón con TODAS sus vueltas en ese estado (7 en Cuautepec/Pedregal,
  8 en Rincones).
- Celdas vacías -> vuelta sin hora: si el renglón no tiene esa vuelta
  creada, NO se crea; solo las que tengan hora, estado o nota.
- Jaltepec: se aplanan los 5 pares HORARIO/UNIDAD en orden cronológico
  (columna por columna, de arriba a abajo); prefijo "SD" -> mark='SD';
  unidad vacía (o "NO HUBO") -> unit null.
- `departure_time` es NOT NULL en la base: si la hoja lo trae vacío pero
  el renglón trae horas (Cuautepec filas 7-11, Rincones 36 y 21), el TURNO
  es la PRIMERA hora del renglón. Si el renglón no trae ninguna hora
  (filas de estado: 38, 61, 34, 74, 32), el TURNO es '06:00' y la nota del
  renglón lo explica.
- La sección "ROL PARA RINCONES" NO se importa como renglones (es una
  lista de sustituciones: "02 X 13", "39 X 28"); solo sus notas al pie
  (filas 119, 120, 123) van a las notas del rol de RINCONES.
"""

import re
import sys
import unicodedata
from datetime import datetime, time as dtime
from pathlib import Path

import openpyxl

XLSX = Path(__file__).resolve().parent.parent / "user" / "files" / "TRABAJO_CENTRAL_1_tecw.xlsx"
# El script vive en <repo>/scripts/; el .xlsx está en ~/workspace/user/files/.
if not XLSX.exists():
    XLSX = Path.home() / "workspace" / "user" / "files" / "TRABAJO_CENTRAL_1_tecw.xlsx"
OUT = Path(__file__).resolve().parent.parent / "supabase" / "seed_roles_2026-12-06.sql"
SHEET = "DOMINGO 06DICIEMBRE"
WORK_DATE = "2026-12-06"
# Tope de cordura para la regla de secuencia: pasado de las 23:00 ya no es
# una hora de trabajo; se deja literal y se avisa.
DAY_END_MIN = 23 * 60

# Estados de la hoja: valor -> etiqueta (igual que SPECIAL_STATUSES en
# src/lib/checador.ts, tras la migración 0003).
STATUS_LABELS = {
    "talacha": "TALACHA",
    "se_salio": "SE SALIÓ",
    "pago": "PAGO",
    "sancion": "SANCION",
    "no_subio": "NO SUBIO",
    "no_llego": "NO LLEGO",
    "taller": "TALLER",
    "permiso": "PERMISO",
    "mantenimiento": "MANTENIMIENTO",
    "sin_chofer": "SIN CHOFER",
    "enfermo": "ENFERMO",
    "no_trabajo": "NO TRABAJO",
    "doctor": "DOCTOR",
    "no_hubo": "NO HUBO",
    "no_saco": "NO SACO",
    "descompuesta": "DESCOMPUESTA",
    "no_arranco": "NO ARRANCÓ",
    "servicio": "SERVICIO",
    "ponchado": "PONCHADO",
    "vacio": "VACÍO",
    "personal": "PERSONAL",
    "familiar": "FAMILIAR",
    "motor": "MOTOR",
    "puerta": "PUERTA",
    "muelle": "MUELLE",
}
# Alias (claves normalizadas), igual que STATUS_ALIASES en roleGrid.ts.
STATUS_ALIASES = {
    "mantto": "mantenimiento",
    "no trabaja": "no_trabajo",
    "ponchada": "ponchado",
    "medico": "doctor",
    "p. personal": "personal",
    "p. familiar": "familiar",
    "salio": "se_salio",
}

ORDINALS = {
    "PRIMERA": 1,
    "SEGUNDA": 2,
    "TERCERA": 3,
    "CUARTA": 4,
    "QUINTA": 5,
    "SEXTA": 6,
    "SÉPTIMA": 7,
    "7MA": 7,
    "OCTAVA": 8,
    "8VA": 8,
    "NOVENA": 9,
    "DÉCIMA": 10,
}


def normalize(s: str) -> str:
    s = s.strip().lower()
    s = "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s)


def detect_status(s: str):
    """Estado de la hoja a partir de su texto (etiqueta o alias)."""
    norm = normalize(s)
    for value, label in STATUS_LABELS.items():
        if normalize(label) == norm:
            return value
    return STATUS_ALIASES.get(norm)


def fmt_time(h: int, m: int) -> str:
    return f"{h:02d}:{m:02d}"


def to_minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def convert_12h(h: int, m: int, prev_min):
    """Hora leída como 12 h (1-12) -> 24 h con la regla de secuencia.

    Devuelve (hhmm, aviso|None). h==0 o h>12 ya viene en 24 h y queda
    literal; h==12 es mediodía y no se mueve.
    """
    if h == 0 or h > 12 or h == 12:
        return fmt_time(h, m), None
    if prev_min is not None and h * 60 + m <= prev_min:
        if (h + 12) * 60 + m > DAY_END_MIN:
            return fmt_time(h, m), (
                f"hora {fmt_time(h, m)} no sigue la secuencia "
                f"(anterior {fmt_time(prev_min // 60, prev_min % 60)}); "
                "se dejó literal, revisar en la app"
            )
        return fmt_time(h + 12, m), None
    return fmt_time(h, m), None


RE_SD = re.compile(r"^SD\s+(\d{1,2}):(\d{2})$", re.IGNORECASE)
RE_TIME_NOTE = re.compile(r"^(\d{1,2}):(\d{2})\s*(\(.+\))\s*$")
RE_RANGE = re.compile(r"^\d{1,2}:\d{2}\s*-\s*.+$")
RE_TIME = re.compile(r"^(\d{1,2}):(\d{2})$")


def parse_cell(value, prev_min):
    """Una celda de hora de la hoja -> dict(time, mark, note, status, warning).

    `prev_min` son los minutos (24 h) de la hora anterior del renglón, o
    None si no hay. Las celdas de rango o de estado no mueven `prev_min`.
    """
    if value is None:
        return {"time": None, "mark": "", "note": "", "status": None, "warning": None}
    if isinstance(value, datetime):
        value = value.time()
    if isinstance(value, dtime):
        hhmm, warn = convert_12h(value.hour, value.minute, prev_min)
        return {"time": hhmm, "mark": "", "note": "", "status": None, "warning": warn}
    s = str(value).strip()
    if not s:
        return {"time": None, "mark": "", "note": "", "status": None, "warning": None}
    m = RE_SD.match(s)
    if m:
        hhmm, warn = convert_12h(int(m.group(1)), int(m.group(2)), prev_min)
        return {"time": hhmm, "mark": "SD", "note": "", "status": None, "warning": warn}
    m = RE_TIME_NOTE.match(s)
    if m:
        hhmm, warn = convert_12h(int(m.group(1)), int(m.group(2)), prev_min)
        return {"time": hhmm, "mark": "", "note": m.group(3), "status": None, "warning": warn}
    if RE_RANGE.match(s):
        return {"time": None, "mark": "", "note": s, "status": None, "warning": None}
    m = RE_TIME.match(s)
    if m:
        hhmm, warn = convert_12h(int(m.group(1)), int(m.group(2)), prev_min)
        return {"time": hhmm, "mark": "", "note": "", "status": None, "warning": warn}
    status = detect_status(s)
    if status:
        return {"time": None, "mark": "", "note": "", "status": status, "warning": None}
    return {
        "time": None,
        "mark": "",
        "note": s,
        "status": None,
        "warning": f'texto "{s}" no es hora ni estado; se guarda como nota',
    }


def unit_str(value):
    """Número o nombre de unidad de la hoja -> texto ('40', 'JOSE')."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return str(int(value)) if float(value).is_integer() else str(value)
    s = str(value).strip()
    return s or None


def sql_str(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def sql_null_or_str(s):
    return "null" if s is None else sql_str(s)


class Warnings:
    def __init__(self):
        self.items = []

    def add(self, where, msg):
        self.items.append(f"{where}: {msg}")

    def report(self):
        return self.items


def find_titles(ws):
    """Filas con título de sección: {nombre: fila}."""
    titles = {}
    for row in ws.iter_rows(min_row=1, max_row=ws.max_row):
        for c in row:
            if isinstance(c.value, str):
                v = c.value.strip()
                if v.startswith("ROL DE TRABAJO"):
                    titles[v.replace("ROL DE TRABAJO ", "")] = c.row
                elif v.startswith("ROL PARA"):
                    titles["PARA_" + v.replace("ROL PARA ", "")] = c.row
    return titles


def section_rows(ws, header_row, max_cols, stop_titles):
    """Filas de datos de una sección: desde header_row+2 (se salta la
    sub-fila de encabezado) hasta la siguiente fila con título o 2 filas
    vacías seguidas. Devuelve la lista de filas con alguna celda no vacía.
    """
    rows = []
    empty_run = 0
    r = header_row + 2
    while r <= ws.max_row and r <= header_row + 80:
        cells = [ws.cell(row=r, column=c).value for c in range(1, max_cols + 1)]
        if any(
            isinstance(v, str) and v.strip().startswith(("ROL DE TRABAJO", "ROL PARA"))
            for v in cells
            if v is not None
        ):
            break
        if all(v is None or (isinstance(v, str) and not v.strip()) for v in cells):
            empty_run += 1
            if empty_run >= 2:
                break
            r += 1
            continue
        empty_run = 0
        rows.append(r)
        r += 1
    return rows


def parse_vueltas_section(ws, name, title_row, warnings):
    """Una sección CUAUTEPEC/PEDREGAL/RINCONES -> dict con renglones.

    Columnas deducidas de la fila de encabezado (la que tiene 'UNIDAD'):
    UNIDAD, TURNO(S) y grupos de vuelta (PRIMERA..OCTAVA/7MA), cada uno con
    1 o 2 columnas según la sub-fila (CENTRAL + destino, o una sola hora).
    """
    header_row = None
    for r in range(title_row + 1, title_row + 6):
        for c in range(1, 10):
            v = ws.cell(row=r, column=c).value
            if isinstance(v, str) and v.strip() == "UNIDAD":
                header_row = r
                break
        if header_row:
            break
    assert header_row, f"{name}: no se encontró la fila de encabezado (UNIDAD)"
    unit_col = next(
        c
        for c in range(1, 10)
        if ws.cell(row=header_row, column=c).value == "UNIDAD"
    )
    turno_col = next(
        c
        for c in range(1, 10)
        if isinstance(ws.cell(row=header_row, column=c).value, str)
        and ws.cell(row=header_row, column=c).value.strip().startswith("TURN")
    )
    # Grupos de vuelta: celdas del encabezado que nombran una vuelta.
    groups = []
    for c in range(turno_col + 1, 30):
        v = ws.cell(row=header_row, column=c).value
        if isinstance(v, str):
            word = v.strip().upper().replace(" VUELTA", "")
            num = ORDINALS.get(word)
            if num:
                groups.append({"index": num, "col": c})
    assert groups, f"{name}: no se encontraron grupos de vuelta"
    # Ancho de cada grupo: hasta el siguiente grupo; el último, hasta la
    # última columna con sub-encabezado.
    last_sub = max(
        c
        for c in range(turno_col + 1, 30)
        if ws.cell(row=header_row + 1, column=c).value not in (None, "")
    )
    for i, g in enumerate(groups):
        end = groups[i + 1]["col"] if i + 1 < len(groups) else last_sub + 1
        g["span"] = end - g["col"]
    n_rounds = max(g["index"] for g in groups)

    data = section_rows(ws, header_row, 30, None)
    items = []
    for r in data:
        unit = unit_str(ws.cell(row=r, column=unit_col).value)
        turno_cell = ws.cell(row=r, column=turno_col).value
        prev = None
        row_state = None
        turno = None
        item_note = ""
        if turno_cell is not None and str(turno_cell).strip() != "":
            if isinstance(turno_cell, (dtime, datetime)):
                turno, _w = convert_12h(turno_cell.hour, turno_cell.minute, None)
                prev = to_minutes(turno)
            elif isinstance(turno_cell, str):
                parsed = parse_cell(turno_cell, None)
                if parsed["status"]:
                    row_state = parsed["status"]
                elif parsed["time"]:
                    turno = parsed["time"]
                    prev = to_minutes(turno)
                elif parsed["note"]:
                    item_note = parsed["note"]
                    warnings.add(f"{name} fila {r}", parsed["warning"] or "turno no reconocido")
                if parsed["warning"]:
                    warnings.add(f"{name} fila {r} TURNO", parsed["warning"])
        rounds = []
        first_time = None
        for g in groups:
            central = dest = None
            status = None
            note = ""
            for k in range(g["span"]):
                col = g["col"] + k
                cell = ws.cell(row=r, column=col).value
                parsed = parse_cell(cell, prev)
                if parsed["warning"]:
                    warnings.add(
                        f"{name} fila {r} vuelta {g['index']}",
                        parsed["warning"],
                    )
                if parsed["time"]:
                    prev = to_minutes(parsed["time"])
                    if first_time is None:
                        first_time = parsed["time"]
                    if k == 0:
                        central = parsed["time"]
                    else:
                        dest = parsed["time"]
                if parsed["status"]:
                    status = parsed["status"]
                if parsed["note"]:
                    note = f"{note} {parsed['note']}".strip() if note else parsed["note"]
            if central or dest or status or note:
                rounds.append(
                    {
                        "round_index": g["index"],
                        "central_at": central,
                        "destination_at": dest,
                        "status": status,
                        "note": note,
                    }
                )
        if row_state:
            # Renglón entero en ese estado: todas sus vueltas, sin horas.
            # (Si alguna celda trajera además una hora, se ignora: el
            # estado del renglón manda, como en la hoja.)
            if any(rd["central_at"] or rd["destination_at"] for rd in rounds):
                warnings.add(
                    f"{name} fila {r} (unidad {unit})",
                    f"renglón en {STATUS_LABELS[row_state]} pero trae horas; "
                    "se marcan todas las vueltas en ese estado y se ignoran las horas",
                )
            rounds = [
                {
                    "round_index": i,
                    "central_at": None,
                    "destination_at": None,
                    "status": row_state,
                    "note": "",
                }
                for i in range(1, n_rounds + 1)
            ]
            if turno is None:
                turno = "06:00"
                item_note = (
                    f"Sin turno en la hoja; todas las vueltas en "
                    f"{STATUS_LABELS[row_state]}"
                )
        if turno is None and first_time is not None:
            turno = first_time
        if turno is None:
            warnings.add(
                f"{name} fila {r} (unidad {unit})",
                "sin TURNO ni horas: renglón omitido (departure_time es NOT NULL)",
            )
            continue
        items.append(
            {
                "unit": unit,
                "turno": turno,
                "mark": "",
                "note": item_note,
                "rounds": rounds,
            }
        )
    # Notas al margen: celdas a la derecha de la tabla (col R en adelante).
    margin = []
    last_table_col = max(g["col"] + g["span"] - 1 for g in groups)
    for r in data:
        for c in range(last_table_col + 2, 27):
            v = ws.cell(row=r, column=c).value
            if isinstance(v, str) and v.strip():
                margin.append(v.strip())
    return {
        "name": name,
        "items": items,
        "n_rounds": n_rounds,
        "margin_notes": margin,
    }


def parse_jaltepec_section(ws, title_row, warnings):
    """Jaltepec: 5 pares HORARIO/UNIDAD aplanados en orden cronológico."""
    header_row = None
    for r in range(title_row + 1, title_row + 6):
        for c in range(1, 12):
            v = ws.cell(row=r, column=c).value
            if isinstance(v, str) and v.strip() == "HORARIO":
                header_row = r
                break
        if header_row:
            break
    assert header_row, "JALTEPEC: no se encontró la fila de encabezado (HORARIO)"
    pairs = []
    for c in range(1, 12):
        v = ws.cell(row=header_row, column=c).value
        if isinstance(v, str) and v.strip() == "HORARIO":
            pairs.append((c, c + 1))
    assert pairs, "JALTEPEC: no se encontraron pares HORARIO/UNIDAD"
    data = section_rows(ws, header_row, 12, None)
    # Aplanar: par por par, de arriba a abajo; la secuencia corre en ese orden.
    flat = []
    for h_col, u_col in pairs:
        for r in data:
            h = ws.cell(row=r, column=h_col).value
            u = ws.cell(row=r, column=u_col).value
            flat.append((h, u, r))
    items = []
    prev = None
    for h, u, r in flat:
        if h is None or (isinstance(h, str) and not h.strip()):
            if u is not None and str(u).strip() != "":
                warnings.add(
                    f"JALTEPEC fila {r}",
                    "unidad sin horario: salida omitida",
                )
            continue
        parsed = parse_cell(h, prev)
        if parsed["warning"]:
            warnings.add(f"JALTEPEC fila {r} ({h!r})", parsed["warning"])
        if not parsed["time"]:
            warnings.add(
                f"JALTEPEC fila {r}",
                f"horario {h!r} no es una hora: salida omitida",
            )
            continue
        prev = to_minutes(parsed["time"])
        unit = unit_str(u)
        note = ""
        if isinstance(u, str) and normalize(u) == "no hubo":
            unit = None
            note = "NO HUBO"
        items.append(
            {
                "unit": unit,
                "turno": parsed["time"],
                "mark": parsed["mark"],
                "note": note,
                "rounds": [],
            }
        )
    return {"name": "JALTEPEC", "items": items, "n_rounds": 0, "margin_notes": []}


def collect_trailing_notes(ws, start_row, max_rows=15):
    """Notas al pie tras una sección: celdas no vacías de las siguientes
    filas (hasta 15)."""
    notes = []
    for r in range(start_row, start_row + max_rows):
        for c in range(1, 27):
            v = ws.cell(row=r, column=c).value
            if isinstance(v, str) and v.strip():
                notes.append(v.strip())
    return notes


def main():
    warnings = Warnings()
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb[SHEET]
    titles = find_titles(ws)
    assert "CUAUTEPEC" in titles, "no está la sección CUAUTEPEC"
    assert "PEDREGAL" in titles, "no está la sección PEDREGAL"
    assert "RINCONES" in titles, "no está la sección RINCONES"
    assert "JALTEPEC" in titles, "no está la sección JALTEPEC"

    sections = {}
    for name in ("CUAUTEPEC", "PEDREGAL", "RINCONES"):
        sections[name] = parse_vueltas_section(ws, name, titles[name], warnings)
    sections["JALTEPEC"] = parse_jaltepec_section(ws, titles["JALTEPEC"], warnings)

    # Notas al pie de la hoja (bajo "ROL PARA RINCONES"): sustituciones y
    # el aviso de errores -> notas del rol de RINCONES. La sección "ROL
    # PARA RINCONES" en sí NO se importa (lista de sustituciones, no rol).
    if "PARA_RINCONES" in titles:
        para_row = titles["PARA_RINCONES"]
        # Fin de la tabla (última fila con hora de primera vuelta en la
        # col F): sus datos terminan en la fila 117; las notas al pie
        # están después (119, 120, 123). La col D no sirve para esto:
        # las notas también van en D ("02 TRABAJA POR 13...").
        data_end = para_row
        for r in range(para_row + 1, para_row + 40):
            if ws.cell(row=r, column=6).value not in (None, ""):
                data_end = r
        foot = collect_trailing_notes(ws, data_end + 1)
        sections["RINCONES"]["margin_notes"].extend(foot)

    # Unidades distintas de todo el día (números y nombres).
    units = set()
    for sec in sections.values():
        for it in sec["items"]:
            if it["unit"]:
                units.add(it["unit"])

    def unit_sort_key(u):
        return (0, int(u), "") if u.isdigit() else (1, 0, u)

    units = sorted(units, key=unit_sort_key)
    lines = []
    lines.append("-- Seed del rol de hoy (DOMINGO 06DICIEMBRE) desde")
    lines.append("-- ~/workspace/user/files/TRABAJO_CENTRAL_1_tecw.xlsx")
    lines.append("--")
    lines.append("-- Generado por scripts/import_rol_hoy.py. NO tocar la base")
    lines.append("-- directamente: este archivo solo se aplica con el uid del")
    lines.append("-- dueño ya creado (Cesar entra PRIMERO a la app).")
    lines.append("--")
    lines.append("-- ANTES: aplicar la migración 0003 (más estados).")
    lines.append("-- Las 4 rutas deben existir (botón de la app en")
    lines.append("-- 'Tiempos de checada').")
    lines.append("--")
    lines.append("-- Cómo aplicar:")
    lines.append("--   psql -v owner_id=<uid del dueño> -f supabase/seed_roles_2026-12-06.sql")
    lines.append("--   En el Editor SQL: reemplazar :'owner_id' por '<uid>' en")
    lines.append("--   todo el archivo antes de correrlo.")
    lines.append("--")
    lines.append("-- De una sola vez: si hay que repetirlo, borrar primero los")
    lines.append("-- 4 roles del 2026-12-06 (renglones y vueltas se borran en")
    lines.append("-- cascada). Los roles tienen ON CONFLICT DO NOTHING; los")
    lines.append("-- renglones/vueltas no: repetirlos duplica (y la subconsulta")
    lines.append("-- de la vuelta falla si hay dos renglones con el mismo")
    lines.append("-- order_index, a propósito, para no sembrar el doble).")
    lines.append("--")
    lines.append("-- Decisiones de conversión (ver scripts/import_rol_hoy.py):")
    lines.append("-- - departure_time es NOT NULL: sin TURNO en la hoja, el TURNO")
    lines.append("--   es la primera hora del renglón (Cuautepec 40, 65, 23, 7, 16;")
    lines.append("--   Rincones 36, 21). Sin ninguna hora (38, 61, 34, 74, 32),")
    lines.append("--   TURNO '06:00' y la nota del renglón lo explica.")
    lines.append("-- - Horas 12 h -> 24 h por secuencia dentro del renglón")
    lines.append("--   (después de las 12:58, '2:00' es 14:00).")
    lines.append("-- - '10:00 (20)' -> hora 10:00 + nota '(20)'; rangos")
    lines.append("--   '6:15-7:56' y '6:15-756' -> nota de la vuelta tal cual.")
    lines.append("-- - Renglón con estado en el TURNO -> todas sus vueltas en")
    lines.append("--   ese estado (7 en Cuautepec/Pedregal, 8 en Rincones).")
    lines.append("-- - Celdas vacías -> la vuelta NO se crea; la app la muestra")
    lines.append("--   vacía y se llena durante el día.")
    lines.append("-- - Jaltepec: 5 pares HORARIO/UNIDAD aplanados en orden")
    lines.append("--   cronológico; 'SD' -> mark='SD'; unidad vacía -> null.")
    lines.append("-- - 'ROL PARA RINCONES' no se importa (sustituciones); sus")
    lines.append("--   notas al pie van al rol de RINCONES.")
    lines.append("")

    def route_sub(name):
        return (
            "(select id from public.checador_routes "
            f"where user_id = :'owner_id' and name = '{name}')"
        )

    def role_sub(name):
        return (
            "(select id from public.checador_roles "
            f"where user_id = :'owner_id' and route_id = {route_sub(name)} "
            f"and work_date = '{WORK_DATE}')"
        )

    def unit_sub(unit):
        if unit is None:
            return "null"
        return (
            "(select id from public.checador_units "
            f"where user_id = :'owner_id' and unit_number = {sql_str(unit)})"
        )

    # 1. Unidades (upsert por (user_id, unit_number)).
    lines.append("-- 1. Unidades del día (las que ya existan no se duplican).")
    for u in units:
        lines.append(
            "insert into public.checador_units (user_id, unit_number) "
            f"values (:'owner_id', {sql_str(u)}) "
            "on conflict (user_id, unit_number) do nothing;"
        )
    lines.append("")

    # 2. Roles del día (uno por ruta).
    lines.append("-- 2. Roles del día 2026-12-06 (uno por ruta).")
    for name in ("CUAUTEPEC", "PEDREGAL", "RINCONES", "JALTEPEC"):
        sec = sections[name]
        notes = "\n".join(sec["margin_notes"])
        lines.append(
            "insert into public.checador_roles "
            "(user_id, route_id, work_date, notes, status) "
            f"values (:'owner_id', {route_sub(name)}, '{WORK_DATE}', "
            f"{sql_str(notes)}, 'programado') "
            "on conflict (user_id, route_id, work_date) do nothing;"
        )
    lines.append("")

    # 3. Renglones y 4. Vueltas, por ruta.
    for name in ("CUAUTEPEC", "PEDREGAL", "RINCONES", "JALTEPEC"):
        sec = sections[name]
        lines.append(f"-- 3. Renglones de {name} ({len(sec['items'])}).")
        for idx, it in enumerate(sec["items"]):
            lines.append(
                "insert into public.checador_role_items "
                "(role_id, unit_id, order_index, departure_time, "
                "driver_id, mark, note) "
                f"values ({role_sub(name)}, {unit_sub(it['unit'])}, {idx}, "
                f"{sql_str(it['turno'])}, null, {sql_str(it['mark'])}, "
                f"{sql_str(it['note'])});"
            )
        lines.append("")
        n_rounds = sum(len(it["rounds"]) for it in sec["items"])
        lines.append(f"-- 4. Vueltas de {name} ({n_rounds}).")
        for idx, it in enumerate(sec["items"]):
            item_sub = (
                "(select id from public.checador_role_items "
                f"where role_id = {role_sub(name)} and order_index = {idx})"
            )
            for rd in it["rounds"]:
                lines.append(
                    "insert into public.checador_role_rounds "
                    "(item_id, round_index, central_at, destination_at, "
                    "status, note) "
                    f"values ({item_sub}, {rd['round_index']}, "
                    f"{sql_null_or_str(rd['central_at'])}, "
                    f"{sql_null_or_str(rd['destination_at'])}, "
                    f"{sql_null_or_str(rd['status'])}, "
                    f"{sql_str(rd['note'])});"
                )
        lines.append("")

    OUT.write_text("\n".join(lines), encoding="utf-8")

    # Resumen.
    print(f"Hoja: {SHEET}  |  archivo: {XLSX.name}")
    print(f"Unidades distintas (upsert): {len(units)}")
    print(f"  {', '.join(units)}")
    total_rounds = 0
    total_status = 0
    for name in ("CUAUTEPEC", "PEDREGAL", "RINCONES", "JALTEPEC"):
        sec = sections[name]
        nr = sum(len(it["rounds"]) for it in sec["items"])
        ns = sum(
            1
            for it in sec["items"]
            for rd in it["rounds"]
            if rd["status"]
        )
        total_rounds += nr
        total_status += ns
        no_unit = sum(1 for it in sec["items"] if not it["unit"])
        print(
            f"{name}: {len(sec['items'])} renglones, {nr} vueltas, "
            f"{ns} vueltas con estado, {no_unit} sin unidad"
        )
    print(f"Total: {sum(len(s['items']) for s in sections.values())} renglones, "
          f"{total_rounds} vueltas, {total_status} con estado")
    print(f"SQL escrito en: {OUT}")
    if warnings.items:
        print(f"Avisos ({len(warnings.items)}):")
        for w in warnings.items:
            print(f"  - {w}")
    else:
        print("Avisos: ninguno")


if __name__ == "__main__":
    sys.exit(main())
