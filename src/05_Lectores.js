/**
 * Lectores puros: convierten el contenido de un archivo en un DocumentoCrudo (réplica de lectores/*.py).
 * Un lector NO sabe de clientes ni del maestro: solo lee. El mapeo a la OC canónica lo hace el mapeador.
 *
 * DocumentoCrudo = {
 *   tipo: 'celdas' | 'texto', nombre_archivo, hash_md5,
 *   celdas: [[valor]], numeros_fila: [n]      // tipo celdas (planillas, HTML, CSV)
 *   lineas: [{pagina, n, texto}]              // tipo texto (PDF, OCR)
 * }
 *
 * Quién llama a quién:
 *   Excel (.xlsx/.xls)  → 20_Google.js lo convierte con Drive en una hoja → docDesdeHojas()
 *   HTML «falso XLS»    → leerHtmlTabla()
 *   CSV / texto         → leerDelimitado()
 *   PDF con texto       → el navegador lo lee con pdf.js → agruparLineasPdf() (misma función, servida a la página)
 *   PDF escaneado/foto  → OCR de Google Drive (20_Google.js) → textoADocumento()
 */

/** Texto plano del documento (para regex de cabecera/totales y para la huella del detector). */
function textoCompleto(doc) {
  if (doc.tipo === 'texto') return doc.lineas.map(function (l) { return l.texto; }).join('\n');
  return doc.celdas.map(function (fila) {
    return fila.map(function (v) { return v === null || v === undefined ? '' : String(v); }).join(' | ');
  }).join('\n');
}

/** Valor de una celda tal como lo usa el motor: fechas → «AAAA-MM-DD HH:MM:SS» (como str(datetime) en Python). */
function valorCelda_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    return v.getFullYear() + '-' + dos_(v.getMonth() + 1) + '-' + dos_(v.getDate()) + ' ' +
      dos_(v.getHours()) + ':' + dos_(v.getMinutes()) + ':' + dos_(v.getSeconds());
  }
  if (typeof v === 'string') return v.trim();
  return v === undefined ? null : v;
}

function filasNoVacias_(matriz) {
  var filas = [];
  matriz.forEach(function (fila, i) {
    var valores = fila.map(valorCelda_);
    while (valores.length && (valores[valores.length - 1] === null || valores[valores.length - 1] === '')) valores.pop();
    if (valores.length) filas.push([i + 1, valores]);
  });
  return filas;
}

function claveHoja_(nombre) {
  return espaciosSimples(sinAcentos(nombre).toLowerCase());
}

/**
 * Planilla → DocumentoCrudo. `hojas` = [{titulo, oculta, filas: [[valor]]}] (todas las hojas del libro).
 * Hoja: la del contrato (comparación tolerante: "OC " = "oc"); si el contrato no fija hoja, la VISIBLE con más datos
 * (Mercado Libre trae «Ayuda» delante de «Confirmar cantidades»; las ocultas se ignoran).
 */
function docDesdeHojas(hojas, hojaContrato, nombre, hash) {
  var elegidas = hojas;
  if (hojaContrato) {
    var clave = claveHoja_(hojaContrato);
    elegidas = hojas.filter(function (h) { return claveHoja_(h.titulo) === clave; }).slice(0, 1);
    if (!elegidas.length) {
      throw new Error("El Excel no tiene la hoja '" + hojaContrato + "'. Hojas disponibles: " +
        hojas.map(function (h) { return "'" + h.titulo + "'"; }).join(', ') + '.');
    }
  }
  var visibles = elegidas.filter(function (h) { return !h.oculta; });
  var candidatas = visibles.length ? visibles : elegidas;
  var mejor = null;
  var mejorTam = -1;
  candidatas.forEach(function (h) {
    var filas = filasNoVacias_(h.filas);
    var tam = filas.reduce(function (s, f) { return s + f[1].length; }, 0);
    if (tam > mejorTam) { mejor = filas; mejorTam = tam; }
  });
  mejor = mejor || [];
  return { tipo: 'celdas', nombre_archivo: nombre, hash_md5: hash || '',
    celdas: mejor.map(function (f) { return f[1]; }), numeros_fila: mejor.map(function (f) { return f[0]; }), lineas: [] };
}

