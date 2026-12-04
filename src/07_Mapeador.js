/**
 * Mapeador: DocumentoCrudo + Contrato → lista de OC canónicas (réplica de mapeador.py).
 *
 * tipo «celdas» (planillas, HTML, CSV):
 *   1. Fila de cabecera: la primera que contiene TODOS los nombres de columna de `contrato.campos` (sin acentos, sin
 *      mayúsculas, espacios simples; tolera cabeceras rotas tipo "Dimensi�n" y mojibake tipo "DescripciÃ³n").
 *   2. Cada fila posterior con alguna llave de producto o cantidad → Línea. La tabla TERMINA en la fila de totales y
 *      se REANUDA si la cabecera se repite (tablas paginadas). Se ignoran filas vacías y de instrucciones.
 *   3. Cabecera: campos mapeados como columna (1.er valor no vacío) y `contrato.cabecera` ("etiqueta:…" o regex)
 *      sobre las filas ANTERIORES a la tabla (DermoTienda «Orden de Compra N° …»).
 *   4. `agrupar_por` (o la columna del nº de OC) separa varias OC de un archivo (Preunic).
 * tipo «texto» (PDF): regex de cabecera sobre el texto completo, una línea por cada línea que calza `fila_regex`.
 *
 * Privacidad: la evidencia (origen.texto) solo trae columnas mapeadas por el contrato (el «Comentario» de Paris, con
 * datos personales, nunca llega a la interfaz).
 */

var REEMPLAZO_ = '�';
var ESCAPE_XML_ = /_x[0-9A-Fa-f]{4}_/g;
var FECHAS_ = ['fecha_oc', 'fecha_entrega'];

function mapear(doc, contrato) {
  return doc.tipo === 'celdas' ? mapearCeldas_(doc, contrato) : mapearTexto_(doc, contrato);
}

// --------------------------------------------------------------------------- celdas

function mapearCeldas_(doc, contrato) {
  var loc = localizarCabecera_(doc, contrato);
  var iCab = loc[0];
  var columnas = loc[1];
  var colGrupo = columnaGrupo_(doc.celdas[iCab], columnas, contrato);
  if (colGrupo === null && 'oc' in columnas) {
    // Si el nº de OC viene en cada fila, un archivo con varias OC se separa siempre (si no, la 2.ª OC se exportaría
    // en silencio con el número de la 1.ª).
    colGrupo = columnas.oc;
  }
  var clavesCabecera = clavesFila_(doc.celdas[iCab]).join('\u0001');

  var grupos = {};
  var ordenGrupos = [];
  var claveActual = null;
  var enTabla = true;
  for (var i = iCab + 1; i < doc.celdas.length; i++) {
    var fila = doc.celdas[i];
    var nFila = doc.numeros_fila[i];
    if (clavesFila_(fila).join('\u0001') === clavesCabecera) { enTabla = true; continue; }
    if (!enTabla) continue;
    if (esFilaTotal_(fila, columnas, contrato)) { enTabla = false; continue; }
    if (!esFilaDeLinea_(fila, columnas, contrato)) continue;
    if (colGrupo !== null) claveActual = textoId(celda_(fila, colGrupo)) || claveActual;
    var k = String(claveActual);
    if (!(k in grupos)) { grupos[k] = []; ordenGrupos.push(k); }
    grupos[k].push([nFila, fila]);
  }

  var cabeceraDoc = cabeceraDesdeFilas_(doc.celdas.slice(0, iCab), contrato);
  var totales = totales_(textoCompleto(doc), contrato);

  return ordenGrupos.map(function (k) {
    var filas = grupos[k];
    var cab = cabeceraDesdeColumnas_(filas, columnas, contrato);
    completarCabecera_(cab, cabeceraDoc);
    if (cab.oc === null) cab.oc = ocDesdeNombre_(doc.nombre_archivo, contrato);
    cab.totales_impresos = copiar(totales);
    var lineas = filas.map(function (f, j) { return lineaDeFila_(j + 1, f[0], f[1], columnas, contrato); });
    return nuevaOCDesdeDoc_(doc, contrato, cab, lineas);
  });
}

