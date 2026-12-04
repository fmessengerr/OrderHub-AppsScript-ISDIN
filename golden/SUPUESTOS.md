# Supuestos del golden set (dueño: R3)

Los CSV de `golden/esperados/` los genera `herramientas/golden_independiente.py`, que **no usa código de
`orderhub/`**. Cada decisión de negocio que ISDIN no ha confirmado está aquí, con la pregunta que la
resuelve (`docs/analisis/01_AUDITORIA_DOCUMENTACION.md` §14). Si ISDIN responde distinto:

1. cambiar el valor en `CASOS` del script (y en el contrato YAML de R2),
2. regenerar: `python herramientas/golden_independiente.py`,
3. anotar la respuesta aquí y en `docs/pitch/respuestas_isdin.md`.

Comprobar que los esperados versionados siguen al día: `python herramientas/golden_independiente.py --comprobar`.

## Respuestas de ISDIN (04/11/2026) — criterio oficial

ISDIN respondió las preguntas pendientes. Lo que antes era supuesto ahora es regla (implementado en el motor, en
el generador independiente y en los tests):

| Q | Respuesta de ISDIN | Cómo queda |
|---|---|---|
| Q1 | Cantidad 0 explícita en la OC: **mantenerla con 0** (como EJEMPLO_SOCOFAR), con advertencia; no eliminarla en silencio | Va al CSV con 0 y aviso V07 (INFO). `excluir_cantidad_cero` queda solo como opción explícita |
| Q2 | Solicitante de clientes nuevos = **Id_origen** de Destinatarios (los 9000000X eran del sandbox) | Ya era así (contratos y Studio) |
| Q3 | Destino que no cruza: si el cliente tiene **un único destino**, usarlo; si hay varios y no se puede decidir, **revisión/selección manual** | Único → R06 (INFO). Varios (Salcobrand) → R05 (REVISAR) y selector de destino en Exportar |
| Q4 | Paris: **ni Fecha Vigencia ni Fecha Vto.**; sin fecha explícita, la completa el usuario | Contrato de Paris sin fecha; se pide en Exportar |
| Q5 | Sin fecha de entrega: Facturación la elige; **no hay regla «OC + X días»** | Ya era así |
| Q6 | Sin nº de OC: usar la referencia del origen/portal; si no hay, el usuario la ingresa; **no inventar** | Ya era así (Mediven, Mercado Libre) |
| Q7 | Material del CSV = el del **maestro vía EAN/código cliente**; si la OC informa otro, solo advertencia | El material impreso ya no genera conflicto si EAN/código cruzan: R01 (INFO). GlobalPharma línea 16 va al CSV |
| Q8 | Producto que no está en el maestro: **a revisión**, no inventar | Ya era así (SIN_CRUCE, R04) |
| Q9 | Cliente ficticio permitido para la demo del formato universal. Vigente: `Order_Hub_Maestros_Base.xlsx`; estructura del CSV en `03_DATOS/00_Estructura output CSV's` | El CSV coincide con esa estructura (16 posiciones) |

## Supuestos generales

| # | Supuesto | Pregunta | Evidencia / motivo |
|---|---|---|---|
| S1 | Solo van al CSV las líneas cuyas llaves apuntan a **un único material** del maestro. Sin cruce o con EAN y código cliente en desacuerdo → fuera, marcadas para revisión. | Q7 ✅ | Regla del challenge: nunca inventar un material. El caso ejecuta el CSV **sin** decisiones humanas. |
| S2 | Manda el EAN / código cliente; el material impreso solo decide si nada más cruza. Si difiere del maestro (aunque exista y sea otro producto) → advertencia R01, no conflicto. | Q7 ✅ | Confirmado por ISDIN el 04/11. Afecta a GlobalPharma línea 16 (690030725 impreso, EAN → 690028286). |
| S3 | Las líneas con **cantidad 0** van al CSV con 0 y advertencia. | Q1 ✅ | Confirmado por ISDIN (como EJEMPLO_SOCOFAR). Los formatos de esta tanda no tienen ceros; Cruz Verde sí. |
| S4 | **Solicitante y destino** = hoja `Destinatarios` del maestro; si el cliente tiene un único destino, ese. | Q3 ✅ | Confirmado por ISDIN. Salcobrand (varios destinos) se decide en la app. |
| S5 | **Cantidades en unidades**, tal como vienen en la OC. | Q6 | Paris: "Solicitado" es múltiplo del Innerpack en 60/60 líneas. Ripley: "Unidades por CasePack" = 1 en 12/12. |
| S6 | **Fecha preferente** = la fecha de entrega/recepción de la OC; si no hay, la más cercana a ella (ver tabla). En la app el usuario puede cambiarla. | Q4 | Falabella usa "Fecha inicio recepción" (esperado ya validado). |
| S7 | Un archivo con **varias OC** (Preunic) se separa por número de OC, en orden de aparición; cada OC empieza un pedido nuevo y el contador sigue correlativo en el archivo. Dentro de cada OC, las líneas van en el orden del archivo. | — | Mismo comportamiento que los CSV históricos que agrupan varias OC (p. ej. `SOCOFAR_Pedidos_15814409_15809647.csv`). |

