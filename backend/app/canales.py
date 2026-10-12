"""Canales por donde el agente le habla al profesor.

Hoy: chat dentro de la aplicacion (el mensaje queda en la base y la interfaz
lo muestra). Despues: WhatsApp con Kapso. El primer mensaje a un profesor
por WhatsApp tiene que ser una plantilla aprobada por Meta; las respuestas
dentro de las 24 h siguientes pueden ser texto libre. El webhook de Kapso
llamara a `conversacion.responder(..., canal="whatsapp")`.
"""
from __future__ import annotations

import logging

from sqlalchemy.orm import Session

log = logging.getLogger("compras.canales")


def enviar(db: Session, curso, mensaje) -> None:
    if curso.canal == "web":
        return  # la interfaz lo lee de la base
    if curso.canal == "whatsapp":
        # Pendiente: Kapso (cuando UPARSISTEM confirme el numero).
        log.info("WhatsApp aun no configurado; mensaje %s queda solo en la app", mensaje.id)
