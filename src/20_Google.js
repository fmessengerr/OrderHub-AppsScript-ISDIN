/**
 * Capa Google: planilla (maestro y registros), Drive (bandeja, procesados, CSV, conversión de Excel, OCR).
 *
 * Configuración (la crea «Order Hub → Configurar por primera vez» y queda en las Propiedades del script):
 *   SHEET_ID           planilla de Order Hub (maestro + registros)
 *   FOLDER_RAIZ        carpeta «Order Hub» en Drive
 *   FOLDER_BANDEJA     OC por leer (las sube la app o las deja el lector de Gmail)
 *   FOLDER_PROCESADOS  OC ya cargadas a SAP, renombradas {Alias}_OC_{OC}.ext
 *   FOLDER_CSV         CSV de carga SAP generados
 *   FOLDER_TEMP        copias temporales (conversión de Excel y OCR); se envían a la papelera al terminar
 *   USUARIOS_PERMITIDOS (opcional) correos separados por coma que pueden usar la app
 *
 * Requiere el servicio avanzado «Drive API» (v3), declarado en appsscript.json.
 */

var MIME_SHEETS = 'application/vnd.google-apps.spreadsheet';
var MIME_DOCS = 'application/vnd.google-apps.document';

function propiedades_() {
  return PropertiesService.getScriptProperties();
}

function config_(clave, obligatoria) {
  var v = propiedades_().getProperty(clave);
  if (!v && obligatoria !== false) {
    throw new Error('Order Hub aún no está configurado (falta ' + clave + '). En la planilla: menú «Order Hub» → ' +
      '«Configurar por primera vez».');
  }
  return v;
}

function libro_() {
  return SpreadsheetApp.openById(config_('SHEET_ID'));
}

function carpeta_(clave) {
  return DriveApp.getFolderById(config_(clave));
}

function usuarioActual_() {
  var u = '';
  try { u = Session.getActiveUser().getEmail(); } catch (e) { /* sin permiso para ver el correo */ }
  if (!u) { try { u = Session.getEffectiveUser().getEmail(); } catch (e2) { /* nada */ } }
  return u || 'usuario';
}

/** Si se definió USUARIOS_PERMITIDOS, solo esas personas usan la app. */
function verificarAcceso_() {
  var lista = config_('USUARIOS_PERMITIDOS', false);
  if (!lista) return;
  var u = (Session.getActiveUser().getEmail() || '').toLowerCase();
  var permitidos = lista.toLowerCase().split(/[,;\s]+/).filter(Boolean);
  if (permitidos.indexOf(u) < 0) throw new Error('Su cuenta (' + (u || 'sin correo') + ') no tiene acceso a Order Hub.');
}

// --------------------------------------------------------------------------- configuración inicial

/** Crea las carpetas de Drive y las pestañas de registro. Se puede ejecutar más de una vez sin duplicar nada. */
function configurarOrderHub_(libro) {
  var p = propiedades_();
  p.setProperty('SHEET_ID', libro.getId());
  var raiz = carpetaExistente_('FOLDER_RAIZ') || DriveApp.createFolder('Order Hub');
  p.setProperty('FOLDER_RAIZ', raiz.getId());
  [['FOLDER_BANDEJA', '1. Bandeja (OC por leer)'], ['FOLDER_PROCESADOS', '2. OC procesadas'],
    ['FOLDER_CSV', '3. CSV para SAP'], ['FOLDER_TEMP', 'Temporal (no usar)']].forEach(function (par) {
    var existente = carpetaExistente_(par[0]);
    if (!existente) {
      var it = raiz.getFoldersByName(par[1]);
      existente = it.hasNext() ? it.next() : raiz.createFolder(par[1]);
    }
    p.setProperty(par[0], existente.getId());
  });
  Object.keys(CABECERAS).forEach(function (nombre) { hoja_(libro, nombre, CABECERAS[nombre]); });
  return { raiz: raiz.getUrl(), libro: libro.getUrl() };
}

function carpetaExistente_(clave) {
  var id = propiedades_().getProperty(clave);
  if (!id) return null;
  try {
    var f = DriveApp.getFolderById(id);
    return f.isTrashed() ? null : f;
  } catch (e) {
    return null;
  }
}

