"""Conexion a la base de datos.

SQLite por defecto (un archivo en `backend/datos`), PostgreSQL cambiando
`COMPRAS_DATABASE_URL`. El modo WAL deja leer mientras el trabajador escribe
el progreso de un estudio.
"""
from __future__ import annotations

from contextlib import contextmanager

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .ajustes import DATABASE_URL

_es_sqlite = DATABASE_URL.startswith("sqlite")
motor = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False, "timeout": 30} if _es_sqlite else {},
    pool_pre_ping=True,
)

if _es_sqlite:
    @event.listens_for(motor, "connect")
    def _pragmas(conexion, _):
        cur = conexion.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()


Sesion = sessionmaker(bind=motor, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def obtener_sesion():
    """Dependencia de FastAPI."""
    s = Sesion()
    try:
        yield s
    finally:
        s.close()


@contextmanager
def sesion():
    s = Sesion()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()


def migrar_columnas() -> list[str]:
    """Agrega a tablas existentes las columnas nuevas de los modelos.

    `create_all` crea tablas pero no altera las que ya existen; para no perder
    datos de una base en uso, aqui se agregan con ALTER TABLE las que falten
    (con su valor por defecto). No borra ni cambia columnas.
    """
    from sqlalchemy import inspect, text

    agregadas: list[str] = []
    insp = inspect(motor)
    with motor.begin() as cx:
        for tabla in Base.metadata.sorted_tables:
            if not insp.has_table(tabla.name):
                continue
            existentes = {c["name"] for c in insp.get_columns(tabla.name)}
            for col in tabla.columns:
                if col.name in existentes:
                    continue
                tipo = col.type.compile(dialect=motor.dialect)
                defecto = ""
                if col.default is not None and getattr(col.default, "is_scalar", False):
                    v = col.default.arg
                    defecto = f" DEFAULT {int(v) if isinstance(v, bool) else repr(v) if isinstance(v, str) else v}"
                cx.execute(text(f'ALTER TABLE "{tabla.name}" ADD COLUMN "{col.name}" {tipo}{defecto}'))
                agregadas.append(f"{tabla.name}.{col.name}")
    return agregadas