// --------------------------------------------------------------------------- HTML («falso XLS» de Salcobrand)

var ENTIDADES_ = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", aacute: 'á', eacute: 'é', iacute: 'í',
  oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', ntilde: 'ñ',
  Ntilde: 'Ñ', uuml: 'ü', Uuml: 'Ü', deg: '°', ordm: 'º', ordf: 'ª', iexcl: '¡', iquest: '¿', copy: '©',
  reg: '®', middot: '·', laquo: '«', raquo: '»', euro: '€', ccedil: 'ç', Ccedil: 'Ç', agrave: 'à', egrave: 'è',
};

function decodificarEntidades_(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);?/g, function (todo, e) {
    if (e[0] === '#') {
      var cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : todo;
    }
    return Object.prototype.hasOwnProperty.call(ENTIDADES_, e) ? ENTIDADES_[e] : todo;
  });
}

var VACIAS_ = { br: 1, img: 1, hr: 1, meta: 1, link: 1, input: 1, col: 1, area: 1, base: 1, wbr: 1, param: 1 };

/** Árbol HTML tolerante (como html.parser de BeautifulSoup: un cierre sin apertura se ignora). */
function arbolHtml_(html) {
  var raiz = { tag: '#raiz', hijos: [], padre: null, attrs: {} };
  var actual = raiz;
  var re = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<\/?([a-zA-Z][\w:-]*)([^>]*)>|([^<]+|<)/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (m[4] !== undefined) {
      actual.hijos.push({ texto: decodificarEntidades_(m[4]) });
      continue;
    }
    if (!m[2]) continue;                               // comentario, script, doctype…
    var tag = m[2].toLowerCase();
    if (m[0][1] === '/') {
      var n = actual;
      while (n && n.tag !== tag) n = n.padre;
      if (n && n.padre) actual = n.padre;
      continue;
    }
    var attrs = {};
    var ra = /([a-zA-Z_:][\w:.-]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    var a;
    while ((a = ra.exec(m[3])) !== null) {
      attrs[a[1].toLowerCase()] = a[3] !== undefined ? a[3] : (a[4] !== undefined ? a[4] : (a[5] || ''));
    }
    var nodo = { tag: tag, hijos: [], padre: actual, attrs: attrs };
    actual.hijos.push(nodo);
    if (!VACIAS_[tag] && !/\/\s*$/.test(m[3])) actual = nodo;
  }
  return raiz;
}

function textoNodo_(nodo, partes) {
  nodo.hijos.forEach(function (h) {
    if (h.texto !== undefined) partes.push(h.texto);
    else textoNodo_(h, partes);
  });
  return partes;
}

/** Como get_text(" ") de BeautifulSoup + espacios simples. */
function textoHtmlNodo_(nodo) {
  return espaciosSimples(textoNodo_(nodo, []).join(' ').replace(/ /g, ' '));
}

/** Texto visible de un HTML (para la huella del detector). */
function textoHtml(html) {
  return textoNodo_(arbolHtml_(html), []).join(' ');
}

/**
 * Una fila por <tr> y una celda por <td>/<th> (hijos directos), con &nbsp; → espacio y `colspan` expandido para que las
 * columnas queden alineadas. Las tablas anidadas dentro de una celda se aplanan en el texto de esa celda.
 */
function leerHtmlTabla(html, nombre, hash) {
  var raiz = arbolHtml_(html);
  var trs = [];
  (function recorrer(nodo, dentroDeCelda) {
    nodo.hijos.forEach(function (h) {
      if (h.texto !== undefined) return;
      if (h.tag === 'tr') trs.push({ nodo: h, anidada: dentroDeCelda });
      recorrer(h, dentroDeCelda || h.tag === 'td' || h.tag === 'th');
    });
  })(raiz, false);
  var celdas = [];
  var numeros = [];
  trs.forEach(function (tr, i) {
    if (tr.anidada) return;
    var fila = [];
    tr.nodo.hijos.forEach(function (c) {
      if (c.texto !== undefined || (c.tag !== 'td' && c.tag !== 'th')) return;
      fila.push(textoHtmlNodo_(c));
      var span = parseInt(c.attrs.colspan || '1', 10);
      span = isNaN(span) ? 1 : Math.max(1, Math.min(span, 50));
      for (var k = 1; k < span; k++) fila.push('');
    });
    while (fila.length && fila[fila.length - 1] === '') fila.pop();
    if (fila.length) { celdas.push(fila); numeros.push(i + 1); }
  });
  return { tipo: 'celdas', nombre_archivo: nombre, hash_md5: hash || '', celdas: celdas, numeros_fila: numeros, lineas: [] };
}