/** La pestaña `nombre`; si no existe la crea con su cabecera (identificadores en formato texto). */
function hoja_(libro, nombre, cabeceras) {
  var h = libro.getSheetByName(nombre);
  if (h) return h;
  h = libro.insertSheet(nombre);
  if (cabeceras && cabeceras.length) {
    h.getRange(1, 1, 1, cabeceras.length).setValues([cabeceras]).setFontWeight('bold')
      .setBackground('#c8102e').setFontColor('#ffffff');
    h.setFrozenRows(1);
    cabeceras.forEach(function (c, j) {
      if (COLUMNAS_TEXTO.indexOf(c) >= 0) h.getRange(1, j + 1, h.getMaxRows(), 1).setNumberFormat('@');
    });
  }
  return h;
}

// --------------------------------------------------------------------------- hojas (registros)

/** Texto que viene de la OC sin que la planilla lo ejecute como fórmula («=IMPORTXML(…)» enviaría datos afuera). */
function celdaSegura(v) {
  return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

function HojasSheets(libro) {
  this.libro = libro;
  this.cache = {};
}

HojasSheets.prototype.leer = function (nombre) {
  if (this.cache[nombre]) return this.cache[nombre];
  var h = this.libro.getSheetByName(nombre);
  if (!h || h.getLastRow() < 1) return (this.cache[nombre] = []);
  var valores = h.getDataRange().getDisplayValues();
  var cab = valores[0].map(function (c) { return String(c).trim(); });
  var filas = valores.slice(1).filter(function (f) { return f.some(function (v) { return v !== ''; }); }).map(function (f) {
    var o = {};
    cab.forEach(function (c, j) { if (c) o[c] = f[j]; });
    return o;
  });
  return (this.cache[nombre] = filas);
};

HojasSheets.prototype.anexar = function (nombre, cabeceras, filas) {
  if (!filas.length) return;
  var h = hoja_(this.libro, nombre, cabeceras);
  var cabHoja = h.getRange(1, 1, 1, Math.max(h.getLastColumn(), 1)).getDisplayValues()[0].map(function (c) { return String(c).trim(); });
  // Si alguien reordenó o agregó columnas en la hoja, cada valor va a la columna con su nombre.
  var indice = cabeceras.map(function (c) { return cabHoja.indexOf(c); });
  var faltan = cabeceras.filter(function (c, i) { return indice[i] < 0; });
  if (faltan.length) {
    var desde = cabHoja.filter(function (c) { return c; }).length;
    h.getRange(1, desde + 1, 1, faltan.length).setValues([faltan]).setFontWeight('bold');
    cabHoja = cabHoja.slice(0, desde).concat(faltan);
    indice = cabeceras.map(function (c) { return cabHoja.indexOf(c); });
  }
  var ancho = cabHoja.length;
  var matriz = filas.map(function (f) {
    var r = new Array(ancho).fill('');
    cabeceras.forEach(function (c, i) {
      var v = f[i] === null || f[i] === undefined ? '' : f[i];
      r[indice[i]] = COLUMNAS_TEXTO.indexOf(c) >= 0 ? String(v) : celdaSegura(v);
    });
    return r;
  });
  var inicio = h.getLastRow() + 1;
  var rango = h.getRange(inicio, 1, matriz.length, ancho);
  cabeceras.forEach(function (c, i) {
    if (COLUMNAS_TEXTO.indexOf(c) >= 0) h.getRange(inicio, indice[i] + 1, matriz.length, 1).setNumberFormat('@');
  });
  rango.setValues(matriz);
  delete this.cache[nombre];
};

HojasSheets.prototype.olvidar = function () {
  this.cache = {};
};

// --------------------------------------------------------------------------- archivos (Drive)

function ArchivosDrive() {}

ArchivosDrive.prototype.guardarCsv = function (nombre, contenido) {
  // Utilities.newBlob(texto) codifica en UTF-8 sin BOM: el CSV queda byte a byte como lo generó el motor.
  var archivo = carpeta_('FOLDER_CSV').createFile(Utilities.newBlob(contenido, 'text/csv', nombre));
  return archivo.getUrl();
};

ArchivosDrive.prototype.archivarOriginal = function (archivo, nuevoNombre) {
  if (!archivo.ruta || !/^[-\w]{20,}$/.test(archivo.ruta)) return null;
  try {
    var f = DriveApp.getFileById(archivo.ruta);
    f.moveTo(carpeta_('FOLDER_PROCESADOS'));
    f.setName(nuevoNombre);
    return f.getUrl();
  } catch (e) {
    return null;   // ya se archivó (dos OC en el mismo archivo) o se borró de la bandeja: no frena el registro
  }
};

function repositorio_() {
  return new Repositorio(new HojasSheets(libro_()), new ArchivosDrive());
}

// --------------------------------------------------------------------------- caché (Apps Script: 100 KB por clave)

function cacheGuardar_(clave, valor, segundos) {
  var texto = JSON.stringify(valor);
  var cache = CacheService.getScriptCache();
  var partes = {};
  var n = Math.ceil(texto.length / 90000) || 1;
  if (n > 90) return;                          // demasiado grande: no se guarda
  for (var i = 0; i < n; i++) partes[clave + '_' + i] = texto.slice(i * 90000, (i + 1) * 90000);
  partes[clave + '_n'] = String(n);
  cache.putAll(partes, segundos || 600);
}

function cacheLeer_(clave) {
  var cache = CacheService.getScriptCache();
  var n = cache.get(clave + '_n');
  if (!n) return null;
  var claves = [];
  for (var i = 0; i < Number(n); i++) claves.push(clave + '_' + i);
  var partes = cache.getAll(claves);
  var texto = '';
  for (var k = 0; k < claves.length; k++) {
    if (partes[claves[k]] === undefined || partes[claves[k]] === null) return null;
    texto += partes[claves[k]];
  }
  try { return JSON.parse(texto); } catch (e) { return null; }
}

function cacheBorrar_(clave) {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get(clave + '_n') || 0);
  var claves = [clave + '_n'];
  for (var i = 0; i < n; i++) claves.push(clave + '_' + i);
  cache.removeAll(claves);
}