function localizarCabecera_(doc, contrato) {
  var campos = Object.keys(contrato.campos);
  if (!campos.length) throw new Error('El contrato de ' + contrato.alias + ' no define columnas (campos).');
  var buscados = {};
  campos.forEach(function (c) { buscados[c] = clave_(contrato.campos[c]); });
  var mejor = [-1, {}];
  for (var i = 0; i < doc.celdas.length; i++) {
    var claves = clavesFila_(doc.celdas[i]);
    var columnas = {};
    campos.forEach(function (campo) {
      for (var j = 0; j < claves.length; j++) {
        if (coincide_(claves[j], buscados[campo])) { columnas[campo] = j; break; }
      }
    });
    if (Object.keys(columnas).length === campos.length) return [i, columnas];
    if (Object.keys(columnas).length > Object.keys(mejor[1]).length) mejor = [i, columnas];
  }
  var faltan = campos.filter(function (c) { return !(c in mejor[1]); }).map(function (c) { return "'" + contrato.campos[c] + "'"; });
  throw new Error('El archivo ' + doc.nombre_archivo + ' no tiene el formato esperado para ' + contrato.alias +
    ': no se encontraron las columnas ' + faltan.join(', ') + '.');
}

function columnaGrupo_(cabecera, columnas, contrato) {
  if (!contrato.agrupar_por) return null;
  if (contrato.agrupar_por in columnas) return columnas[contrato.agrupar_por];
  var buscado = clave_(contrato.agrupar_por);
  var claves = clavesFila_(cabecera);
  for (var j = 0; j < claves.length; j++) if (coincide_(claves[j], buscado)) return j;
  throw new Error("No se encontró la columna '" + contrato.agrupar_por + "' para separar las OC.");
}

function tieneLlave_(fila, columnas, contrato) {
  return LLAVES_VALIDAS.some(function (c) {
    return (c in columnas) && esLlaveValida_(c, valorCampo_(c, celda_(fila, columnas[c]), contrato));
  });
}

function cantidadFila_(fila, columnas, contrato) {
  if (!('cantidad' in columnas)) return null;
  return entero(celda_(fila, columnas.cantidad), contrato.numero_formato);
}

/** Fila de totales: menciona "total" y no identifica ningún producto. */
function esFilaTotal_(fila, columnas, contrato) {
  var mencionaTotal = fila.some(function (v) {
    if (typeof v !== 'string') return false;
    var k = clave_(v);
    return k.indexOf('total') === 0 || k.indexOf('sub total') === 0 || k.indexOf('subtotal') === 0;
  });
  return mencionaTotal && !tieneLlave_(fila, columnas, contrato);
}

function esFilaDeLinea_(fila, columnas, contrato) {
  if (tieneLlave_(fila, columnas, contrato)) return true;
  // sin llaves de producto, solo cuenta si trae cantidad y no hay texto libre donde iría un código
  if (cantidadFila_(fila, columnas, contrato) === null) return false;
  return !LLAVES_VALIDAS.some(function (c) {
    return (c in columnas) && valorCampo_(c, celda_(fila, columnas[c]), contrato);
  });
}

/** Un código de producto plausible: EAN de 8-14 dígitos; otros, sin espacios y con algún dígito. */
function esLlaveValida_(campo, valor) {
  if (!valor) return false;
  var s = String(valor);
  if (campo === 'ean') return /^\d+$/.test(s) && s.length >= 8 && s.length <= 14;
  return s.length <= 30 && !/\s/.test(s) && /\d/.test(s);
}

function lineaDeFila_(n, nFila, fila, columnas, contrato) {
  var crudos = {};
  Object.keys(columnas).forEach(function (campo) {
    if (CAMPOS_LINEA.indexOf(campo) >= 0) crudos[campo] = celda_(fila, columnas[campo]);
  });
  var indices = [];
  Object.keys(columnas).forEach(function (c) { if (indices.indexOf(columnas[c]) < 0) indices.push(columnas[c]); });
  indices.sort(function (a, b) { return a - b; });
  var evidencia = indices.filter(function (j) { var v = celda_(fila, j); return v !== null && v !== ''; })
    .map(function (j) { return textoEvidencia_(celda_(fila, j)); }).join(' | ');
  return lineaDesdeCrudos_(n, crudos, { fila: nFila, pagina: null, linea: null, texto: evidencia }, contrato);
}

