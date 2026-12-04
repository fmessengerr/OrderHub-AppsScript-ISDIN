# Order Hub · versión 100 % Google Apps Script

> **Configura, no programes. Revisa excepciones, no documentos.**

El mismo Order Hub Contratos de la versión Python, reescrito para que **todo corra dentro de Google**: sin servidor,
sin Cloud Run y sin instalar nada en el computador de Facturación. Google ejecuta el código en sus servidores, pegado a
la cuenta: la planilla guarda el maestro y los registros, Drive guarda las OC y los CSV, y Gmail trae los adjuntos.

**Exactitud demostrada:** los 20 casos del golden set (`golden/casos.yaml`, incluido en esta carpeta) dan el **mismo CSV byte a byte** que la
versión Python, incluidos los PDF de Cruz Verde y Ahumada, el HTML de Salcobrand y los casos con Datos logísticos.

## Qué hay aquí

```
OrderHub_AppsScript_ISDIN/
├── src/                 ← lo que se sube a Google (un proyecto de Apps Script)
│   ├── 00–13_*.js       motor puro: modelo, normalizar, contratos, maestro, lectores, detector, mapeador,
│   │                    resolvedor, validador, decisiones, CSV SAP + verificador, orquestación, modo libre
│   ├── 20_Google.js     planilla (maestro y registros), Drive (bandeja, CSV, conversión de Excel, OCR)
│   ├── 21_Gmail_Menu.js lector de Gmail y menú «Order Hub» de la planilla
│   ├── 30_WebApp.js     app web y funciones que llama la página
│   ├── *.html           interfaz (Index, Estilos, App, logos)
│   └── appsscript.json  manifiesto (zona horaria Chile, servicio avanzado Drive v3)
├── pruebas/             ← pruebas en Node, sin cuenta de Google
│   ├── golden.js        golden set completo (mismos casos y CSV esperados que Python)
│   ├── modo_libre.js    los casos del modo libre de Python (datos sintéticos, no necesita el paquete)
│   ├── simular_google.js flujo completo de la app con Sheets/Drive simulados
│   └── servidor_demo.js la app web real en http://localhost:8765 con Google simulado
├── herramientas/       contratos_a_js.js (contratos/*.yaml → src/02_Contratos.js) y copia del manifiesto
├── contratos/          los 12 contratos de cliente en YAML (fuente de src/02_Contratos.js)
└── golden/             golden set: casos.yaml + CSV esperados (los mismos de la versión Python)
```

## Cómo se reemplazó cada pieza de Python

| Python | Apps Script |
|---|---|
| `openpyxl` (Excel) | Drive convierte el Excel en una hoja de Google temporal y se lee con SpreadsheetApp. **Ahora también lee `.xls` antiguos.** |
| BeautifulSoup (HTML «falso XLS» de Salcobrand) | Lector HTML propio (`05_Lectores.js`) |
| `csv` | Lector propio con detección de separador y codificación |
| `pdfplumber` (PDF con texto) | `pdf.js` en el navegador; las líneas se arman con la **misma función** del motor (`agruparLineasPdf`) |
| OCR Apple Vision | OCR de Google Drive (PDF escaneados e imágenes) |
| Contratos YAML | Los mismos contratos en `02_Contratos.js` + los creados desde la app (pestaña «Contratos») |
| `rapidfuzz` | Implementación propia de `token_set_ratio` (mismas sugerencias) |
| Persistencia local / Google | Pestañas de la planilla con las mismas cabeceras de Order Hub + carpetas de Drive |
| Streamlit | App web de Apps Script (HtmlService) |

## Instalación (una vez, ~20 minutos)

### Opción A — con `clasp` (recomendada: sube todos los archivos de una vez)

1. Active la API de Apps Script en su cuenta: <https://script.google.com/home/usersettings> → «API de Google Apps Script» → Activada.
2. En una terminal, desde esta carpeta (`OrderHub_AppsScript_ISDIN`):
   ```bash
   npm install -g @google/clasp@2.4.2
   ```
   ```bash
   clasp login
   ```
   ```bash
   clasp create --type sheets --title "Order Hub" --rootDir src
   ```
   ```bash
   cp herramientas/appsscript.json src/appsscript.json
   ```
   ```bash
   clasp push -f
   ```
   `clasp create` crea una planilla nueva llamada «Order Hub» con el proyecto de Apps Script dentro, y `clasp push`
   sube todo el código. El `cp` es necesario: `clasp create` reemplaza el manifiesto por uno vacío (sin el servicio
   Drive ni la zona horaria de Chile). Para abrirla: `clasp open --addon` (abre la planilla) o búsquela en Drive.

