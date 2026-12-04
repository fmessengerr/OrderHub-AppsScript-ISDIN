/**
 * Normalizadores de texto y números compartidos (puros, sin servicios de Google). Réplica de normalizar.py.
 *
 * Fechas: en todo el motor una fecha es un texto ISO «AAAA-MM-DD» (así viaja en JSON a la interfaz sin perder el día
 * por zonas horarias). Las celdas de fecha de Excel llegan como «AAAA-MM-DD HH:MM:SS» (ver 04_Lectores.js).
 */

function esNumero_(v) {
  return typeof v === 'number';
}

/** Número entero sin notación científica («8429420280885», nunca «8.42942E+12»). */
function enteroATexto_(n) {
  if (Math.abs(n) < 1e21) return String(n);
  return BigInt(Math.trunc(n)).toString();
}

/**
 * Identificador (EAN, material, OC, código) como texto limpio.
 *   8429420280885 (número de Excel) → "8429420280885" · "550975.0" → "550975" · " @690009840 " → "690009840"
 *   null / "" / "0" → null
 */
function textoId(valor) {
  if (valor === null || valor === undefined || typeof valor === 'boolean') return null;
  var s;
  if (esNumero_(valor)) {
    if (isNaN(valor)) return null;
    s = Number.isInteger(valor) ? enteroATexto_(valor) : String(valor);
  } else {
    s = String(valor);
  }
  s = s.replace(/ /g, ' ').trim().replace(/^@+/, '').trim();
  if (/^\d+\.0+$/.test(s)) s = s.split('.')[0];
  if (/^\d+(\.\d+)?[eE]\+?\d+$/.test(s)) s = enteroATexto_(Math.trunc(Number(s)));
  if (s === '' || s === '0' || s === 'None' || s === 'nan') return null;
  return s;
}

/** Código de cliente: textoId + sin ceros a la izquierda si es numérico ("015420" → "15420"). */
function codigo(valor) {
  var s = textoId(valor);
  if (s && /^\d+$/.test(s)) s = s.replace(/^0+(?=\d)/, '');
  return s || null;
}

var FLOTANTE_ = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/** Como float() de Python: null si el texto no es un número. */
function aFlotante_(s) {
  s = String(s).trim().replace(/_/g, '');
  if (!FLOTANTE_.test(s)) return null;
  var f = Number(s);
  return isFinite(f) ? f : null;
}

/** Cantidad entera. "1.008" (cl) → 1008; 12.0 → 12; "abc" → null; 2.5 → null. */
function entero(valor, formato) {
  formato = formato || 'cl';
  if (valor === null || valor === undefined || valor === '') return null;
  if (esNumero_(valor)) return Number.isInteger(valor) ? valor : null;
  if (typeof valor === 'boolean') return valor ? 1 : 0;
  var s = String(valor).trim().replace(/ /g, '');
  s = formato === 'cl' ? s.replace(/\./g, '').replace(/,/g, '.') : s.replace(/,/g, '');
  var f = aFlotante_(s);
  if (f === null) return null;
  return Number.isInteger(f) ? f : null;
}

function decimal(valor, formato) {
  formato = formato || 'cl';
  if (valor === null || valor === undefined || valor === '') return null;
  if (esNumero_(valor)) return valor;
  var s = String(valor).replace(/[^\d,.\-]/g, '');
  s = formato === 'cl' ? s.replace(/\./g, '').replace(/,/g, '.') : s.replace(/,/g, '');
  return aFlotante_(s);
}

function dos_(n) {
  return (n < 10 ? '0' : '') + n;
}

function isoFecha_(a, m, d) {
  var f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return a + '-' + dos_(m) + '-' + dos_(d);
}

