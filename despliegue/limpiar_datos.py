"""Borra los datos de prueba de una base en uso y la deja lista para empezar.

Se CONSERVAN: usuarios (con sus claves), proveedores reales, documentos de
proveedores y la configuracion (salvo los consecutivos, que vuelven a empezar).
Se BORRAN: requerimientos, estudios, ordenes, facturas, clases, conversaciones,
memoria de compras, notificaciones, eventos, cotizaciones y los proveedores de
prueba (nombre con "(prueba").

Uso: python despliegue/limpiar_datos.py RUTA/compras.db [RUTA/archivos]
En Railway lo llama arrancar.sh una sola vez cuando COMPRAS_LIMPIAR_DATOS tiene
un valor nuevo.
"""
from __future__ import annotations

import json
import pathlib
import shutil
import sqlite3
import sys

TABLAS = [
    "notas_ruta", "solicitudes_cotizacion", "cotizaciones_manuales", "lineas_orden", "facturas", "ordenes",
    "estudios", "items_requerimiento", "mensajes", "cursos", "materiales_clase", "guias", "clases",
    "requerimientos", "memoria_compras", "notificaciones", "eventos",
]
CONSECUTIVOS = {"requerimiento_siguiente": 1, "orden_siguiente": 3622, "factura_siguiente": 1}


def limpiar(ruta_db: pathlib.Path, dir_archivos: pathlib.Path | None) -> None:
    c = sqlite3.connect(ruta_db)
    existentes = {r[0] for r in c.execute("select name from sqlite_master where type='table'")}
    for t in TABLAS:
        if t in existentes:
            n = c.execute(f'delete from "{t}"').rowcount
            print(f"  {t}: {n} borrados")
    pruebas = c.execute("select id, nombre from proveedores where nombre like '%(prueba%'").fetchall()
    for pid, nombre in pruebas:
        c.execute("delete from anotaciones_proveedor where proveedor_id = ?", (pid,))
        c.execute("delete from proveedores where id = ?", (pid,))
        print(f"  proveedor de prueba borrado: {nombre}")
    fila = c.execute("select valor from configuracion where clave = 'consecutivos'").fetchone()
    if fila:
        cons = json.loads(fila[0])
        cons.update(CONSECUTIVOS)
        c.execute("update configuracion set valor = ? where clave = 'consecutivos'", (json.dumps(cons),))
        print("  consecutivos reiniciados:", CONSECUTIVOS)
    c.execute("delete from sqlite_sequence where name in (%s)" % ",".join("?" * len(TABLAS)), TABLAS) \
        if "sqlite_sequence" in existentes else None
    c.commit()
    c.execute("vacuum")
    c.close()
    if dir_archivos and dir_archivos.exists():
        for d in dir_archivos.iterdir():
            if d.name != "proveedores":  # RUT y certificados bancarios se quedan
                shutil.rmtree(d) if d.is_dir() else d.unlink()
                print(f"  archivos/{d.name} borrado")


if __name__ == "__main__":
    limpiar(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None)