### Opción B — copiar y pegar en el editor

1. Cree una planilla nueva en Google Sheets → **Extensiones → Apps Script**.
2. En **Configuración del proyecto** (engranaje) marque «Mostrar el archivo de manifiesto appsscript.json» y pegue
   el contenido de `src/appsscript.json`.
3. Por cada archivo de `src/`: botón **+** → «Secuencia de comandos» para los `.js` (escriba el nombre sin `.js`;
   el editor agrega `.gs`) o «HTML» para los `.html` (nombre sin `.html`: `Index`, `Estilos`, `App`, `Logo`,
   `LogoBlanco`). Pegue el contenido y guarde. Los nombres importan para los `.html`.
4. Si el editor no muestra «Drive API» en **Servicios**, agréguelo con **+** (versión v3, identificador `Drive`).

### Después, en los dos casos

1. **Recargue la planilla.** Aparece el menú **Order Hub**.
2. **Order Hub → Configurar por primera vez.** Google pide permisos (Sheets, Drive, Gmail, Documentos para el OCR,
   disparadores). Se crea la carpeta **Order Hub** en Drive con «1. Bandeja», «2. OC procesadas», «3. CSV para SAP» y
   «Temporal», y las pestañas de registro en la planilla.
3. Suba `Order_Hub_Maestros_Base.xlsx` a Drive (a cualquier carpeta) y use **Order Hub → Importar maestro desde un Excel
   de Drive…** pegando su enlace. Opcional: lo mismo con el archivo de Datos logísticos en «Importar Datos logísticos…».
4. **Publique la app web.** En el editor de Apps Script: **Implementar → Nueva implementación** → tipo **Aplicación web**:
   - *Ejecutar como:* **Yo** (la app usa su Drive y su planilla).
   - *Quién tiene acceso:* **Solo yo** para probar; **Cualquier usuario de [su dominio]** para el equipo de Facturación
     (en ese caso defina la propiedad `USUARIOS_PERMITIDOS`, ver abajo).
   Copie la URL que termina en `/exec`. Esa es la app. También queda en **Order Hub → Abrir Order Hub**.
5. Opcional: **Order Hub → Leer correos automáticamente (cada 15 min)**. Los correos con la etiqueta **OC** dejan sus
   adjuntos en la bandeja y quedan con la etiqueta **OC/leída**.

**Cada vez que cambie el código** (`clasp push` o pegar), en el editor: **Implementar → Gestionar implementaciones →
editar (lápiz) → Versión: Nueva versión → Implementar**. Si no, la URL `/exec` sigue mostrando la versión anterior.
(La URL de prueba `/dev` siempre muestra lo último.)

### Propiedades del script (Configuración del proyecto → Propiedades del script)

Las crea «Configurar por primera vez». Solo una se agrega a mano, si se quiere:

| Propiedad | Para qué |
|---|---|
| `USUARIOS_PERMITIDOS` | Correos separados por coma que pueden usar la app. Sin ella, entra quien tenga el enlace y el acceso de la implementación. |

## Uso diario

1. **Cargar OC:** arrastre los archivos (o lea los que llegaron por Gmail a la bandeja). Cada cliente se reconoce
   solo por la «huella» de su plantilla; si no, la app pregunta.
2. **Órdenes:** solo se revisan las excepciones. Cada línea muestra el texto original del documento, por qué está en
   revisión y las sugerencias. Corregir, omitir (con motivo) o dejar fuera las pendientes y cargar el resto.
3. **Exportar a SAP:** vista previa exacta (con el blíster: 13 líneas por pedido) → **Generar CSV y registrar**. El CSV
   queda en «3. CSV para SAP», la OC original en «2. OC procesadas» como `{Cliente}_OC_{número}.ext`, y los registros
   en las pestañas `Pedidos`, `Pedidos_detalle`, `Log_Auditoria`, `Lineas_Revision` y `Equivalencias_Aprendidas`.