// --------------------------------------------------------------------------- maestro y contratos

function matrizHoja_(libro, nombre) {
  var h = libro.getSheetByName(nombre);
  if (!h || h.getLastRow() < 1) return [];
  return h.getDataRange().getValues().filter(function (f) { return f.some(function (v) { return v !== ''; }); });
}

/** Maestro desde la planilla (con caché de 10 min; «Importar maestro» la vacía). */
function cargarMaestro_() {
  var datos = cacheLeer_('maestro_v1');
  if (!datos) {
    var libro = libro_();
    datos = {
      productos: matrizHoja_(libro, HOJA.PRODUCTOS),
      destinatarios: matrizHoja_(libro, HOJA.DESTINATARIOS),
      logisticos: matrizHoja_(libro, HOJA.LOGISTICOS),
      agregados: new HojasSheets(libro).leer(HOJA.DESTINOS_AGREGADOS),
    };
    if (!datos.productos.length) {
      throw new Error('La planilla no tiene la pestaña «Product_Codigos» con el maestro de productos. Use «Order Hub → ' +
        'Importar maestro desde Drive…».');
    }
    cacheGuardar_('maestro_v1', datos, 600);
  }
  var maestro = Maestro.desdeFilas(datos.productos, datos.destinatarios);
  if (datos.logisticos && datos.logisticos.length) {
    try { maestro.agregarLogistico(datos.logisticos); } catch (e) { /* hoja con otro formato: se ignora */ }
  }
  var existentes = {};
  maestro.destinatarios.forEach(function (d) { existentes[d.id_origen + '|' + d.id_destino] = true; });
  (datos.agregados || []).forEach(function (f) {
    if (f.id_destino && !existentes[f.id_origen + '|' + f.id_destino]) {
      maestro.destinatarios.push({ id_origen: f.id_origen, nombre_origen: f.nombre_origen || '', id_destino: f.id_destino,
        nombre_destino: f.nombre_destino || '' });
    }
  });
  return maestro;
}

function olvidarMaestro_() {
  cacheBorrar_('maestro_v1');
}

/** Contratos base (12 clientes) + los creados en la pestaña «Contratos» (la última versión de cada cliente manda). */
function cargarContratos_() {
  var contratos = {};
  Object.keys(CONTRATOS_BASE).forEach(function (k) { contratos[k] = normalizarContrato(CONTRATOS_BASE[k]); });
  try {
    new HojasSheets(libro_()).leer(HOJA.CONTRATOS).forEach(function (f) {
      try {
        var c = normalizarContrato(JSON.parse(f.json));
        if (c.activo) contratos[c.cliente] = c; else delete contratos[c.cliente];
      } catch (e) { /* una fila dañada no deja sin contratos al resto */ }
    });
  } catch (e) { /* sin pestaña aún */ }
  return contratos;
}