## Por caso

| Caso | Solicitante → destino (S4) | Fecha preferente (S6) | Llaves usadas | Líneas | Al CSV | A revisar | Pedidos |
|---|---|---|---|---|---|---|---|
| `falabella_40990863` | 11040884 → 31125455 | Fecha inicio recepción · 22.09.2026 | UPC, SKU (COD FB), Modelo (impreso) | 12 | 12 (4.584 u.) | 0 | 1 |
| `paris_550975` | 11023266 → 31125457 | La ingresa el usuario (Q4 ✅) · 22.10.2026 | eanproveed1-3, SKU Paris (COD PARIS), Cód. Prod. Prov. | 60 | 49 (4.000 u.) | 11 sin cruce | 4 |
| `ripley_2325262` | 11056263 → 31125456 | Fecha Entrega · 28.10.2026 | UPC, Cod Art Ripley (COD RIPLEY), Cod Art Proveedor | 12 | 10 (768 u.) | 2 sin cruce | 1 |
| `globalpharma_23142` | 11058157 → 11058157 | La ingresa el usuario · 10.09.2026 | Ean13, Cód. Int. (impreso) | 63 | 54 (2.802 u.) | 9 sin cruce (línea 16 va con aviso R01) | 5 |
| `preunic_8774871_8774872` | 11088056 → 31126347 | fecha_esperada_recepcion_oc · 28.09.2026 | id_producto (COD PREUNIC) | 29 (20 + 9) | 27 (408 + 912 u.) | 2 sin cruce (líneas 6 y 27) | 3 (2 + 1) |
| `dermotienda_OCDT-2026-00192` | 11084250 → 31125350 | **Fecha** de la OC · 14.09.2026 ⚠️ | EAN, Código Interno (= EAN) | 79 | 71 (3.033 u.) | 8 sin cruce | 6 |

⚠️ = supuesto más débil, preguntar a ISDIN primero.
- **Paris** no trae fecha de entrega explícita (tiene Vigencia 22.10, Vto. 05.11 y Emitida 22.10). ISDIN (Q4): no
  tomar ninguna; el usuario la completa. El caso golden simula esa respuesta con `fecha_preferente: 2026-10-22`.
- **GlobalPharma** solo trae la fecha de la OC (10.09.2026, ya pasada). El contrato la pide al usuario
  (`pedir_al_usuario: [fecha_entrega]`); el caso golden simula esa respuesta con `fecha_preferente: 2026-09-10`,
  igual que los casos históricos de Cruz Verde.
- **DermoTienda**: igual que GlobalPharma. Solo trae la fecha de la OC («Fecha:» sobre la tabla, 14.09.2026);
  el contrato pide la fecha de entrega al usuario y el caso golden la simula con `fecha_preferente: 2026-09-14`.
- **Preunic**: `id_producto` es a la vez COD PREUNIC y COD SB; se verificó que ambas listas del maestro dan el
  mismo material en las 29 líneas, así que basta con la lista PREUNIC.

## Casos negativos (lo que nunca debe llegar a SAP)

| Caso | Qué se prueba | Debe pasar | Pregunta |
|---|---|---|---|
| `negativo_paris_550975_reprocesada` | Reprocesar una OC ya cargada (se simula con `ya_registradas`) | Bloqueada por V02, sin CSV | — |
| `negativo_mediven_sin_numero_oc` | El archivo no trae nº de OC | Bloqueada por V01 hasta que el usuario lo ingrese; 10 líneas sin cruce | Q5 |
| `negativo_mercadolibre_sin_numero_oc` | Confirmación de envío sin nº de OC | Bloqueada por V01, aviso V15; 4 líneas sin cruce | Q5 |
| `negativo_dbs_64193_packing_list` | Packing list en vez de OC | Aviso V15 sin bloquear; 2 líneas sin cruce | Q5 |
| `ahumada_nuevo_82266665_sin_cruce` | Códigos que no están en el maestro | 2/2 sin cruce, con motivo R04, sin inventar material | Q7 |

DBS 64193 parece un packing list (columnas de bulto, lote y vencimiento) y Mercado Libre es una confirmación de envío:
sus contratos declaran `reglas.documento_dudoso` y V15 avisa sin bloquear. Casos: `negativo_dbs_64193_packing_list` y
`negativo_mercadolibre_sin_numero_oc` (motivo V15). Si ISDIN responde que sí son OC (Q5), se borra la regla.

