/**
 * Detector de cliente por la «huella» del archivo (réplica de detector.py).
 *
 * - Filtra por extensión (`huella.ext`).
 * - Busca los textos de `huella.contiene` (TODOS, sin acentos ni mayúsculas) en una muestra barata del archivo.
 * - Si hay `huella.nombre_archivo`, el regex debe calzar con el nombre.
 * - 0 o más de 1 candidato → null (la interfaz pregunta). Un contrato sin huella nunca se elige solo por la extensión.
 * `explicarDeteccion` devuelve el detalle para la interfaz («Se parece a Paris, pero falta 'SKU Paris'»).
 */

function claveDetector_(s) {
  return espaciosSimples(sinAcentos(String(s).replace(/ /g, ' ')).toLowerCase());
}

function palabras_(s) {
  return espaciosSimples(sinAcentos(s).toLowerCase().replace(/[^a-z0-9]+/g, ' '));
}

/** Texto de muestra de un documento ya leído: 30 primeras filas de la planilla, la 1.ª página del PDF, etc. */
function muestraDocumento(doc, titulosHojas) {
  if (doc.tipo === 'celdas') {
    var partes = (titulosHojas || []).slice();
    doc.celdas.slice(0, 30).forEach(function (f) {
      partes.push(f.filter(function (v) { return v !== null && v !== ''; }).map(String).join(' | '));
    });
    return partes.join('\n');
  }
  return doc.lineas.filter(function (l) { return l.pagina === 1; }).map(function (l) { return l.texto; }).join('\n');
}

/**
 * Evalúa todos los contratos, ordenados de más a menos parecido.
 * `muestra`: texto del archivo (null si no se pudo leer); `escaneado`: PDF sin capa de texto.
 */
function explicarDeteccion(nombre, muestra, contratos, escaneado) {
  var ext = extension(nombre);
  var clave = muestra ? claveDetector_(muestra) : '';
  var resultado = [];
  Object.keys(contratos).forEach(function (k) {
    var c = contratos[k];
    var h = c.huella;
    var exts = h.ext.map(function (e) { return e.toLowerCase().replace(/^\./, ''); });
    if (exts.length && exts.indexOf(ext) < 0) {
      resultado.push({ cliente: c.cliente, alias: c.alias, coincide: false, encontrados: [], faltan: [],
        motivo: 'extensión .' + ext + ' no admitida' });
      return;
    }
    if (!h.contiene.length && !h.nombre_archivo) {
      resultado.push({ cliente: c.cliente, alias: c.alias, coincide: false, encontrados: [], faltan: [],
        motivo: 'el contrato no define huella' });
      return;
    }
    if (h.nombre_archivo && !new RegExp(h.nombre_archivo).test(nombre)) {
      resultado.push({ cliente: c.cliente, alias: c.alias, coincide: false, encontrados: [], faltan: [],
        motivo: 'el nombre del archivo no calza' });
      return;
    }
    var encontrados = h.contiene.filter(function (t) { return clave.indexOf(claveDetector_(t)) >= 0; });
    var faltan = h.contiene.filter(function (t) { return encontrados.indexOf(t) < 0; });
    resultado.push({ cliente: c.cliente, alias: c.alias, coincide: !faltan.length, encontrados: encontrados, faltan: faltan,
      motivo: faltan.length ? 'faltan: ' + faltan.map(function (t) { return "'" + t + "'"; }).join(', ') : 'huella completa' });
  });
  if (ext === 'pdf' && !resultado.some(function (r) { return r.coincide; }) && (escaneado || !clave.trim())) {
    porNombreSiEscaneado_(nombre, resultado, contratos);
  }
  resultado.forEach(function (r) {
    var total = r.encontrados.length + r.faltan.length;
    r.puntaje = total ? r.encontrados.length / total : 0;
  });
  return resultado.sort(function (a, b) {
    if (a.coincide !== b.coincide) return a.coincide ? -1 : 1;
    return b.puntaje - a.puntaje;
  });
}

/** PDF escaneado (sin texto): se reconoce el cliente por su nombre en el archivo («Ahumada_OC_82263706.pdf»). */
function porNombreSiEscaneado_(nombre, resultado, contratos) {
  var base = ' ' + palabras_(nombre.replace(/\.[^.]+$/, '')) + ' ';
  var candidatos = resultado.filter(function (r) {
    var c = contratos[r.cliente];
    var exts = c.huella.ext.map(function (e) { return e.toLowerCase().replace(/^\./, ''); });
    if (exts.indexOf('pdf') < 0) return false;
    return [palabras_(c.alias), palabras_(c.cliente)].some(function (p) { return p && base.indexOf(' ' + p + ' ') >= 0; });
  });
  if (candidatos.length === 1) {
    candidatos[0].coincide = true;
    candidatos[0].motivo = 'PDF escaneado (sin texto): reconocido por el nombre del archivo; confirme el cliente';
  }
}

/** Cliente detectado o null. */
function detectarCliente(nombre, muestra, contratos, escaneado) {
  var c = explicarDeteccion(nombre, muestra, contratos, escaneado).filter(function (r) { return r.coincide; });
  return c.length === 1 ? c[0].cliente : null;
}
