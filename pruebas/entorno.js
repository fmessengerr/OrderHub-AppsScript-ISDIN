// Carga los archivos de src/ en un contexto de Node tal como los carga Apps Script (orden alfabético, un único ámbito
// global) y ofrece lectores de archivos equivalentes a los de Google: Excel → hojas (como Drive + SpreadsheetApp),
// PDF → piezas de texto de pdf.js (como en la app web). Así el motor se prueba sin una cuenta de Google.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const XLSX = require('xlsx');

const SRC = path.join(__dirname, '..', 'src');

function cargarMotor() {
  const contexto = vm.createContext({ console, BigInt });
  const archivos = fs.readdirSync(SRC).filter((n) => n.endsWith('.js') && /^[01]\d_/.test(n)).sort();
  for (const n of archivos) vm.runInContext(fs.readFileSync(path.join(SRC, n), 'utf8'), contexto, { filename: n });
  return contexto;
}

/** Libro Excel → [{titulo, oculta, filas}] con filas desde A1 (como getDataRange().getValues()). */
function hojasExcel(ruta) {
  const wb = XLSX.read(fs.readFileSync(ruta), { cellDates: true, cellNF: false, cellText: false, dense: false });
  return wb.SheetNames.map((nombre, i) => {
    const ws = wb.Sheets[nombre];
    let filas = [];
    if (ws['!ref']) {
      const r = XLSX.utils.decode_range(ws['!ref']);
      r.s.r = 0; r.s.c = 0;
      ws['!ref'] = XLSX.utils.encode_range(r);
      filas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    }
    const info = (wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i]) || {};
    return { titulo: nombre, oculta: !!info.Hidden, filas };
  });
}

/** Matriz de una hoja por nombre (para el maestro). */
function matrizHoja(ruta, nombre) {
  const h = hojasExcel(ruta).find((x) => x.titulo === nombre);
  if (!h) throw new Error(`No está la hoja ${nombre} en ${ruta}`);
  return h.filas.filter((f) => f.some((v) => v !== '' && v !== null));
}

/** PDF → páginas de piezas de texto {str, x, y, w, h} y alturas (lo mismo que extrae la app web con pdf.js). */
async function piezasPdf(ruta) {
  const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(ruta)), verbosity: 0 }).promise;
  const paginas = [];
  const alturas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pagina = await doc.getPage(p);
    const contenido = await pagina.getTextContent();
    alturas.push(pagina.view[3] - pagina.view[1]);
    paginas.push(contenido.items.map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height })));
  }
  return { paginas, alturas };
}

/** Archivo local → Lectura (lo que la capa Google entrega al motor). */
async function lectura(M, ruta, opciones = {}) {
  const bytes = fs.readFileSync(ruta);
  const nombre = path.basename(ruta);
  const hash = require('crypto').createHash('md5').update(bytes).digest('hex');
  const formato = M.detectarFormato(Array.from(bytes.subarray(0, 65536)));
  const base = { nombre, hash_md5: hash, ref: ruta, formato };
  if (formato === 'xlsx' || formato === 'xls_binario') return { ...base, formato: 'xlsx', hojas: hojasExcel(ruta) };
  if (formato === 'html' || formato === 'texto') return { ...base, texto: M.decodificarTexto(Array.from(bytes)) };
  if (formato === 'pdf') {
    const { paginas, alturas } = await piezasPdf(ruta);
    const lineas = M.agruparLineasPdf(paginas, alturas);
    if (lineas.length || !opciones.ocr) return { ...base, lineas, ocr: false };
    return { ...base, lineas: M.textoADocumento(opciones.ocr(ruta), nombre, hash).lineas, ocr: true };
  }
  throw new Error(`Formato no soportado en pruebas: ${formato} (${nombre})`);
}

/** Hojas en memoria con la misma interfaz que las de Google Sheets (para el Repositorio). */
function hojasEnMemoria() {
  const datos = {};
  return {
    datos,
    leer(nombre) { return (datos[nombre] || []).map((f) => ({ ...f })); },
    anexar(nombre, cabeceras, filas) {
      datos[nombre] = datos[nombre] || [];
      for (const f of filas) {
        const o = {};
        cabeceras.forEach((c, i) => { o[c] = f[i] === null || f[i] === undefined ? '' : String(f[i]); });
        datos[nombre].push(o);
      }
    },
  };
}

function archivosEnMemoria() {
  const csv = {};
  return {
    csv,
    guardarCsv(nombre, contenido) { csv[nombre] = contenido; return `memoria://${nombre}`; },
    archivarOriginal(archivo, nuevo) { return `memoria://procesados/${nuevo}`; },
  };
}

module.exports = { cargarMotor, hojasExcel, matrizHoja, piezasPdf, lectura, hojasEnMemoria, archivosEnMemoria };