// --------------------------------------------------------------------------- CSV / texto delimitado

var SEPARADORES_ = [';', ',', '\t', '|'];

function separador_(texto) {
  var lineas = texto.split(/\r\n|\n|\r/).slice(0, 50).filter(function (l) { return l.trim(); });
  var mejor = null;
  var mejorPuntaje = -1;
  SEPARADORES_.forEach(function (sep) {
    var cuentas = lineas.map(function (l) { return l.split(sep).length - 1; });
    var frec = {};
    cuentas.forEach(function (c) { if (c > 0) frec[c] = (frec[c] || 0) + 1; });
    var moda = 0;
    var veces = 0;
    Object.keys(frec).forEach(function (c) { if (frec[c] > veces) { veces = frec[c]; moda = Number(c); } });
    // consistencia: cuántas líneas tienen la misma cantidad de separadores (como csv.Sniffer)
    var puntaje = moda ? veces * 1000 + moda : 0;
    if (puntaje > mejorPuntaje) { mejorPuntaje = puntaje; mejor = sep; }
  });
  if (mejorPuntaje > 0) return mejor;
  var muestra = lineas.join('\n');
  return SEPARADORES_.reduce(function (a, b) { return muestra.split(b).length > muestra.split(a).length ? b : a; });
}

/** Registros de un CSV con comillas («"a;b"» y «""»). Cada registro: [campos, nº de la línea donde termina]. */
function parsearCsv_(texto, sep) {
  var registros = [];
  var campo = '';
  var fila = [];
  var comillas = false;
  var linea = 1;
  for (var i = 0; i < texto.length; i++) {
    var c = texto[i];
    if (comillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false;
      } else {
        if (c === '\n') linea++;
        campo += c;
      }
    } else if (c === '"' && campo === '') {
      comillas = true;
    } else if (c === sep) {
      fila.push(campo); campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); registros.push([fila, linea]); fila = []; campo = ''; linea++;
    } else {
      campo += c;
    }
  }
  if (campo !== '' || fila.length) { fila.push(campo); registros.push([fila, linea]); }
  return registros;
}

function leerDelimitado(texto, nombre, hash) {
  var sep = separador_(texto);
  var celdas = [];
  var numeros = [];
  parsearCsv_(texto, sep).forEach(function (r) {
    var valores = r[0].map(function (v) { return v.trim(); });
    if (valores.some(function (v) { return v; })) { celdas.push(valores); numeros.push(r[1]); }
  });
  return { tipo: 'celdas', nombre_archivo: nombre, hash_md5: hash || '', celdas: celdas, numeros_fila: numeros, lineas: [] };
}

// --------------------------------------------------------------------------- texto (PDF y OCR)

/** Texto plano (OCR de Drive) → DocumentoCrudo tipo texto. El export de Drive no separa páginas. */
function textoADocumento(texto, nombre, hash) {
  var lineas = String(texto).split(/\r\n|\n|\r/).map(function (t, i) {
    return { pagina: 1, n: i + 1, texto: t.replace(/\s+$/, '') };
  });
  return { tipo: 'texto', nombre_archivo: nombre, hash_md5: hash || '', celdas: [], numeros_fila: [], lineas: lineas };
}

/**
 * Líneas de un PDF con capa de texto, igual que pdfplumber.extract_text(): los caracteres se agrupan en líneas por su
 * altura (tolerancia 3 pt), se ordenan de izquierda a derecha y se separan con UN espacio cuando hay un hueco > 3 pt.
 * `paginas` = [[{str, x, y, w, h}]] con las piezas de texto de pdf.js (coordenadas PDF: y crece hacia arriba) y
 * `alturas` = alto de cada página. Esta función se usa en el navegador (app web) y en las pruebas de Node.
 */