function cabeceraDesdeColumnas_(filas, columnas, contrato) {
  var datos = {};
  Object.keys(columnas).forEach(function (campo) {
    if (CAMPOS_CABECERA.indexOf(campo) < 0) return;
    for (var i = 0; i < filas.length; i++) {
      var valor = valorCampo_(campo, celda_(filas[i][1], columnas[campo]), contrato);
      if (valor !== null && valor !== '') { datos[campo] = valor; break; }
    }
  });
  return nuevaCabecera(datos);
}

function cabeceraDesdeFilas_(filas, contrato) {
  var reglas = Object.keys(contrato.cabecera);
  if (!reglas.length || !filas.length) return {};
  var texto = filas.map(function (f) {
    return f.filter(function (v) { return v !== null && v !== ''; }).map(String).join(' | ');
  }).join('\n');
  var datos = {};
  reglas.forEach(function (campo) {
    var regla = contrato.cabecera[campo];
    var crudo = regla.indexOf('etiqueta:') === 0 ? etiquetaEnFilas_(filas, regla.slice('etiqueta:'.length))
      : regexGrupo1_(regla, texto);
    guardarCabecera_(datos, campo, crudo, contrato);
  });
  return datos;
}

/**
 * Valor junto a una etiqueta: el resto de la misma celda o, si está vacío, la siguiente celda con dato. Primero se
 * busca la celda que ES la etiqueta ("Fecha:") y luego una que empiece por ella ("Orden de Compra N° X").
 */
function etiquetaEnFilas_(filas, etiqueta) {
  var buscada = clave_(etiqueta).replace(/[ :]+$/, '');
  var pasadas = [true, false];
  for (var p = 0; p < 2; p++) {
    var exacta = pasadas[p];
    for (var i = 0; i < filas.length; i++) {
      var fila = filas[i];
      for (var j = 0; j < fila.length; j++) {
        var v = fila[j];
        if (typeof v !== 'string') continue;
        var k = clave_(v);
        var calza = exacta ? k.replace(/[ :]+$/, '') === buscada : k.indexOf(buscada) === 0;
        if (!calza) continue;
        var resto = restoTrasEtiqueta_(v, etiqueta);
        if (resto) return resto;
        for (var w = j + 1; w < fila.length; w++) if (fila[w] !== null && fila[w] !== '') return fila[w];
        return null;
      }
    }
  }
  return null;
}

// --------------------------------------------------------------------------- texto (PDF)

function mapearTexto_(doc, contrato) {
  if (!contrato.fila_regex) {
    throw new Error('El contrato de ' + contrato.alias + ' no define cómo reconocer las líneas de producto en un PDF (fila_regex).');
  }
  var texto = textoCompleto(doc);
  var datosCab = {};
  Object.keys(contrato.cabecera).forEach(function (campo) {
    var regla = contrato.cabecera[campo];
    var crudo = regla.indexOf('etiqueta:') === 0 ? etiquetaEnLineas_(doc.lineas, regla.slice('etiqueta:'.length))
      : regexGrupo1_(regla, texto);
    guardarCabecera_(datosCab, campo, crudo, contrato);
  });
  var cab = nuevaCabecera();
  completarCabecera_(cab, datosCab);
  if (cab.oc === null) cab.oc = ocDesdeNombre_(doc.nombre_archivo, contrato);
  cab.totales_impresos = totales_(texto, contrato);

  var patron = new RegExp(contrato.fila_regex);
  var lineas = [];
  doc.lineas.forEach(function (lt) {
    var m = patron.exec(lt.texto);
    if (!m) return;
    var crudos = {};
    Object.keys(m.groups || {}).forEach(function (campo) {
      if (CAMPOS_LINEA.indexOf(campo) >= 0) crudos[campo] = m.groups[campo] === undefined ? null : m.groups[campo];
    });
    var origen = { fila: null, pagina: lt.pagina, linea: lt.n, texto: lt.texto.trim() };
    lineas.push(lineaDesdeCrudos_(lineas.length + 1, crudos, origen, contrato));
  });
  return [nuevaOCDesdeDoc_(doc, contrato, cab, lineas)];
}

