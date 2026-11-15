"""Tabla de casos de la conversion de presentaciones. Sin red ni base de datos.
Uso: python scripts/prueba_presentaciones.py"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from agente_compras.mercado.presentaciones import convertir, unidades_sin_ia  # noqa: E402

NC = "no comparable"
# (unidad pedida, descripcion del pedido, titulo de la tienda, esperado). None = decide la IA.
CASOS = [
    # Pedido por kilo: los casos reales que fallaban
    ("KG", "Cebolla cabezona", "Cebolla Cabezona X 1000 G", 1),
    ("KG", "Cebolla larga", "Cebolla Larga 500 Gr", .5),
    ("KG", "Cebolla cabezona", "4 x Cebolla Blanca o Cabezona", NC),
    ("KG", "Cebolla cabezona", "Cebolla cabezona 1 und", NC),
    ("KG", "Cebolla", "Pasta de cebolla Delika cabezona roja (110  gr)", .11),
    ("KG", "Bayetilla", "Bayetilla blanca x kg", 1),
    ("KG", "Bayetilla", "Bayetilla roja 60x40 cm", NC),
    ("KG", "Arroz", "Arroz Diana x 5 kg", 5),
    ("KG", "Arroz", "Arroz 500 gr x 6", 3),
    ("KG", "Arroz", "Arroz Roa 1.000 g", 1),
    ("KG", "Azucar", "Azucar 2,5 kg", 2.5),
    ("KG", "Papa", "Papa pastusa libra", .4536),
    ("KG", "Papa", "Papa media libra", .2268),
    ("KG", "Papel", "Papel bond 75 g/m2 resma", NC),
    ("KG", "Cebolla", "Cebolla Blanca para Encurtido Malla kg", 1),
    ("KG", "Bayetilla", "Bayetilla Blanca Fileteada 50*70cm Mayorista (10 Docenas)", NC),
    # Otras medidas
    ("GALÓN", "Refrigerante", "Refrigerante Radiador Qualitor Verde 1gl Ref. 108", 1),
    ("LITRO", "Alcohol", "Alcohol Isopropilico 4 Ltrs", 4),
    ("LITRO", "Aceite", "Aceite Premier 3000 ml", 3),
    ("LITRO", "Agua", "Agua 6 x 500 ml", 3),
    ("LITRO", "Agua", "Pack x 6 agua 330 ml", 1.98),
    ("LITRO", "Limpiador", "Limpiador x 3.785 ml", 3.785),
    ("GALÓN", "Pintura", "Pintura vinilo galon blanco", 1),
    ("GALÓN", "Pintura", "Pintura cuñete", 5),
    ("GALÓN", "Pintura", "Pintura cuarto de galon", .25),
    ("GALÓN", "Refrigerante", "Refrigerante 946 ml", .25),
    ("GALÓN", "Pintura", "Pintura 3,785 L", 1),
    ("METRO", "Cable", "Cable 12 AWG x 100 m", 100),
    ("METRO", "Plastico", "Plastico 2 m x 50 m", 50),
    ("METRO", "Cinta", "Cinta 3M aislante", NC),
    ("METRO", "Cinta", "Cinta 3M 20 m", 20),
    ("METRO", "Tela", "Tela 50 cm", .5),
    # Por pares: los guantes
    ("PAR", "Guantes", "Guantes de nitrilo caja x 100 und", 50),
    ("PAR", "Guantes", "Guantes latex par talla M", 1),
    ("PAR", "Guantes", "Guantes x 12 pares", 12),
    ("PAR", "Guantes", "Guantes x 100", 50),
    ("PAR", "Guantes", "Guantes de carnaza", None),
    # Por unidad
    ("UND", "Lapicero", "Lapiceros x 10 unidades", 10),
    ("UND", "Lapicero", "Lapicero negro caja 12", 12),
    ("UND", "Detergente", "Detergente x 3 kg", None),
    ("UND", "Detergente 1 kg", "Detergente x 3 kg", 3),
    ("UND", "Detergente 1 kg", "Detergente 500 g", .5),
    ("UND", "Aceite motor 1 L", "Aceite motor 946 ml", .946),
    ("UND", "Agua 500 ml", "Agua 6 x 500 ml", 6),
    ("UND", "Impresora", "Impresora HP X 200", None),
    ("UND", "Cable", "Cable 2 x 12 duplex", None),
    ("UND", "Tornillo", "Tornillo 6 x 1 pulg", None),
    ("UND", "Pila", "Pilas AA pague 2 lleve 3", 3),
    ("UND", "Papel higienico", "Papel higienico x 12 rollos", 12),
    ("UND", "Huevo", "Huevos docena", 12),
    ("UND", "Cebolla", "4 x Cebolla Blanca o Cabezona", 4),
    ("UND", "Memoria", "Memoria USB 64 GB", None),
    ("UND", "Bayetilla", "Bayetilla Blanca Fileteada 50*70cm Mayorista (10 Docenas)", 120),
    ("UND", "Lapiz negro", "LAPIZ NEGRO MIRADO NO2 DISPLAY X 12", 12),
    ("UND", "Lapiz negro", "LAPIZ NEGRO NORMA NO2 HEXAGONAL (CAJA X 12 UND)", 12),
    ("UND", "Boligrafo", "BOLÍGRAFO MINK 330 1.0MM MARFIL X UND", None),
    ("UND", "Cuaderno", "CUADERNO CUADRICULADO SURTIDO FAMA (NUMERO DE HOJAS: 100HOJAS)", None),
    ("UND", "Cuaderno", "CUADERNO COSIDO ECO LATIN SURT 100 - 2 X 90", None),
    ("UND", "Marcador", "MARCADOR PERMANENTE SHARPIE TANK PAQ X2", 2),
    ("METRO", "Boligrafo", "BOLÍGRAFO 062M/R FABER-CASTELL X UND", NC),
    # Contenedores
    ("RESMA", "Papel carta", "Resma papel 500 hojas", None),
    ("RESMA", "Papel carta 500 hojas", "Resma papel 500 hojas 75 g/m2", 1),
    ("RESMA", "Papel carta", "Caja x 10 resmas papel carta", 10),
    ("CAJA", "Guantes caja x 100", "Guantes x 50 unidades", .5),
    ("CAJA", "Guantes caja x 100", "Guantes caja x 100", 1),
    ("CAJA", "Guantes", "Guantes caja x 100", None),
    ("CAJA", "Guantes", "Guantes 2 cajas", 2),
    ("ROLLO", "Papel", "Papel x 4 rollos", 4),
    ("PAQ", "Servilletas", "Servilletas x 100", None),
    ("SERVICIO", "Mantenimiento", "Mantenimiento x 2", None),
]

fallas = 0
for unidad, pedido, titulo, esperado in CASOS:
    c = convertir(unidad, pedido, titulo)
    obtenido = NC if not c.comparable else c.unidades
    bien = obtenido == esperado if (esperado is None or esperado == NC or obtenido in (None, NC)) \
        else abs(obtenido - esperado) < .01
    if not bien:
        fallas += 1
        print(f"FALLA [{unidad}] {pedido!r} / {titulo!r}: esperaba {esperado}, dio {obtenido}")

c = convertir("KG", "Cebolla", "Cebolla cabezona", "1 kg")
if c.unidades != 1:
    fallas += 1
    print("FALLA: medida que informa la tienda", c)
for titulo, esperado in [("Lapiceros x 10", 10), ("Detergente x 3 kg", 1), ("Tubo 2 x 12", 1), ("Lapicero negro", 1)]:
    if unidades_sin_ia(titulo) != esperado:
        fallas += 1
        print(f"FALLA sin IA: {titulo} dio {unidades_sin_ia(titulo)}")
print(f"{len(CASOS) + 5} casos, {fallas} fallas")
sys.exit(1 if fallas else 0)