function agruparLineasPdf(paginas, alturas) {
  var TOL = 3;
  var resultado = [];
  paginas.forEach(function (items, p) {
    var alto = alturas[p] || 0;
    var chars = [];
    items.forEach(function (it) {
      var s = it.str || '';
      if (!s.length) return;
      var ancho = (it.w || 0) / s.length;
      var top = alto - it.y - (it.h || 0);
      for (var i = 0; i < s.length; i++) {
        chars.push({ c: s[i], x0: it.x + ancho * i, x1: it.x + ancho * (i + 1), top: top });
      }
    });
    // líneas: agrupar por «top» (como cluster_objects de pdfplumber)
    var orden = chars.slice().sort(function (a, b) { return a.top - b.top; });
    var grupos = [];
    var ultimo = null;
    orden.forEach(function (ch) {
      if (ultimo === null || ch.top - ultimo > TOL) grupos.push([]);
      grupos[grupos.length - 1].push(ch);
      ultimo = ch.top;
    });
    var n = 0;
    grupos.forEach(function (g) {
      g.sort(function (a, b) { return a.x0 - b.x0; });
      var palabras = [];
      var actual = '';
      var finPrevio = null;
      g.forEach(function (ch) {
        if (/\s/.test(ch.c)) {
          if (actual) { palabras.push(actual); actual = ''; }
          finPrevio = null;
          return;
        }
        if (actual && finPrevio !== null && ch.x0 > finPrevio + TOL) { palabras.push(actual); actual = ''; }
        actual += ch.c;
        finPrevio = ch.x1;
      });
      if (actual) palabras.push(actual);
      if (palabras.length) resultado.push({ pagina: p + 1, n: ++n, texto: palabras.join(' ') });
    });
  });
  return resultado;
}

// --------------------------------------------------------------------------- formato real del archivo

/** Formato por el CONTENIDO (no la extensión): los clientes mandan HTML con extensión .xls, CSV como .xls, etc. */
function detectarFormato(bytes) {
  var b = aBytes_(bytes.slice ? bytes.slice(0, 65536) : bytes);
  var ascii = function (desde, hasta) { return String.fromCharCode.apply(null, b.slice(desde, hasta)); };
  if (ascii(0, 4) === '%PDF') return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    return decodificarLatin1_(b, 0).indexOf('xl/') >= 0 ? 'xlsx' : 'zip';
  }
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'xls_binario';
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'imagen';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'imagen';
  if (ascii(0, 4) === 'GIF8' || ascii(0, 2) === 'BM') return 'imagen';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'imagen';
  if ((ascii(0, 4) === 'II*\u0000') || (ascii(0, 4) === 'MM\u0000*')) return 'imagen';
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) {
    var t16 = decodificarUtf16_(b).replace(/^\s+/, '').toLowerCase();
    return t16[0] === '<' && t16.indexOf('<t') >= 0 ? 'html' : 'texto';
  }
  if (b.slice(0, 4096).indexOf(0) >= 0) return 'desconocido';
  var desde = 0;
  while (desde < b.length && [0xef, 0xbb, 0xbf, 0x20, 0x09, 0x0d, 0x0a].indexOf(b[desde]) >= 0) desde++;
  var muestra = decodificarLatin1_(b, desde).toLowerCase();
  if (muestra[0] === '<' && (muestra.indexOf('<table') >= 0 || muestra.indexOf('<tr') >= 0 || muestra.indexOf('<html') >= 0)) {
    return 'html';
  }
  return muestra.trim() ? 'texto' : 'desconocido';
}

function extension(nombre) {
  var m = /\.([^.]+)$/.exec(nombre || '');
  return m ? m[1].toLowerCase() : '';
}

function mensajeNoSoportado(nombre, formato) {
  return 'No se reconoce el contenido de ' + nombre + ' (' + formato + '). Formatos admitidos: Excel (.xlsx/.xls), ' +
    'CSV o texto, HTML exportado como .xls, PDF (con texto o escaneado) e imágenes (PNG, JPG…).';
}