function etiquetaEnLineas_(lineas, etiqueta) {
  var buscada = clave_(etiqueta);
  for (var i = 0; i < lineas.length; i++) {
    var k = clave_(lineas[i].texto);
    var pos = k.indexOf(buscada);
    if (pos < 0) continue;
    var resto = k.slice(pos + buscada.length).replace(/^[ :]+|[ :]+$/g, '');
    if (resto) return restoTrasEtiqueta_(lineas[i].texto, etiqueta) || resto;
    for (var j = i + 1; j < lineas.length; j++) {
      var t = lineas[j].texto.trim();
      if (t) return t.replace(/^[: ]+/, '');
    }
    return null;
  }
  return null;
}

// --------------------------------------------------------------------------- comunes

function lineaDesdeCrudos_(n, crudos, origen, contrato) {
  var datos = {};
  Object.keys(crudos).forEach(function (campo) {
    var crudo = crudos[campo];
    if (campo === 'cantidad') datos.cantidad_texto = crudo === null || crudo === undefined ? '' : String(crudo).trim();
    var valor = valorCampo_(campo, crudo, contrato);
    if (valor !== null && valor !== undefined) datos[campo] = valor;
  });
  return nuevaLinea(n, origen, datos);
}

/** Normaliza un valor crudo según el campo canónico y las reglas del contrato. */
function valorCampo_(campo, crudo, contrato) {
  if (campo === 'cantidad') return entero(crudo, contrato.numero_formato);
  if (campo === 'precio') return decimal(crudo, contrato.numero_formato);
  if (FECHAS_.indexOf(campo) >= 0) return fecha(crudo, contrato.fecha_formato);
  var libre = campo === 'descripcion' || campo === 'destino_texto';
  if (!libre && notacionCientificaConPerdida_(crudo)) return null;  // "8.42942E+12": Excel perdió dígitos
  var valor;
  if (campo === 'codigo_cliente') valor = codigo(crudo);
  else if (libre) valor = textoLibre_(crudo);
  else valor = textoId(crudo);
  valor = aplicarReglas(valor, contrato.normalizar[campo] || []);
  if (libre) return valor || '';
  return valor;
}

var CIENTIFICA_ = /^\s*(\d+)(?:[.,](\d+))?[eE]\+?(\d+)\s*$/;

/** Texto en notación científica con menos dígitos que el número que representa (los dígitos perdidos no vuelven). */
function notacionCientificaConPerdida_(crudo) {
  if (typeof crudo !== 'string') return false;
  var m = CIENTIFICA_.exec(crudo);
  if (!m) return false;
  var ent = m[1];
  var dec = m[2] || '';
  var exp = parseInt(m[3], 10);
  var escritos = (ent + dec).replace(/^0+/, '');
  return escritos.length < ent.replace(/^0+/, '').length + exp;
}

function guardarCabecera_(datos, campo, crudo, contrato) {
  if (CAMPOS_CABECERA.indexOf(campo) >= 0) {
    var valor = valorCampo_(campo, crudo, contrato);
    if (valor !== null && valor !== '') datos[campo] = valor;
  } else if (crudo !== null && crudo !== undefined && crudo !== '') {
    datos.extra = datos.extra || {};
    datos.extra[campo] = textoLibre_(crudo) || '';
  }
}

function completarCabecera_(cab, datos) {
  Object.keys(datos).forEach(function (campo) {
    if (campo === 'extra') {
      Object.keys(datos.extra).forEach(function (k) { if (!(k in cab.extra)) cab.extra[k] = datos.extra[k]; });
    } else if (cab[campo] === null || cab[campo] === undefined || cab[campo] === '') {
      cab[campo] = datos[campo];
    }
  });
}

