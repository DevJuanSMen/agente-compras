# Agente de Compras UPARSISTEM — v2

Agente **autónomo** de compras. Lee las guías de cada clase, calcula los materiales por estudiante,
**conversa con el profesor** para confirmarlos, sabe **dónde se compra cada cosa** (memoria de compras
anteriores), cotiza en la web con esa referencia, genera las **órdenes de compra** y arma la **ruta de compra**
("vaya a este sitio por esto y a este otro por aquello"). Las personas solo piden y aprueban.

```
Guía de la clase (Q10 o subida) ──► materiales por estudiante (receta de la clase)
        │  semestre: N estudiantes
        ▼
Chat con el profesor ──► "son 28, pon 2 galones más" ──► recalcula ──► "ok" ──► requerimiento
                                                                              │
Solicitante (fuera de clases, o sube un PDF/Excel) ──────────────────────────►│
                                                                              ▼
Memoria (histórico + órdenes aprobadas) ──► Estudio de mercado ──► el agente elige y genera las OC
                                                                              │
                                  Financiera aprueba ◄────────────────────────┘
                                         │
                                         ▼
                 Ruta de compra (PDF / texto para WhatsApp) ──► quien compra
```

## Roles

| Rol | Hace |
|---|---|
| Solicitante / docente | Pide compras fuera de clases (formulario o subiendo el documento) y conversa con el agente sobre sus clases |
| Financiera | Aprueba el dinero (órdenes), ayuda al agente cuando no encuentra algo, registra pago y recepción, administra clases y memoria |
| Admin | Usuarios y configuración |

## Lo nuevo de la v2

- **Clases** (`/clases`): se crean subiendo la guía (PDF, también escaneado, Word o Excel) mientras no hay acceso a Q10.
  La IA extrae los materiales y los expresa por estudiante; herramientas y equipos reutilizables quedan sin comprar.
- **Conversación con el profesor**: chat dentro de la app (WhatsApp con Kapso queda preparado en `backend/app/canales.py`).
  Entiende ajustes en lenguaje natural; los números los calcula el código. Lo que aprueba el profesor se vuelve la
  referencia del semestre siguiente (solo cambia la cantidad según los estudiantes).
- **Memoria del agente** (`/memoria`): se carga el histórico de compras (Excel/CSV por columnas, u órdenes y facturas en PDF)
  y cada orden aprobada se suma sola. Al cotizar, el agente va primero al proveedor habitual y solo cambia si otra
  opción verificada es más barata por más del umbral (15 % por defecto). Proveedores locales sin tienda en línea
  entran con el precio de la última compra (marcado para confirmar).
- **Autonomía**: al terminar el estudio, el agente elige lo recomendado y genera las órdenes. Si algo no se puede
  comprar, se detiene y le pide ayuda a financiera.
- **Ruta de compra** por requerimiento: paradas por proveedor, en línea o presencial, con PDF y texto para WhatsApp.
- **Requerimiento desde documento**: se sube el formato, una lista o una cotización y el agente llena el formulario.

## Pendiente

- **Q10**: falta el acceso (próxima reunión). Las clases ya tienen `codigo_q10` y las guías `origen`.
- **WhatsApp (Kapso)**: falta confirmar el número. El primer mensaje al profesor debe ser una plantilla aprobada por Meta.
- **Histórico real** de compras de UPARSISTEM para entrenar la memoria (los de `scripts/ejemplos` son ficticios).
- Siigo, tarifas de retención con contabilidad, SMTP/PostgreSQL para producción.

## Arranque

```bash
pip install -r requirements.txt
python -m playwright install chromium      # navegador real para verificar precios
copy .env.example .env                      # poner al menos GEMINI_API_KEY
iniciar.bat                                 # compila la interfaz (1a vez) y abre http://localhost:8000
```

Equivalente manual: `cd frontend && npm install && npm run build`, luego desde la raíz
`python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000`.
Para desarrollar la interfaz con recarga en caliente: uvicorn en :8000 y `npm run dev` en `frontend/` (:5173).

**Cuentas iniciales** (clave `Uparsistem2026*`, se exige cambiarla en el primer ingreso):
`admin@`, `docente@`, `financiera@uparsistem.edu.co`.
El administrador crea los usuarios reales (Usuarios → Nuevo) y desactiva los de prueba.

## Precisión de precios — cómo se evita "en la tienda vale otra cosa"