4. **Historial:** cada exportación con su CSV; «Anular» deja constancia y permite volver a cargar la OC.
5. **Plantillas:** incorporar un cliente nuevo sin programar: archivo de ejemplo → fila de cabecera → qué columna es
   cada dato → probar → guardar (se activa solo si lee el ejemplo y no choca con otra plantilla).

## Modo libre: OC sin plantilla

Fotos, PDF escaneados, texto pegado (correo, WhatsApp) o un Excel de un cliente que **cambió de formato** se leen sin
plantilla (`13_ModoLibre.js`, réplica de `orderhub/extractor.py`):

- **El cliente** se reconoce por su huella y, si no, por su nombre en el documento (alias o nombre en Destinatarios).
  Ante la duda, la app pregunta; nunca adivina. Si se eligió un cliente y el texto dice que es de otro, se avisa.
- **Los productos** se anclan en el maestro: una fila es un producto si trae un EAN, material o código del cliente que
  existe. Dentro de la tabla, lo que no cruza se conserva como «Sin cruce» (nunca se pierde).
- **La cantidad** se toma de la señal más fuerte: columna «Cantidad», cantidad × precio = total, único número de la fila.
  Si la suma coincide con el total impreso, todas quedan confirmadas; si no hay señal fuerte, queda para revisar (L02).
- Las OC leídas así llevan el aviso **L01**; si el cliente tenía plantilla pero su archivo ya no calza, **L04**
  («actualice la plantilla»). Al confirmar se recalculan con las mismas llaves con que se leyeron.

## Reglas que se mantienen (iguales a la versión Python)

- Nunca se inventa un material ni un destino: lo que no cruza queda `SIN_CRUCE` y no llega a SAP.
- Destino siempre filtrado por cliente (bug B1 del original). PVL desde la columna PVL del maestro (bug B2).
- Identificadores siempre como texto (EAN de 13 dígitos, materiales de 9 o 12 dígitos, OC alfanuméricas).
- El CSV solo lo produce `generarCsv`: sin BOM, CRLF, sin salto final, `;`, 13 líneas por pedido. Antes de guardarse lo
  revisa un **verificador independiente**; si no pasa, no se genera.
- El servidor no confía en la página: al confirmar recalcula las líneas y revalida todo.
- Una OC ya cargada no se vuelve a cargar (V02) salvo que se anule, con motivo.
- Los textos de las OC se escriben en la planilla sin que puedan ejecutarse como fórmulas.

## Límites de Apps Script y cómo se manejan

| Límite | Efecto |
|---|---|
| 6 minutos por ejecución | Cada archivo se analiza en su propia llamada (una OC tarda 2–5 s, sobre todo por la conversión del Excel). |
| Sin librerías nativas | Excel vía conversión de Drive, PDF con texto vía pdf.js en el navegador, OCR vía Drive. |
| OCR de Drive | Menos preciso que leer el PDF con texto: las OC leídas con OCR llevan el aviso L05 y los totales impresos (V05/V06) detectan si falta algo. |
| Cuotas diarias de Google | Holgadas para el volumen de Facturación (cientos de OC al día). |

## Pruebas (en el computador, sin cuenta de Google)

Necesita Node 18+ y el paquete del challenge descomprimido (no está en el repo: contiene datos personales).

```bash
cd pruebas && npm install
```
```bash
node modo_libre.js
```
```bash
ORDERHUB_PAQUETE=/ruta/al/ISDIN_Coresolver_Paquete_Challenge_vFinal node golden.js
```
```bash
ORDERHUB_PAQUETE=/ruta/al/ISDIN_Coresolver_Paquete_Challenge_vFinal node simular_google.js
```
```bash
ORDERHUB_PAQUETE=/ruta/al/ISDIN_Coresolver_Paquete_Challenge_vFinal node servidor_demo.js
```
(`ORDERHUB_DATOS_LOGISTICOS=/ruta/Datos_Logisticos.xlsx` agrega los 5 casos con Datos logísticos al golden.)

Si cambia un contrato YAML en `contratos/`, regenere `src/02_Contratos.js` con `npm run contratos` (desde `pruebas/`).

## Pendiente respecto de la versión Python

- **IA opcional** (apagada por defecto en Python): no se portó.
- **Word, PowerPoint y correos `.eml`** como entrada directa: no se portaron (Gmail ya entrega los adjuntos sueltos).