function totales_(texto, contrato) {
  var t = { items: null, unidades: null, neto: null };
  Object.keys(contrato.totales).forEach(function (campo) {
    var crudo = regexGrupo1_(contrato.totales[campo], texto);
    if (crudo === null) return;
    t[campo] = campo === 'neto' ? decimal(crudo, contrato.numero_formato) : entero(crudo, contrato.numero_formato);
  });
  return t;
}

function regexGrupo1_(regla, texto) {
  var m = new RegExp(regla).exec(texto);
  if (!m) return null;
  return m.length > 1 ? (m[1] === undefined ? null : m[1]) : m[0];
}

function ocDesdeNombre_(nombre, contrato) {
  if (!contrato.oc_desde_nombre_archivo) return null;
  return textoId(regexGrupo1_(contrato.oc_desde_nombre_archivo, nombre));
}

function nuevaOCDesdeDoc_(doc, contrato, cab, lineas) {
  return nuevaOC(contrato.cliente, contrato.version, { nombre: doc.nombre_archivo, hash_md5: doc.hash_md5 },
    cab, lineas, contrato.solicitante);
}

function celda_(fila, j) {
  return j < fila.length ? fila[j] : null;
}

var NO_IMPRIMIBLE_ = /[\p{C}\p{Z}]/u;

function textoLibre_(valor) {
  if (valor === null || valor === undefined) return null;
  var s = Array.from(reparar_(String(valor))).filter(function (ch) {
    return ch === ' ' || /\s/.test(ch) || !NO_IMPRIMIBLE_.test(ch);
  }).join('');
  s = espaciosSimples(s.replace(/ /g, ' '));
  return s || null;
}

/** Deshace escapes de Excel ("_x0091_") y mojibake UTF-8 leído como latin-1 ("BAÃ\x91O" → "BAÑO"). */
function reparar_(s) {
  s = s.replace(ESCAPE_XML_, function (m) { return String.fromCharCode(parseInt(m.slice(2, 6), 16)); });
  if (s.indexOf('Ã') >= 0 || s.indexOf('Â') >= 0) {
    var bytes = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c > 0xff) return s;
      bytes.push(c);
    }
    var r = decodificarUtf8_(bytes, 0);
    if (r !== null) s = r;
  }
  return s;
}

function textoEvidencia_(valor) {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(valor)) {
    return valor.slice(8, 10) + '-' + valor.slice(5, 7) + '-' + valor.slice(0, 4);
  }
  if (typeof valor === 'number' && Number.isInteger(valor)) return enteroATexto_(valor);
  return textoLibre_(valor) || '';
}

/** Lo que sigue a la etiqueta en el texto original (respetando mayúsculas del valor). */
function restoTrasEtiqueta_(texto, etiqueta) {
  var patron = etiqueta.split(/\s+/).filter(Boolean).map(escaparRegex_).join('\\s*');
  var m = new RegExp(patron, 'i').exec(sinAcentos(texto));
  if (m === null) m = new RegExp(patron, 'i').exec(texto);
  return m ? texto.slice(m.index + m[0].length).replace(/^[ :\t]+|[ :\t]+$/g, '') : '';
}

function clavesFila_(fila) {
  return fila.map(function (v) { return v === null || v === undefined || v === '' ? '' : clave_(v); });
}

/** Forma comparable de un nombre de columna: sin acentos, minúsculas, espacios simples. */
function clave_(valor) {
  return espaciosSimples(sinAcentos(reparar_(String(valor))).toLowerCase());
}

function coincide_(celda, buscado) {
  if (celda === buscado) return true;
  if (celda.indexOf(REEMPLAZO_) < 0 && buscado.indexOf(REEMPLAZO_) < 0) return false;
  // cabecera rota: el carácter de reemplazo vale por cualquier carácter (o ninguno)
  var patron = celda.indexOf(REEMPLAZO_) >= 0 ? celda : buscado;
  var otro = celda.indexOf(REEMPLAZO_) >= 0 ? buscado : celda;
  var regex = patron.split(REEMPLAZO_).map(escaparRegex_).join('.?');
  return new RegExp('^(?:' + regex + ')$').test(otro);
}
