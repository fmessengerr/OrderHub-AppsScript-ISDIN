// Dobles en memoria de los servicios de Google que usa el proyecto (SpreadsheetApp, DriveApp, Drive avanzado,
// Utilities, CacheService, PropertiesService, LockService, Session, ScriptApp, HtmlService, DocumentApp).
// Carga TODOS los archivos de src/ en un contexto como el de Apps Script. Lo usan simular_google.js y servidor_demo.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const XLSX = require('xlsx');

const SRC = path.join(__dirname, '..', 'src');

let secuencia = 0;
const nuevoId = (p) => `${p}_${String(++secuencia).padStart(24, '0')}`;

// ------------------------------------------------------------------ Blob y Utilities
class Blob {
  constructor(bytes, tipo, nombre) { this.bytes = Buffer.from(bytes); this.tipo = tipo; this.nombre = nombre; }
  getBytes() { return Array.from(this.bytes).map((b) => (b > 127 ? b - 256 : b)); }
  getDataAsString() { return this.bytes.toString('utf8'); }
  getName() { return this.nombre; }
  setName(n) { this.nombre = n; return this; }
  getContentType() { return this.tipo; }
  copyBlob() { return new Blob(this.bytes, this.tipo, this.nombre); }
}
const Utilities = {
  DigestAlgorithm: { MD5: 'md5' },
  newBlob(datos, tipo, nombre) {
    const b = typeof datos === 'string' ? Buffer.from(datos, 'utf8') : Buffer.from(datos.map((x) => x & 0xff));
    return new Blob(b, tipo, nombre);
  },
  base64Decode(s) { return Array.from(Buffer.from(s, 'base64')).map((b) => (b > 127 ? b - 256 : b)); },
  base64Encode(bytes) { return Buffer.from(bytes.map((x) => x & 0xff)).toString('base64'); },
  computeDigest(alg, bytes) {
    return Array.from(crypto.createHash(alg).update(Buffer.from(bytes.map((x) => x & 0xff))).digest()).map((b) => (b > 127 ? b - 256 : b));
  },
  formatDate(d, tz, f) {
    const p = (n) => String(n).padStart(2, '0');
    return f.replace("yyyy-MM-dd'T'HH:mm:ssXXX", `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}-03:00`)
      .replace('yyyy-MM-dd', `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`)
      .replace('dd/MM/yyyy', `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`)
      .replace('dd-MM HH.mm.ss', `${p(d.getDate())}-${p(d.getMonth() + 1)} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`)
      .replace(/^M$/, String(d.getMonth() + 1));
  },
};