El golden se ejecuta siempre con un **registro temporal y vacío** (`golden.ejecutar_todos`): lo que se haya
confirmado o "recordado" en la demo no cambia el resultado, y nunca escribe en `salidas/` ni en Google.

## Decisiones del motor (resolvedor y validador)

No cambian ningún CSV esperado; cambian lo que ve Facturación en la revisión. Medidas con las OC del paquete.

| # | Decisión | Pregunta | Evidencia / motivo |
|---|---|---|---|
| D1 | **Sugerencias** para líneas sin cruce: parecido de descripción ≥ 80 % **y** la misma presentación (ML/G) cuando ambos textos la indican. Son solo sugerencias: las confirma una persona. | Q7, Q8 ✅ | Con ≥ 60 % (lo que decía el brief), 41 de 50 líneas sin cruce recibían sugerencia y la mayoría era otro producto (Flavo-C → Retinal; Lambdapil 400 ML → 200 ML). Ahora son 10. Queda 1 dudosa: GlobalPharma línea 26 trae el nombre cortado («…MAGIC S») y se le sugiere la versión GLOW. |
| D2 | El aviso **R01** («material impreso antiguo») solo aparece si lo impreso tiene forma de material (9 o 12 dígitos). | Q7 ✅ | En Paris y Ripley la misma columna trae PRODUCT ID (1310, 2970): eran 44 y 8 avisos falsos; quedan 24 y 6. |
| D3 | **V14** compara la fecha de entrega con la **emisión de la OC** (anterior o a más de 60 días), no con hoy; solo la fecha que elige una persona se compara además con hoy. *(PR #49)* | Q4, Q5 ✅ | ISDIN: la fecha la elige Facturación y no hay regla «OC + X días»; V14 solo avisa de fechas que parecen mal escritas. Todas las OC del paquete son de sep–oct: compararlas con hoy pondría un aviso en todas y el golden dependería del día. En los 10 formatos no aparece ningún V14. |
| D4 | **V15** («no parece una OC») es configurable por contrato (`reglas.documento_dudoso`), avisa y **no bloquea**. *(PR #48)* | Q5 | DBS (packing list) y Mercado Libre (confirmación de envío). Si ISDIN dice que sí son OC, se borra la regla. |
| D5 | Un producto con **el mismo nombre pero otro EAN** que el maestro no se cruza solo: queda sin cruce, con la sugerencia. Si además el cliente imprimió un material que el maestro no tiene, el motivo R04 lo advierte: la sugerencia es **otro código** y se confirma con el cliente. | Q8 ✅ · Q13 (propuesta) | ISDIN (Q8): lo que no está en el maestro va a revisión, sin inventar. EAN 8429420369016 (Fusion Water Magic SPF50+ 50 ML) aparece en Paris, GlobalPharma y DermoTienda; Paris (línea 58) y GlobalPharma (línea 26) imprimen el material **690035488**, que no está en el maestro reducido pero sí en `EJEMPLO_SOCOFAR_Pedidos.xlsx`. El maestro tiene ese nombre con **otro** material (690030698): puede ser la versión anterior. Hasta que ISDIN lo confirme, aceptar la sugerencia de Paris línea 58 cargaría 690030698. |
| D6 | **Datos personales hacia una IA:** `ia.sanitizar()` quita correos (también cortados), teléfonos chilenos y con «+», RUT y cabeceras de correo, sin tocar EAN, materiales ni cantidades. Los nombres propios no se detectan: las columnas de texto libre no se envían. La demo funciona con la IA apagada. | Q10 | Comentario de Paris: 60/60 filas con correo o teléfono antes, 0 después; SKU y EAN de Paris 120/120 intactos. |

## Notas para el equipo

- **R2 (contratos):** en Paris "Cód. Prod. Prov." y en Ripley "Cod Art Proveedor (Case Pack)" mezclan
  **PRODUCT ID** (p. ej. 1310, 2970, 1510) y material. Los contratos las mapean a la vez como `product_id` y
  `material_impreso`, y con D2 eso ya no genera avisos falsos. El EAN de Paris puede estar en `eanproveed1`,
  `eanproveed2` o `eanproveed3`.
- **R4 (pitch):** Paris da **4 pedidos SAP** con las 49 líneas que cruzan solas (13 + 13 + 13 + 10), no 5.
  Llegar a 5 pedidos exigiría resolver a mano al menos 4 de las 11 líneas sin cruce.
- **Datos personales:** la columna "Comentario" de Paris trae nombre, teléfono y correo. El script no la lee.