function motor_() {
  return new Motor(cargarMaestro_(), cargarContratos_(), repositorio_());
}

/** Importa Product_Codigos y Destinatarios (y opcionalmente Datos logísticos) desde un Excel guardado en Drive. */
function importarMaestroDesdeDrive_(idArchivo, soloLogisticos) {
  var hojas = hojasDeExcel_(DriveApp.getFileById(idArchivo).getBlob());
  var libro = libro_();
  var copiar = function (destino, filas) {
    var h = libro.getSheetByName(destino) || libro.insertSheet(destino);
    h.clear();
    if (!filas.length) return 0;
    var ancho = Math.max.apply(null, filas.map(function (f) { return f.length; }));
    var matriz = filas.map(function (f) { var r = f.slice(); while (r.length < ancho) r.push(''); return r; });
    // La fila de cabecera puede no ser la primera (Datos logísticos trae títulos arriba): se busca la que nombra IDs.
    var iCab = 0;
    for (var i = 0; i < Math.min(matriz.length, 15); i++) {
      if (matriz[i].some(function (v) { return COLUMNAS_ID_MAESTRO.indexOf(String(v).trim().toLowerCase()) >= 0; })) { iCab = i; break; }
    }
    var esId = matriz[iCab].map(function (v) { return COLUMNAS_ID_MAESTRO.indexOf(String(v).trim().toLowerCase()) >= 0; });
    esId.forEach(function (si, j) { if (si) h.getRange(1, j + 1, matriz.length, 1).setNumberFormat('@'); });
    h.getRange(1, 1, matriz.length, ancho).setValues(matriz.map(function (f, r) {
      return f.map(function (v, j) { return r > iCab && esId[j] ? valorParaMaestro_(v) : valorCrudo_(v); });
    }));
    h.getRange(iCab + 1, 1, 1, ancho).setFontWeight('bold');
    h.setFrozenRows(1);
    return matriz.length - 1;
  };
  var r = {};
  if (soloLogisticos) {
    r.logisticos = copiar(HOJA.LOGISTICOS, hojas[0].filas);
  } else {
    var buscar = function (n) {
      var h = hojas.filter(function (x) { return x.titulo.trim().toLowerCase() === n.toLowerCase(); })[0];
      if (!h) throw new Error('El Excel no tiene la hoja «' + n + '».');
      return h.filas.filter(function (f) { return f.some(function (v) { return v !== ''; }); });
    };
    r.productos = copiar(HOJA.PRODUCTOS, buscar(HOJA.PRODUCTOS));
    r.destinatarios = copiar(HOJA.DESTINATARIOS, buscar(HOJA.DESTINATARIOS));
  }
  olvidarMaestro_();
  return r;
}

/** Columnas del maestro y de Datos logísticos que son identificadores (se guardan como texto exacto). */
var COLUMNAS_ID_MAESTRO = ['material id', 'product id', 'codigo ean', 'codigo', 'id_origen', 'id_destino', 'codigo isdin',
  'ean13'];

function valorCrudo_(v) {
  return v === null || v === undefined ? '' : v;
}

/** Identificador como texto exacto (EAN sin notación científica, sin «.0»). */
function valorParaMaestro_(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? enteroATexto_(v) : String(v);
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, ZONA_HORARIA, 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : String(v);
}

// --------------------------------------------------------------------------- lectura de archivos

function md5Hex_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes).map(function (b) {
    var h = (b & 0xff).toString(16);
    return h.length === 1 ? '0' + h : h;
  }).join('');
}

/** Convierte un Excel (.xlsx o .xls antiguo) en una hoja de Google temporal y devuelve todas sus pestañas. */
function hojasDeExcel_(blob) {
  var temp = Drive.Files.create({ name: 'orderhub_tmp_' + Date.now(), mimeType: MIME_SHEETS, parents: [config_('FOLDER_TEMP')] },
    blob);
  try {
    var ss = SpreadsheetApp.openById(temp.id);
    // Con la zona de Chile, las fechas de las celdas se leen con el día exacto que muestra el Excel.
    ss.setSpreadsheetTimeZone(ZONA_HORARIA);
    return ss.getSheets().map(function (sh) {
      return { titulo: sh.getName(), oculta: sh.isSheetHidden(),
        filas: sh.getLastRow() ? sh.getRange(1, 1, sh.getLastRow(), Math.max(sh.getLastColumn(), 1)).getValues() : [] };
    });
  } finally {
    try { DriveApp.getFileById(temp.id).setTrashed(true); } catch (e) { /* ya no está */ }
  }
}