1. **El precio nunca lo escribe la IA.** Sale del catálogo o índice de búsqueda de la propia tienda,
   o del marcado `schema.org` de la ficha de producto. La IA solo entiende el pedido, decide qué
   productos corresponden y redacta el resumen; los números los calcula el código.
2. **Verificación en la tienda** de las mejores opciones y las más baratas de cada ítem, por un camino
   distinto al de la búsqueda: el **simulador de carrito** en tiendas VTEX (lo que cobraría la caja, con
   promociones y límite de unidades por pedido) o la ficha de producto que ve el cliente.
3. **Re-verificación al generar la orden** (si un precio cambió, compras lo ve y confirma; si está
   agotado o la tienda no permite la cantidad pedida, se bloquea) y **otra vez al aprobar el pago** si
   el precio tiene más de 24 h (configurable).
4. **Precio por unidad normalizado**: "Lapiceros x10" se compara por lapicero y se calcula cuántos
   paquetes comprar. Precios atípicos, stock insuficiente, precios con tarjeta propia (CMR) y vendedores
   terceros de marketplace quedan marcados.
5. Las opciones que solo tienen el precio del buscador se muestran como referencia **no elegible**.

Fuentes comprobadas: Éxito, Carulla, Olímpica, Panamericana, Easy, Jumbo, Metro, Pepe Ganga (VTEX),
Alkosto, Ktronix, Alkomprar (índice de búsqueda), Falabella, Homecenter, Papelería Tauro (WooCommerce), más búsqueda abierta en
internet. Para un sitio que escriba el usuario se autodetecta VTEX / WooCommerce / Shopify y, si no,
se lee la página (con navegador real si arma el precio con JavaScript). **MercadoLibre** bloquea el
acceso automático: sus resultados son referencia hasta configurar `ML_ACCESS_TOKEN` de su API oficial.
Los proveedores locales sin tienda en línea entran por **cotización formal** (con el texto de solicitud
de cotización listo para enviar por correo).

La recomendación es la mejor relación precio/calidad: `peso × (precio unitario mínimo / precio
unitario) + (1 − peso) × calidad`, donde calidad combina corresponder exactamente a lo pedido,
calificación con promedio bayesiano (4,8 con 3 reseñas no le gana a 4,6 con 400) y confiabilidad de
la fuente. El peso (60 % precio por defecto) se ajusta en Configuración.

## Documentos

| Documento | Formato |
|---|---|
| Requerimiento | Excel con la estructura de `REQUERIMIENTOS UPARSISTEM SAS 2026.xlsx` |
| Estudio de mercado | PDF por ítem: recomendada, rango, mediana, opciones con enlace y verificación |
| Cuadro comparativo | Excel con la estructura de `Cuadro Comparativo de Cotizaciones.xlsx` (3 cotizaciones + elegido + firmas) |
| Orden de compra | PDF idéntico a `FORMATO ORDEN DE COMPRA.pdf` + anexo de soporte de cada precio |
| Factura | PDF por cada orden aprobada (y se asocia la factura electrónica real del proveedor) |

Aritmética de la orden comprobada contra la OC-1-3621 del formato: total bruto 2.627.200,
retefuente 2,5 % = 65.680, ReteICA 10 ‰ = 26.272, total a pagar 2.535.248.

## Pruebas

```bash
python scripts/crear_ejemplos.py      # guía de clase y histórico de compras de EJEMPLO (ficticios)
python scripts/prueba_v2.py           # con el servidor corriendo: histórico -> clase -> chat -> cotización -> ruta
python scripts/prueba_tiendas.py      # pruebas sin red del módulo de búsqueda
```

## Estructura

```
agente_compras/          cerebro (Python)
  mercado/               motor v1.0: fuentes.py (adaptadores por tienda), estudio.py (orquestador),
                         precio_pagina.py, navegador.py (Playwright), prompts.py, modelos.py
  llm.py                 cadena de modelos con respaldo (Gemini → Groq → NVIDIA)
  proveedor_*.py         clientes de cada proveedor de IA
backend/app/             API FastAPI: modelos (SQLAlchemy), flujo.py (reglas del flujograma),
                         trabajador.py (cola de estudios en BD), documentos/ (PDF y Excel), routers/
backend/datos/           base de datos SQLite y archivos subidos (no versionar; respaldar)
frontend/                React + TypeScript + Tailwind (Vite)
recursos/                formatos entregados por UPARSISTEM (se importa el listado de proveedores)
legacy/                  demo anterior (Streamlit) y sus corridas
```