/** strptime mínimo (%d %m %Y %y %H %M %S y texto literal), como datetime.strptime de Python. */
function strptime_(s, formato) {
  var partes = { Y: null, m: null, d: null };
  var regex = '';
  var orden = [];
  for (var i = 0; i < formato.length; i++) {
    var c = formato[i];
    if (c === '%' && i + 1 < formato.length) {
      var dir = formato[++i];
      if (dir === 'Y') regex += '(\\d{4})';
      else if (dir === 'y') regex += '(\\d{2})';
      else if (dir === 'd' || dir === 'm' || dir === 'H' || dir === 'M' || dir === 'S') regex += '(\\d{1,2})';
      else if (dir === '%') { regex += '%'; continue; }
      else return null;
      orden.push(dir);
    } else if (/\s/.test(c)) {
      regex += '\\s+';
    } else {
      regex += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  var m = new RegExp('^' + regex + '$').exec(s);
  if (!m) return null;
  for (var k = 0; k < orden.length; k++) {
    var v = parseInt(m[k + 1], 10);
    var d = orden[k];
    if (d === 'Y') partes.Y = v;
    else if (d === 'y') partes.Y = v < 69 ? 2000 + v : 1900 + v;
    else if (d === 'm') partes.m = v;
    else if (d === 'd') partes.d = v;
    else if (d === 'H' && v > 23) return null;
    else if ((d === 'M' || d === 'S') && v > 59) return null;
  }
  return isoFecha_(partes.Y === null ? 1900 : partes.Y, partes.m === null ? 1 : partes.m, partes.d === null ? 1 : partes.d);
}

/** Fecha → texto ISO «AAAA-MM-DD», o null. Acepta el formato del contrato y los habituales en Chile. */
function fecha(valor, formato) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (Object.prototype.toString.call(valor) === '[object Date]') {
    if (isNaN(valor.getTime())) return null;
    return isoFecha_(valor.getFullYear(), valor.getMonth() + 1, valor.getDate());
  }
  var s = String(valor).trim();
  var formatos = formato ? [formato] : [];
  formatos = formatos.concat(['%d/%m/%Y', '%d-%m-%Y', '%Y-%m-%d', '%d/%m/%y', '%Y-%m-%d %H:%M:%S', '%d.%m.%Y']);
  for (var i = 0; i < formatos.length; i++) {
    var r = strptime_(s, formatos[i]);
    if (r) return r;
  }
  return null;
}

/** "2026-10-22" → "22/10/2026" (o con otro separador). */
function fechaDMA(iso, separador) {
  if (!iso) return '';
  var p = iso.split('-');
  separador = separador || '/';
  return p[2] + separador + p[1] + separador + p[0];
}

/** Días entre dos fechas ISO (b − a). */
function diasEntre(a, b) {
  var pa = a.split('-').map(Number);
  var pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}

function sinAcentos(s) {
  return String(s).normalize('NFD').replace(/\p{Mn}/gu, '');
}

function escaparRegex_(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Reglas de contrato: "quitar:@", "regex:-\\d+$" (borra lo que calce), "sin_ceros_izq". */
function aplicarReglas(valor, reglas) {
  if (valor === null || valor === undefined) return null;
  var s = valor;
  (reglas || []).forEach(function (r) {
    if (r.indexOf('quitar:') === 0) s = s.split(r.slice('quitar:'.length)).join('');
    else if (r.indexOf('regex:') === 0) s = s.replace(new RegExp(r.slice('regex:'.length), 'g'), '');
    else if (r === 'sin_ceros_izq' && /^\d+$/.test(s)) s = s.replace(/^0+(?=\d)/, '');
  });
  s = s.trim();
  return s || null;
}

/** Formato chileno de miles: 3708 → "3.708". */
function miles(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Espacios simples, como " ".join(s.split()) de Python. */
function espaciosSimples(s) {
  return String(s).split(/\s+/).filter(Boolean).join(' ');
}

// ---------------------------------------------------------------- bytes y codificaciones (sin TextDecoder)

/** Bytes (Apps Script los da con signo: −128..127) → números 0..255. */
function aBytes_(bytes) {
  var r = new Array(bytes.length);
  for (var i = 0; i < bytes.length; i++) r[i] = bytes[i] & 0xff;
  return r;
}

/** UTF-8 estricto: null si los bytes no son UTF-8 válido. */
function decodificarUtf8_(b, desde) {
  var out = [];
  var i = desde || 0;
  while (i < b.length) {
    var c = b[i];
    var cp, n;
    if (c < 0x80) { cp = c; n = 0; }
    else if (c >= 0xc2 && c < 0xe0) { cp = c & 0x1f; n = 1; }
    else if (c >= 0xe0 && c < 0xf0) { cp = c & 0x0f; n = 2; }
    else if (c >= 0xf0 && c < 0xf5) { cp = c & 0x07; n = 3; }
    else return null;
    for (var k = 1; k <= n; k++) {
      var cc = b[i + k];
      if (cc === undefined || (cc & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (cc & 0x3f);
    }
    if ((n === 2 && cp < 0x800) || (n === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    out.push(String.fromCodePoint(cp));
    i += n + 1;
  }
  return out.join('');
}

var CP1252_ = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
  0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
  0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

/** Windows-1252; null si aparece un byte que cp1252 no define (como hace Python). */
function decodificarCp1252_(b, desde) {
  var out = [];
  for (var i = desde || 0; i < b.length; i++) {
    var c = b[i];
    if (c >= 0x80 && c <= 0x9f) {
      if (!CP1252_[c]) return null;
      out.push(String.fromCharCode(CP1252_[c]));
    } else {
      out.push(String.fromCharCode(c));
    }
  }
  return out.join('');
}

function decodificarLatin1_(b, desde) {
  var out = [];
  for (var i = desde || 0; i < b.length; i++) out.push(String.fromCharCode(b[i]));
  return out.join('');
}

function decodificarUtf16_(b) {
  var le = b[0] === 0xff;
  var out = [];
  for (var i = 2; i + 1 < b.length; i += 2) out.push(le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  var s = '';
  for (var k = 0; k < out.length; k += 8192) s += String.fromCharCode.apply(null, out.slice(k, k + 8192));
  return s;
}

/** Texto de un archivo: UTF-16 con BOM (Excel «Texto Unicode»), UTF-8 (con o sin BOM), Windows-1252 o Latin-1. */
function decodificarTexto(bytes) {
  var b = aBytes_(bytes);
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return decodificarUtf16_(b);
  var desde = (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) ? 3 : 0;
  var s = decodificarUtf8_(b, desde);
  if (s !== null) return s;
  s = decodificarCp1252_(b, 0);
  return s !== null ? s : decodificarLatin1_(b, 0);
}