/** OCR de Google Drive (PDF escaneado o imagen) → texto plano. */
function ocrDrive_(blob, nombre) {
  var temp = Drive.Files.create({ name: 'orderhub_ocr_' + Date.now(), mimeType: MIME_DOCS, parents: [config_('FOLDER_TEMP')] },
    blob, { ocrLanguage: 'es' });
  try {
    var texto = DocumentApp.openById(temp.id).getBody().getText();
    if (!String(texto).trim()) throw new Error('El OCR de ' + nombre + ' no devolvió texto (¿imagen borrosa o vacía?).');
    return texto;
  } finally {
    try { DriveApp.getFileById(temp.id).setTrashed(true); } catch (e) { /* ya no está */ }
  }
}

/**
 * Archivo de Drive → Lectura para el motor. `lineasPdf`: las líneas que el navegador sacó del PDF con pdf.js; si el
 * PDF no tiene texto (escaneado) se usa el OCR de Drive.
 */
function leerArchivoDrive_(idArchivo, lineasPdf) {
  var archivo = DriveApp.getFileById(idArchivo);
  if (archivo.getSize() > MAX_MB * 1024 * 1024) {
    throw new Error('«' + archivo.getName() + '» pesa más de ' + MAX_MB + ' MB: no parece una orden de compra.');
  }
  var blob = archivo.getBlob();
  var bytes = blob.getBytes();
  var nombre = archivo.getName();
  var base = { nombre: nombre, hash_md5: md5Hex_(bytes), ref: idArchivo };
  var formato = detectarFormato(bytes.slice(0, 65536));
  if (formato === 'xlsx' || formato === 'xls_binario') {
    base.formato = 'xlsx';
    base.hojas = hojasDeExcel_(blob);
    return base;
  }
  if (formato === 'html' || formato === 'texto') {
    base.formato = formato;
    base.texto = decodificarTexto(bytes);
    return base;
  }
  if (formato === 'pdf' || formato === 'imagen') {
    base.formato = formato;
    if (formato === 'pdf' && lineasPdf && lineasPdf.some(function (l) { return String(l.texto).trim(); })) {
      base.lineas = lineasPdf;
      base.ocr = false;
      return base;
    }
    base.lineas = textoADocumento(ocrDrive_(blob, nombre), nombre, base.hash_md5).lineas;
    base.ocr = true;
    return base;
  }
  throw new Error(mensajeNoSoportado(nombre, formato));
}

// --------------------------------------------------------------------------- bandeja

function nombreSeguro_(nombre) {
  var limpio = String(nombre || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').trim();
  return limpio.slice(0, 180);
}

/** Deja un archivo (subido desde la app o adjunto de un correo) en la bandeja de Drive. */
function guardarEnBandeja_(nombre, blob) {
  var limpio = nombreSeguro_(nombre);
  if (!limpio || EXTENSIONES.indexOf(extension(limpio)) < 0) {
    throw new Error('«' + nombre + '» no es un tipo de archivo admitido (' + EXTENSIONES.join(', ') + ').');
  }
  if (blob.getBytes().length > MAX_MB * 1024 * 1024) throw new Error('«' + limpio + '» pesa más de ' + MAX_MB + ' MB.');
  blob.setName(limpio);
  return carpeta_('FOLDER_BANDEJA').createFile(blob);
}

function listarBandeja_() {
  var it = carpeta_('FOLDER_BANDEJA').getFiles();
  var r = [];
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed()) continue;
    var ext = extension(f.getName());
    r.push({ id: f.getId(), nombre: f.getName(), ext: ext, tamano: f.getSize(), fecha: f.getDateCreated().toISOString(),
      url: f.getUrl(), admitido: EXTENSIONES.indexOf(ext) >= 0 });
  }
  return r.sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; });
}

function registrarCargas_(filas) {
  try {
    new HojasSheets(libro_()).anexar(HOJA.CARGAS, CABECERAS.Cargas, filas);
  } catch (e) { /* registro de apoyo: si falla, el análisis no se pierde */ }
}