// ------------------------------------------------------------------ Sheets
class Rango {
  constructor(hoja, f, c, nf, nc) { Object.assign(this, { hoja, f, c, nf, nc }); }
  getValues() {
    const r = [];
    for (let i = 0; i < this.nf; i++) {
      const fila = [];
      for (let j = 0; j < this.nc; j++) fila.push(this.hoja.celda(this.f + i, this.c + j));
      r.push(fila);
    }
    return r;
  }
  getDisplayValues() { return this.getValues().map((f) => f.map((v) => (v instanceof Date ? v.toISOString() : String(v)))); }
  setValues(m) {
    if (m.length !== this.nf || m.some((f) => f.length !== this.nc)) throw new Error(`setValues: dimensiones ${m.length}x${m[0] && m[0].length} ≠ ${this.nf}x${this.nc}`);
    m.forEach((fila, i) => fila.forEach((v, j) => {
      let valor = v;
      // Como Sheets: un texto numérico en una celda sin formato texto se convierte en número.
      if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && !this.hoja.esTexto(this.c + j)) valor = Number(v);
      if (typeof v === 'string' && v.startsWith("'")) valor = v.slice(1);
      this.hoja.poner(this.f + i, this.c + j, valor);
    }));
    return this;
  }
  setNumberFormat(fmt) { if (fmt === '@') for (let j = 0; j < this.nc; j++) this.hoja.texto.add(this.c + j); return this; }
  setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
}
class Hoja {
  constructor(nombre, filas, oculta) { this.nombre = nombre; this.datos = filas || []; this.oculta = !!oculta; this.texto = new Set(); }
  celda(f, c) { const fila = this.datos[f - 1]; const v = fila ? fila[c - 1] : undefined; return v === undefined || v === null ? '' : v; }
  poner(f, c, v) { while (this.datos.length < f) this.datos.push([]); const fila = this.datos[f - 1]; while (fila.length < c) fila.push(''); fila[c - 1] = v; }
  esTexto(c) { return this.texto.has(c); }
  getName() { return this.nombre; }
  isSheetHidden() { return this.oculta; }
  getLastRow() { let n = this.datos.length; while (n && !this.datos[n - 1].some((v) => v !== '' && v !== null && v !== undefined)) n--; return n; }
  getLastColumn() { return Math.max(0, ...this.datos.map((f) => { let n = f.length; while (n && (f[n - 1] === '' || f[n - 1] === null || f[n - 1] === undefined)) n--; return n; })); }
  getMaxRows() { return 1000; }
  getRange(f, c, nf, nc) { return new Rango(this, f, c, nf || 1, nc || 1); }
  getDataRange() { return new Rango(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  setFrozenRows() {}
  clear() { this.datos = []; this.texto = new Set(); }
}
class Libro {
  constructor(id, hojas) { this.id = id; this.hojas = hojas || []; }
  getId() { return this.id; }
  getUrl() { return `https://docs.google.com/spreadsheets/d/${this.id}`; }
  getSheetByName(n) { return this.hojas.find((h) => h.nombre === n) || null; }
  getSheets() { return this.hojas; }
  insertSheet(n) { const h = new Hoja(n); this.hojas.push(h); return h; }
  setSpreadsheetTimeZone() {}
}
const libros = {};

// ------------------------------------------------------------------ Drive
class Archivo {
  constructor(blob, carpeta) { this.id = nuevoId('archivo'); this.blob = blob; this.padres = [carpeta]; this.papelera = false; this.creado = new Date(); }
  getId() { return this.id; } getName() { return this.blob.nombre; } setName(n) { this.blob.nombre = n; return this; }
  getBlob() { return this.blob.copyBlob(); } getSize() { return this.blob.bytes.length; } getUrl() { return `https://drive.google.com/file/d/${this.id}`; }
  getDateCreated() { return this.creado; } isTrashed() { return this.papelera; } setTrashed(v) { this.papelera = v; return this; }
  moveTo(c) { this.padres = [c]; return this; }
  getParents() { const l = this.padres.slice(); return { hasNext: () => l.length > 0, next: () => l.shift() }; }
}
class Carpeta {
  constructor(nombre) { this.id = nuevoId('carpeta'); this.nombre = nombre; }
  getId() { return this.id; } getUrl() { return `https://drive.google.com/drive/folders/${this.id}`; } isTrashed() { return false; }
  createFile(blob) { const a = new Archivo(blob, this); archivos[a.id] = a; return a; }
  createFolder(n) { const c = new Carpeta(n); carpetas[c.id] = c; return c; }
  getFoldersByName(n) { const l = Object.values(carpetas).filter((c) => c.nombre === n); return { hasNext: () => l.length > 0, next: () => l.shift() }; }
  getFiles() { const l = Object.values(archivos).filter((a) => a.padres.includes(this)); return { hasNext: () => l.length > 0, next: () => l.shift() }; }
}
const archivos = {};
const carpetas = {};
const DriveApp = {
  createFolder(n) { const c = new Carpeta(n); carpetas[c.id] = c; return c; },
  getFolderById(id) { if (!carpetas[id]) throw new Error('No existe la carpeta ' + id); return carpetas[id]; },
  getFileById(id) { if (archivos[id]) return archivos[id]; if (libros[id]) return { setTrashed() {} }; if (docs[id]) return { setTrashed() {} }; throw new Error('No existe el archivo ' + id); },
};
const docs = {};
const ocrFalso = {};      // nombre → texto que «devuelve» el OCR (los PDF del paquete tienen texto: no se usa)
const Drive = {
  Files: {
    create(meta, blob, opciones) {
      const id = nuevoId('drive');
      if (meta.mimeType === 'application/vnd.google-apps.spreadsheet') {
        const wb = XLSX.read(blob.bytes, { cellDates: true });
        libros[id] = new Libro(id, wb.SheetNames.map((n, i) => {
          const ws = wb.Sheets[n];
          let filas = [];
          if (ws['!ref']) {
            const r = XLSX.utils.decode_range(ws['!ref']); r.s.r = 0; r.s.c = 0; ws['!ref'] = XLSX.utils.encode_range(r);
            filas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
          }
          return new Hoja(n, filas, !!(wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i] && wb.Workbook.Sheets[i].Hidden));
        }));
      } else {
        docs[id] = ocrFalso[blob.nombre] || '';
      }
      return { id };
    },
  },
};
const SpreadsheetApp = {
  openById(id) { if (!libros[id]) throw new Error('No existe la planilla ' + id); return libros[id]; },
  getActive() { return libros.principal; },
};
const DocumentApp = { openById(id) { return { getBody: () => ({ getText: () => docs[id] }) }; } };

// ------------------------------------------------------------------ resto de servicios
const props = {};
const PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };
const cache = {};
const CacheService = { getScriptCache: () => ({
  get: (k) => (k in cache ? cache[k] : null), putAll: (o) => Object.assign(cache, o), removeAll: (ks) => ks.forEach((k) => delete cache[k]),
  getAll: (ks) => Object.fromEntries(ks.filter((k) => k in cache).map((k) => [k, cache[k]])),
}) };
const LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
const Session = { getActiveUser: () => ({ getEmail: () => 'facturacion@isdin.test' }), getEffectiveUser: () => ({ getEmail: () => 'facturacion@isdin.test' }) };
const triggers = [];
const ScriptApp = { getProjectTriggers: () => triggers, getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/x/exec' }) };
const HtmlService = {
  XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
  createHtmlOutputFromFile: (n) => ({ getContent: () => fs.readFileSync(path.join(SRC, n + '.html'), 'utf8') }),
  createTemplateFromFile(n) {
    const plantilla = fs.readFileSync(path.join(SRC, n + '.html'), 'utf8');
    return { evaluate: () => {
      const html = plantilla.replace(/<\?!=([\s\S]*?)\?>/g, (_, expr) => String(vm.runInContext(expr, contexto)));
      return { setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; }, getContent: () => html };
    } };
  },
};

const consolaSilenciosa = { log: console.log, warn() {}, error() {} };   // los errores esperados no ensucian la salida
const contexto = vm.createContext({ console: consolaSilenciosa, BigInt, Utilities, SpreadsheetApp, DriveApp, Drive, DocumentApp, PropertiesService,
  CacheService, LockService, Session, ScriptApp, HtmlService });
for (const n of fs.readdirSync(SRC).filter((x) => x.endsWith('.js')).sort()) {
  vm.runInContext(fs.readFileSync(path.join(SRC, n), 'utf8'), contexto, { filename: n });
}
const G = contexto;


module.exports = { G, Blob, libros, carpetas, archivos, props, ocrFalso, Libro };
