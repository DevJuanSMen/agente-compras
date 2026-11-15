#!/bin/sh
# Arranque en el contenedor. La base vive en el volumen (COMPRAS_DIR_DATOS).
# La primera vez el volumen esta vacio: se copia la base inicial que viene en la imagen.
set -e
DATOS="${COMPRAS_DIR_DATOS:-/data}"
mkdir -p "$DATOS"
if [ ! -f "$DATOS/compras.db" ] && [ -f despliegue/datos_iniciales/compras.db ]; then
  echo "Volumen vacio: copiando la base inicial"
  cp -r despliegue/datos_iniciales/. "$DATOS/"
fi
# Limpieza de datos de prueba: corre UNA vez por cada valor de COMPRAS_LIMPIAR_DATOS.
if [ -n "$COMPRAS_LIMPIAR_DATOS" ] && [ ! -f "$DATOS/.limpieza_$COMPRAS_LIMPIAR_DATOS" ]; then
  echo "Limpiando datos de prueba ($COMPRAS_LIMPIAR_DATOS)"
  cp "$DATOS/compras.db" "$DATOS/compras.antes_limpieza_$COMPRAS_LIMPIAR_DATOS.db"
  python despliegue/limpiar_datos.py "$DATOS/compras.db" "$DATOS/archivos"
  touch "$DATOS/.limpieza_$COMPRAS_LIMPIAR_DATOS"
fi
exec python -m uvicorn backend.app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips="*"
