"""Prueba de punta a punta de la v2 contra un servidor corriendo (:8000):

    historico -> memoria, guia -> clase con materiales, conversacion con el
    profesor (ajuste + visto bueno), cotizacion autonoma, ordenes y ruta.

Uso: python scripts/prueba_v2.py [--url http://127.0.0.1:8000] [--sin-esperar]
Usa la IA y las tiendas reales: tarda unos minutos.
"""
from __future__ import annotations

import argparse
import pathlib
import sys
import time

import httpx

EJEMPLOS = pathlib.Path(__file__).parent / "ejemplos"
CLAVE = "Uparsistem2026*"


class Cliente:
    def __init__(self, url: str, email: str):
        self.h = httpx.Client(base_url=url, timeout=600)
        r = self.h.post("/api/auth/login", json={"email": email, "clave": CLAVE})
        r.raise_for_status()
        self.h.headers["Authorization"] = f"Bearer {r.json()['token']}"

    def __getattr__(self, metodo):
        def llamar(ruta, **kw):
            r = getattr(self.h, metodo)(ruta, **kw)
            if r.status_code >= 400:
                print(f"  ✗ {metodo.upper()} {ruta} -> {r.status_code}: {r.text[:500]}")
                r.raise_for_status()
            return r.json()
        return llamar


def paso(t: str) -> None:
    print(f"\n== {t}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8000")
    ap.add_argument("--sin-esperar", action="store_true")
    a = ap.parse_args()

    fin = Cliente(a.url, "financiera@uparsistem.edu.co")
    doc = Cliente(a.url, "docente@uparsistem.edu.co")

    paso("1. Histórico de compras -> memoria")
    with open(EJEMPLOS / "Historico_compras_ejemplo.xlsx", "rb") as f:
        r = fin.post("/api/memoria/importar", files={"archivos": ("Historico_compras_ejemplo.xlsx", f)})
    print(" ", r["informes"])
    s = fin.get("/api/memoria/consultar", params={"descripcion": "Refrigerante para radiador verde (galón)"})
    print("  ¿Dónde compro refrigerante? ->", (s["sugerencia"] or {}).get("proveedor_nombre"))

    paso("2. Guía de clase -> clase con materiales")
    docente = next(d for d in fin.get("/api/docentes") if d["email"].startswith("docente@"))
    with open(EJEMPLOS / "Guia_refrigeracion_mecanica_automotriz.pdf", "rb") as f:
        r = fin.post("/api/clases/desde-guia", files={"archivo": ("Guia_refrigeracion.pdf", f)},
                     data={"programa": "Mecánica automotriz", "profesor_id": str(docente["id"])})
    clase = r["clase"]
    print(f"  Clase: {clase['nombre']} ({clase['programa']}) — {r['informe']}")
    for m in clase["materiales"]:
        print(f"   {'✓' if m['activo'] else '·'} {m['descripcion']}: {m['por_estudiante']} {m['unidad']}/estudiante")

    paso("3. Abrir el semestre con 24 estudiantes -> el agente le escribe al profe")
    curso = fin.post(f"/api/clases/{clase['id']}/cursos", json={"estudiantes": 24})
    print("  AGENTE:", curso["mensajes"][-1]["texto"].replace("\n", "\n         "))

    paso("4. El profe ajusta")
    curso = doc.post(f"/api/cursos/{curso['id']}/mensajes",
                     json={"texto": "Este semestre son 28 estudiantes. Y del refrigerante pon 2 galones más"})
    print("  AGENTE:", curso["mensajes"][-1]["texto"].replace("\n", "\n         "))

    paso("5. El profe da el visto bueno")
    curso = doc.post(f"/api/cursos/{curso['id']}/mensajes", json={"texto": "Listo, así está bien"})
    print("  AGENTE:", curso["mensajes"][-1]["texto"])
    rid = curso["requerimiento_id"]
    if not rid:
        sys.exit("  ✗ No se creó el requerimiento")

    if a.sin_esperar:
        return
    paso("6. El agente cotiza y genera las órdenes solo")
    ultimo = ""
    while True:
        req = fin.get(f"/api/requerimientos/{rid}")
        e = req.get("estudio") or {}
        linea = f"  {req['estado']} {e.get('progreso', 0):.0f}% {e.get('paso', '')[:90]}"
        if linea != ultimo:
            print(linea)
            ultimo = linea
        if req["estado"] in ("en_aprobacion", "estudio_listo", "cancelado") and e.get("estado") != "en_proceso":
            time.sleep(3)
            req = fin.get(f"/api/requerimientos/{rid}")
            if req["estado"] != "estudio_listo" or not req["ordenes"]:
                break
        time.sleep(5)
    print(f"  Estado final: {req['estado_texto']}")
    for i in req["items"]:
        mem = (i.get("memoria") or {}).get("proveedor_nombre")
        sel = i.get("seleccion") or {}
        print(f"   - {i['cantidad']:g} {i['unidad']} {i['descripcion'][:50]} | memoria: {mem or '—'} | "
              f"elegido: {sel.get('tienda', '—')} ${sel.get('precio') or 0:,.0f}")
    for o in req["ordenes"]:
        print(f"   OC {o['numero']} {o['proveedor_nombre']}: ${o['total_pagar']:,.0f} ({o['estado_texto']})")

    paso("7. Ruta de compra")
    print(fin.get(f"/api/requerimientos/{rid}/ruta")["texto"])


if __name__ == "__main__":
    main()
