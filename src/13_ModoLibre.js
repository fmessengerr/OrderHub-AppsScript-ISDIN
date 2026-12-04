/**
 * Modo libre: DocumentoCrudo de CUALQUIER formato → OC canónica, sin plantilla (réplica de extractor.py).
 *
 * Para fotos y PDF escaneados (OCR), texto pegado, o un Excel/PDF de un cliente conocido que cambió de formato.
 * El resultado es la misma OC canónica: el resolvedor, el validador, la revisión y el CSV no cambian.
 *
 * Cómo lee, y por qué es confiable:
 * 1. ANCLA EN EL MAESTRO. Una fila es un producto si trae un EAN, un material SAP o un código del cliente que EXISTE en
 *    el maestro: es casi imposible que un número cualquiera coincida por azar. Dentro de la tabla (entre la cabecera
 *    «Código… Cantidad…» y la fila de totales) también se toman las filas con pinta de producto que NO cruzan: quedan
 *    SIN_CRUCE, nunca se pierden en silencio.
 * 2. CANTIDAD, de la señal más fuerte a la más débil: la columna «Cantidad»; que cantidad × precio = total en la misma
 *    fila; que sea el único número; la posición de «Cant.» en la cabecera. Si la suma coincide con el total impreso,
 *    todas quedan confirmadas. Una cantidad sin ninguna de esas señales queda para revisar (L02).
 * 3. CABECERA: nº de OC, fechas, destino y totales con patrones de OC habituales en Chile.
 * Nada se inventa: lo que no se encuentra queda vacío y la revisión o Confirmar lo piden.
 */

var LLAVES_LIBRES = ['ean', 'material_impreso', 'codigo_cliente'];
var MOTIVO_LIBRE = 'L01';        // OC leída en modo libre (INFO)
var MOTIVO_CANTIDAD = 'L02';     // cantidad sin señal fuerte (REVISAR)
var MOTIVO_CODIGO = 'L03';       // código de producto leído incompleto (REVISAR)
var MOTIVO_FORMATO = 'L04';      // el cliente tiene plantilla pero su archivo cambió de formato (INFO)
var LARGOS_VALIDOS_ = { ean: [8, 12, 13, 14], material_impreso: [9, 12] };

var ETIQUETAS_CANTIDAD_ = /\b(cant(idad)?|cnt|qty|unid(ades)?|u\.?\s*pedidas?|solicitad[ao]s?|pedid[ao]s?)\b/;
var ETIQUETAS_TABLA_ = /\b(c[oó]d(igo)?|sku|ean|upc|art[ií]culo|material|descrip|producto|precio|item|cant(idad)?|qty|unid(ades)?|valor|monto|total)\b/g;
var ETIQUETAS_NUMERICAS_ = /\b(cant(idad)?|qty|unid(ades)?|precio|valor|monto|total|neto|desc(uento)?s?|%|costo|p\.?\s*unit)/g;
var COLUMNAS_LIBRES_ = [
  ['cantidad', /^(cant\w*( (solicitada|pedida|comprada|ordenada|total|a despachar|oc))?|unidades( (compradas|solicitadas|pedidas))?|units?|qty|uds?|u pedidas|cnt|solicitad[oa]s?)$/],
  ['oc', /^(n|nro|numero|no)?\s*(de\s*)?(o c|oc|orden( de compra)?|pedido|po)$/],
  ['fecha_entrega', /fecha.*(entrega|despacho|recepcion)|^entrega$/],
  ['precio', /^(precio( unitario| unit| neto)?|p unit|c u( clp)?|costo( unitario)?|valor unit(ario)?)$/],
  ['total', /^(total|valorizado|subtotal|monto( total)?|total (linea|item|sell in|neto))$/],
  ['ean', /^(ean( ?13)?|upc|cod(igo)? (de )?barras?|gtin)$/],
  ['descripcion', /^(descripcion|descrip|producto|articulo|detalle|nombre)( (del )?(producto|articulo))?$/],
  ['codigo_local', /^(cod(igo)?|n|nro) (local|tienda|sucursal|bodega)( (de )?(entrega|destino))?$/],
  ['destino_texto', /^(local|tienda|sucursal|bodega|destino|lugar)( (de )?(entrega|destino))?$/],
];
var LLAVES_COLUMNA_ = ['ean', 'codigo_cliente', 'product_id', 'material_impreso'];
var FIN_TABLA_ = /^\W*(total|sub\s*-?total|neto|iva|son:|observaciones|obs\b)/i;

// \w de Python es Unicode: en JavaScript se escribe [\p{L}\p{N}_] con la bandera u.
var NUMERO_FUENTE_ = '(?<![\\p{L}\\p{N}_.,/-])\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?(?![\\p{L}\\p{N}_/-])|(?<![\\p{L}\\p{N}_.,/-])\\d+(?:[.,]\\d+)?(?![\\p{L}\\p{N}_/-])';
var NUMERO_COMPLETO_ = new RegExp('^(?:' + NUMERO_FUENTE_ + ')$', 'u');
var UNIDAD_TAMANO_ = /^\s*(ml|g|gr|grs|mg|kg|cc|oz|l|lt|un|uds?|%|fps|spf|x)\b/i;
var FECHA_LIBRE_ = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/;
var RUT_ = /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/;
var LETRAS3_ = /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/;
var LETRAS2_ = /[A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}/;

var PATRONES_OC_ = [
  '(?:orden\\s+de\\s+compra|o\\s*/\\s*c|\\bo\\.?c\\.?|purchase\\s+order|\\bpedido)\\s*(?:n[°ºo]\\.?|nro\\.?|n[uú]m(?:ero)?\\.?|#)?' +
    '\\s*[:.]?\\s*([A-Z]{0,4}-?\\d[\\d-]{3,})',
  '\\b(?:nro|n[°º])\\.?\\s*:?\\s*(\\d{5,})',
];
var PATRONES_ENTREGA_ = [
  'fecha\\s+(?:de\\s+)?(?:entrega|despacho|recepci[oó]n)[^\\d\\n]{0,20}(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4})',
  'fecha\\s+de[\\s:]*(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4})',
  '(?:entregar|despachar)\\s+(?:el|antes\\s+del?)\\s*:?\\s*(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4})',
];
var PATRONES_FECHA_OC_ = ['fecha\\s+(?:de\\s+)?(?:emisi[oó]n|oc|orden)?\\s*:\\s*(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4})'];
var PATRONES_DESTINO_ = ['(?:lugar\\s+de\\s+entrega|direcci[oó]n\\s+de\\s+(?:entrega|despacho)|despachar\\s+a|' +
  'entregar\\s+en|destino|local\\s+de\\s+entrega)\\s*:?\\s*(.+)'];
var PATRONES_LOCAL_ = ['\\b(?:local|tienda|sucursal|bodega|cd)\\s*(?:n[°º]\\.?|nro\\.?|#|:)?\\s*(\\d{2,6})\\b'];
var PATRONES_TOTAL_UNIDADES_ = ['total\\s+(?:de\\s+)?(?:cantidad|unidades|uds?)\\s*:?\\s*(\\d{1,3}(?:\\.\\d{3})+|\\d+)\\b'];

function numerosEn_(texto) {
  return String(texto).match(new RegExp(NUMERO_FUENTE_, 'gu')) || [];
}

function plano_(s) {
  return sinAcentos(String(s)).toLowerCase().replace(/\s+/g, ' ').trim();
}

function cabeceraPlana_(s) {
  return sinAcentos(String(s)).toLowerCase().replace(/°/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** fuzz.ratio de rapidfuzz. */
function ratio_(a, b) {
  return a.length + b.length ? normDist_(indel_(a, b), a.length + b.length) : 100;
}

// =========================================================================== documento universal

/** CSV/TSV exportado: casi todas las líneas tienen el mismo nº (≥2) de ; o tabuladores o |. */
function esDelimitado_(texto) {
  var lineas = texto.split(/\r\n|\n|\r/).slice(0, 30).filter(function (l) { return l.trim(); });
  if (lineas.length < 2) return false;
  return [';', '\t', '|'].some(function (sep) {
    var c = lineas.map(function (l) { return l.split(sep).length - 1; });
    return Math.min.apply(null, c) >= 2 && Math.max.apply(null, c) - Math.min.apply(null, c) <= 1;
  });
}

/** Cualquier lectura → DocumentoCrudo, sin plantilla (lectores/universal.py). */
function documentoUniversal(lectura) {
  var f = lectura.formato;
  if (f === 'xlsx') return docDesdeHojas(lectura.hojas, null, lectura.nombre, lectura.hash_md5);
  if (f === 'html') return leerHtmlTabla(lectura.texto, lectura.nombre, lectura.hash_md5);
  var lineas;
  if (f === 'texto') {
    if (esDelimitado_(lectura.texto)) return leerDelimitado(lectura.texto, lectura.nombre, lectura.hash_md5);
    lineas = textoADocumento(lectura.texto, lectura.nombre).lineas;
  } else if (f === 'pdf' || f === 'imagen') {
    lineas = lectura.lineas || [];
  } else {
    throw new Error(mensajeNoSoportado(lectura.nombre, f));
  }
  lineas = lineas.filter(function (l) { return String(l.texto).trim(); });
  if (!lineas.length) throw new Error('No se encontró texto en ' + lectura.nombre + '.');
  return { tipo: 'texto', nombre_archivo: lectura.nombre, hash_md5: lectura.hash_md5 || '', celdas: [], numeros_fila: [], lineas: lineas };
}

// =========================================================================== API

/** → {ocs, cantidad_segura: {"id|n": bool}, codigo_dudoso: {"id|n": texto}} */
function leerLibre(doc, contrato, maestro) {
  var filas = filasLibres_(doc);
  var tabla = tablaLibre_(filas, contrato);
  var texto = filas.map(function (f) { return f.texto; }).join('\n');
  var cab = cabeceraLibre_(texto.split(' | ').join(': '), contrato, doc.nombre_archivo);
  cab.totales_impresos.unidades = cab.totales_impresos.unidades || totalEnTabla_(filas);
  var agrupar = contrato.agrupar_por && (contrato.agrupar_por in tabla.columnas) ? contrato.agrupar_por : 'oc';

  var grupos = {};
  var orden = [];
  filas.forEach(function (f, i) {
    var dentro = tabla.indice !== null && i > tabla.indice && (tabla.fin === null || i < tabla.fin);
    if (tabla.indice !== null && i === tabla.indice) return;
    var r = lineaLibre_(f, tabla, contrato, maestro, dentro);
    if (!r) return;
    var clave = textoId(valorTabla_(tabla, f, agrupar)) || cab.oc || '';
    if (!(clave in grupos)) { grupos[clave] = []; orden.push(clave); }
    grupos[clave].push([r[0], r[1], f, r[2]]);
  });

  var unidos = unificarOcs_(grupos, orden);
  var lectura = { ocs: [], cantidad_segura: {}, codigo_dudoso: {} };
  unidos.orden.forEach(function (numero) {
    var lineas = unidos.grupos[numero];
    var cabecera = copiar(cab);
    cabecera.oc = ('oc' in tabla.columnas ? textoId(valorTabla_(tabla, lineas[0][2], 'oc')) : numero) || cab.oc;
    cabeceraDeColumnas_(cabecera, lineas.map(function (x) { return x[2]; }), tabla, contrato);
    lineas.forEach(function (x, k) { x[0].n = k + 1; });
    var oc = nuevaOC(contrato.cliente, contrato.version, { nombre: doc.nombre_archivo, hash_md5: doc.hash_md5 }, cabecera,
      lineas.map(function (x) { return x[0]; }), contrato.solicitante);
    oc.cabecera.extra.modo_libre = '1';
    oc.motivos.push(motivo(MOTIVO_LIBRE, SEVERIDAD.INFO, 'Formato sin plantilla: leída en modo libre (productos ' +
      'cruzados con el maestro). Revise que estén todas las líneas.'));
    var seguras = lineas.map(function (x) { return x[1]; });
    var unidades = cabecera.totales_impresos.unidades;
    var suma = oc.lineas.reduce(function (s, ln) { return s + (ln.cantidad || 0); }, 0);
    if (unidades !== null && unidades !== undefined && suma === unidades) seguras = seguras.map(function () { return true; });
    oc.lineas.forEach(function (ln, k) {
      lectura.cantidad_segura[oc.id_proceso + '|' + ln.n] = seguras[k];
      if (lineas[k][3]) lectura.codigo_dudoso[oc.id_proceso + '|' + ln.n] = lineas[k][3];
    });
    lectura.ocs.push(oc);
  });
  return lectura;
}

/**
 * Un nº de OC leído con un dígito de menos o de más en alguna fila (OCR) no parte la OC en dos: se une al nº
 * mayoritario. Solo si el largo difiere en 1 (8774871 y 8774872, consecutivas, pueden ser OC distintas de verdad).
 */
function unificarOcs_(grupos, ordenOriginal) {
  var orden = ordenOriginal.map(function (k, i) { return [k, i]; })
    .sort(function (a, b) { return grupos[b[0]].length - grupos[a[0]].length || a[1] - b[1]; }).map(function (x) { return x[0]; });
  var salida = {};
  var ordenSalida = [];
  orden.forEach(function (clave) {
    var destino = null;
    for (var i = 0; i < ordenSalida.length; i++) {
      var m = ordenSalida[i];
      if (grupos[clave].length * 3 <= salida[m].length && Math.abs(m.length - clave.length) === 1 && ratio_(m, clave) >= 85) {
        destino = m;
        break;
      }
    }
    var k = destino || clave;
    if (!(k in salida)) { salida[k] = []; ordenSalida.push(k); }
    salida[k] = salida[k].concat(grupos[clave]);
  });
  return { grupos: salida, orden: ordenSalida };
}

/** El mismo cliente (solicitante, destino, lista del maestro), pero resolviendo con todas las llaves. */
function contratoLibre(contrato) {
  var c = copiar(contrato);
  var libres = LLAVES_LIBRES.filter(function (k) { return k !== 'codigo_cliente' || contrato.lista_maestro; });
  c.llaves = [];
  contrato.llaves.concat(libres).forEach(function (k) { if (c.llaves.indexOf(k) < 0) c.llaves.push(k); });
  return c;
}

/** El contrato con que se resuelve una OC: el ampliado si se leyó en modo libre. */
function contratoParaOC(contratos, oc) {
  var c = contratos[oc.cliente];
  if (!c) throw new Error('No hay plantilla para el cliente ' + oc.cliente + '.');
  return oc.cabecera.extra && oc.cabecera.extra.modo_libre ? contratoLibre(c) : c;
}

/**
 * Después de resolver y validar: lo que el modo libre no leyó con seguridad queda para el usuario.
 * - Código de producto incompleto (OCR): aunque otra llave cruzó, se pide confirmar el producto.
 * - Cantidad sin señal fuerte: se pide confirmarla.
 */
function marcarCantidadesDudosas(lectura) {
  lectura.ocs.forEach(function (oc) {
    oc.lineas.forEach(function (ln) {
      var clave = oc.id_proceso + '|' + ln.n;
      var duda = lectura.codigo_dudoso[clave];
      if (duda && esOk(ln.estado) && ln.material) {
        ln.estado = ESTADO.REVISAR_CONFLICTO;
        ln.conflicto = 'Un código del producto no se leyó completo en la imagen.';
        if (!ln.candidatos.length) ln.candidatos = [{ material: ln.material, descripcion: ln.descriptor_maestro, via: ln.via || '', score: 1 }];
        ln.motivos.push(motivo(MOTIVO_CODIGO, SEVERIDAD.REVISAR, duda));
      }
      var segura = clave in lectura.cantidad_segura ? lectura.cantidad_segura[clave] : true;
      if (segura || ln.cantidad === null) return;
      if (esOk(ln.estado)) ln.estado = ESTADO.REVISAR_CANTIDAD;
      ln.motivos.push(motivo(MOTIVO_CANTIDAD, SEVERIDAD.REVISAR, 'Cantidad ' + ln.cantidad + ' leída de «' + ln.cantidad_texto +
        '»: confírmela o corríjala (formato sin plantilla).'));
    });
  });
}

/**
 * Cliente por su nombre en el documento (alias, nombre en Destinatarios) o por su huella COMPLETA.
 * Ante la duda (nada o empate) devuelve null y la app pregunta: nunca se adivina el cliente.
 */
function detectarClienteLibre(doc, contratos, maestro) {
  var texto = plano_(textoCompleto(doc));
  var puntajes = [];
  Object.keys(contratos).forEach(function (k) {
    var c = contratos[k];
    var nombres = [c.alias, c.cliente.replace(/_/g, ' ')];
    maestro.destinatarios.forEach(function (d) { if (d.id_origen === c.solicitante) nombres.push(d.nombre_origen); });
    nombres = nombres.filter(function (n, i) { return nombres.indexOf(n) === i; });
    var puntaje = 0;
    nombres.forEach(function (n) {
      if (n.length >= 4 && new RegExp('\\b' + escaparRegex_(plano_(n)) + '\\b').test(texto)) puntaje += 2;
    });
    // La huella solo cuenta COMPLETA: cabeceras sueltas como «Número OC» o «UPC» las usan varios clientes.
    if (c.huella.contiene.length && c.huella.contiene.every(function (h) { return texto.indexOf(plano_(h)) >= 0; })) puntaje += 1.5;
    if (puntaje) puntajes.push([c.cliente, puntaje]);
  });
  if (!puntajes.length) return null;
  puntajes.sort(function (a, b) { return b[1] - a[1]; });
  if (puntajes.length > 1 && puntajes[0][1] === puntajes[1][1]) return null;
  return puntajes[0][0];
}

// =========================================================================== filas y tabla

function celdaLibre_(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? enteroATexto_(v) : String(v);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) return v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4);
  return String(v).trim();
}

function filasLibres_(doc) {
  if (doc.tipo === 'celdas') {
    var filas = [];
    doc.celdas.forEach(function (fila, i) {
      var celdas = fila.map(function (v) { return v === null || v === undefined ? '' : celdaLibre_(v); });
      if (celdas.some(function (c) { return c; })) {
        filas.push({ texto: celdas.filter(function (c) { return c; }).join(' | '), celdas: celdas,
          fila: i < doc.numeros_fila.length ? doc.numeros_fila[i] : null, pagina: null, linea: null });
      }
    });
    return filas;
  }
  return doc.lineas.filter(function (l) { return String(l.texto).trim(); }).map(function (l) {
    return { texto: l.texto, celdas: null, fila: null, pagina: l.pagina, linea: l.n };
  });
}

/** Valor de la columna. En un pantallazo pueden caer dos celdas en la misma columna («12 | 24»): si dicen lo mismo da
 *  igual cuál es; si no, se devuelve tal cual y no se interpreta como número. */
function valorTabla_(t, f, campo) {
  var j = t.columnas[campo];
  var crudo = f.celdas !== null && j !== undefined && j < f.celdas.length ? f.celdas[j].trim() : '';
  var partes = [];
  crudo.split(' | ').forEach(function (p) { p = p.trim(); if (partes.indexOf(p) < 0) partes.push(p); });
  return partes.length === 1 ? partes[0] : crudo;
}

function tablaLibre_(filas, contrato) {
  var t = { indice: null, columnas: {}, cantidad_antes_de_descripcion: false, ordinal_cantidad: 0, fin: null };
  for (var i = 0; i < Math.min(filas.length, 200); i++) {
    var f = filas[i];
    if (f.celdas !== null) {
      var columnas = columnasLibres_(f.celdas, contrato);
      var numeros = f.celdas.filter(function (c) { return NUMERO_COMPLETO_.test(c.trim() || 'x'); }).length;
      if ('cantidad' in columnas && Object.keys(columnas).length >= 2 && numeros <= 1) {
        t.indice = i;
        t.columnas = columnas;
        break;
      }
      continue;
    }
    var p = plano_(f.texto);
    var etiquetas = {};
    var m;
    ETIQUETAS_TABLA_.lastIndex = 0;
    while ((m = ETIQUETAS_TABLA_.exec(p)) !== null) etiquetas[m[1]] = true;
    var mCant = ETIQUETAS_CANTIDAD_.exec(p);
    if (Object.keys(etiquetas).length >= 2 && mCant && numerosEn_(f.texto).length <= 1) {
      t.indice = i;
      var mDesc = /descrip|producto|art[ií]culo|detalle/.exec(p);
      t.cantidad_antes_de_descripcion = !!(mDesc && mCant.index < mDesc.index);
      var desde = mDesc && !t.cantidad_antes_de_descripcion ? mDesc.index + mDesc[0].length : 0;
      t.ordinal_cantidad = (p.slice(desde, mCant.index).match(ETIQUETAS_NUMERICAS_) || []).length;
      break;
    }
  }
  if (t.indice === null) return t;
  for (var k = t.indice + 1; k < filas.length; k++) {
    var primera = (filas[k].celdas || [filas[k].texto]).filter(function (c) { return c.trim(); })[0] || '';
    if (FIN_TABLA_.test(plano_(primera))) { t.fin = k; break; }
  }
  return t;
}

/** Campo canónico → columna. Primero los nombres del contrato (tolerando errores de OCR), después sinónimos. */
function columnasLibres_(cabecera, contrato) {
  var planos = cabecera.map(cabeceraPlana_);
  var columnas = {};
  Object.keys(contrato.campos).forEach(function (campo) {
    if (CAMPOS_LINEA.indexOf(campo) < 0 && CAMPOS_CABECERA.indexOf(campo) < 0) return;
    var objetivo = cabeceraPlana_(contrato.campos[campo]);
    var mejor = [0, null];
    planos.forEach(function (p, j) {
      if (!p) return;
      var s = ratio_(objetivo, p);
      if (s > mejor[0] || (s === mejor[0] && mejor[1] !== null && j > mejor[1])) mejor = [s, j];   // max() de Python
    });
    if (mejor[0] >= 80) columnas[campo] = mejor[1];
  });
  if (contrato.agrupar_por && !(contrato.agrupar_por in columnas)) {
    var obj = cabeceraPlana_(contrato.agrupar_por);
    for (var j = 0; j < planos.length; j++) {
      if (planos[j] && ratio_(obj, planos[j]) >= 85) { columnas[contrato.agrupar_por] = j; break; }
    }
  }
  COLUMNAS_LIBRES_.forEach(function (par) {
    if (par[0] in columnas) return;
    var usadas = Object.keys(columnas).map(function (k) { return columnas[k]; });
    for (var j = 0; j < planos.length; j++) {
      if (planos[j] && par[1].test(planos[j]) && usadas.indexOf(j) < 0) { columnas[par[0]] = j; break; }
    }
  });
  return columnas;
}

// =========================================================================== líneas

/** → [Linea, cantidad segura, duda del código] o null si la fila no es un producto. */
function lineaLibre_(f, t, contrato, maestro, dentro) {
  var lista = contrato.lista_maestro;
  var fichas = fichas_(f);
  var llaves = {};
  var usados = {};
  var sinCruce = [];
  var incompletos = [];
  if (dentro && f.celdas !== null) {
    // Columnas de producto conocidas: su valor es la llave aunque no cruce (quedará SIN_CRUCE).
    LLAVES_COLUMNA_.forEach(function (campo) {
      var valor = valorTabla_(t, f, campo);
      var largos = LARGOS_VALIDOS_[campo];
      if (valor && largos) {
        var numeros = valor.match(/\d+/g) || [];
        var valido = numeros.filter(function (x) { return largos.indexOf(x.length) >= 0; })[0] || null;
        if (valido === null && numeros.some(function (x) {
          return Math.min.apply(null, largos.map(function (n) { return Math.abs(x.length - n); })) === 1;
        })) {
          incompletos.push('«' + valor + '» (' + (contrato.campos[campo] || campo) + ')');   // le falta un dígito
        }
        valor = valido || '';
      }
      if (valor) {
        var limpio = aplicarReglas(campo === 'codigo_cliente' ? codigo(valor) : textoId(valor), contrato.normalizar[campo] || []);
        if (limpio) { llaves[campo] = limpio; usados[t.columnas[campo]] = true; }
      }
    });
  }
  fichas.forEach(function (ficha, k) {
    if (usados[k]) return;
    var valor = ficha.replace(/^[ .,;:()[\]'"]+|[ .,;:()[\]'"]+$/g, '');
    if (!/^\d+$/.test(valor) || valor.length < 4) return;
    var ean13 = valor.padStart(13, '0').slice(-13);
    if ([12, 13, 14].indexOf(valor.length) >= 0 && maestro.buscar('ean', ean13).length) {
      if (!('ean' in llaves)) llaves.ean = ean13;
    } else if ([9, 12].indexOf(valor.length) >= 0 && maestro.buscar('material_impreso', valor).length) {
      if (!('material_impreso' in llaves)) llaves.material_impreso = valor;
    } else if (lista && valor.length >= 5 && maestro.buscar('codigo_cliente', valor, lista).length) {
      if (!('codigo_cliente' in llaves)) llaves.codigo_cliente = codigo(valor);
    } else {
      if (valor.length >= 5) sinCruce.push([k, valor]);
      return;
    }
    usados[k] = true;
  });

  if (!Object.keys(llaves).length) {
    if (!(dentro && sinCruce.length && LETRAS3_.test(f.texto))) return null;
    sinCruce.slice(0, 2).forEach(function (p) {      // producto que no cruza: se conserva para que quede SIN_CRUCE
      var campo = p[1].length === 13 ? 'ean' : (p[1].length === 9 || p[1].length === 12) ? 'material_impreso' : 'codigo_cliente';
      if (!(campo in llaves)) llaves[campo] = campo === 'codigo_cliente' ? codigo(p[1]) : p[1];
      usados[p[0]] = true;
    });
  } else {
    sinCruce.forEach(function (p) { usados[p[0]] = true; });
  }

  var c = cantidadLibre_(f, fichas, usados, t, llaves, maestro, contrato);
  var descripcion = ('descripcion' in t.columnas ? valorTabla_(t, f, 'descripcion')
    : fichas.filter(function (v) { return LETRAS2_.test(v); }).join(' ')).slice(0, 120);
  var ln = nuevaLinea(0, { fila: f.fila, pagina: f.pagina, linea: f.linea, texto: f.texto.slice(0, 300) }, {
    ean: llaves.ean || null, material_impreso: llaves.material_impreso || null, codigo_cliente: llaves.codigo_cliente || null,
    descripcion: descripcion, cantidad: c[0], cantidad_texto: c[1],
  });
  var duda = incompletos.length ? 'El código ' + incompletos.join(', ') + ' no se leyó completo (¿imagen poco nítida?). ' +
    'Confirme que el producto es el correcto.' : null;
  return [ln, c[2], duda];
}

/** Trozos de la fila: celdas (tabla) o palabras (texto). Los identificadores se limpian («8470…0.0»). */
function fichas_(f) {
  if (f.celdas !== null) {
    return f.celdas.map(function (c) { return /^'?\d+(\.0)?$/.test(c.trim()) ? (textoId(c.replace(/^'/, '')) || '') : c; });
  }
  return f.texto.split(/\s+/).filter(Boolean);
}

/** → [cantidad, texto original, ¿segura?] */
function cantidadLibre_(f, fichas, usados, t, llaves, maestro, contrato) {
  if (f.celdas !== null && 'cantidad' in t.columnas) {
    var crudo = valorTabla_(t, f, 'cantidad');
    var cantidad = entero(crudo, contrato.numero_formato);
    var precio = decimal(valorTabla_(t, f, 'precio'), contrato.numero_formato);
    var total = decimal(valorTabla_(t, f, 'total'), contrato.numero_formato);
    // Segunda señal si la fila trae precio y total: cantidad × precio debe dar el total de la línea.
    var cuadra = precio === null || total === null || cantidad === null ||
      Math.abs(cantidad * precio - total) <= Math.max(1, 0.01 * Math.abs(total));
    return [cantidad, crudo, cantidad !== null && cuadra];
  }
  var candidatos = numerosFila_(fichas, usados);
  if (!candidatos.length) return [null, '', false];
  var pvl = pvlLlaves_(llaves, maestro);

  // cantidad × precio = total en la misma fila (la señal más fuerte cuando no hay columna)
  for (var i = 0; i < candidatos.length; i++) {
    for (var j = 0; j < candidatos.length; j++) {
      var a = candidatos[i][1];
      var b = candidatos[j][1];
      if (i === j || a <= 0 || b <= 0 || a !== Math.trunc(a)) continue;
      var producto = candidatos.some(function (x, k) {
        return k !== i && k !== j && Math.abs(a * b - x[1]) <= Math.max(1, 0.01 * x[1]);
      });
      if (producto && (pvl === null || Math.abs(logRatio_(b, pvl)) <= Math.abs(logRatio_(a, pvl)))) {
        return [Math.trunc(a), candidatos[i][2], true];
      }
    }
  }
  var enteros = candidatos.filter(function (x) { return x[1] === Math.trunc(x[1]) && x[1] > 0; });
  if (enteros.length === 1 && candidatos.length === 1) return [Math.trunc(enteros[0][1]), enteros[0][2], true];
  if (!enteros.length) return [null, candidatos.map(function (x) { return x[2]; }).join(' '), false];
  // Sin señal fuerte: la posición que indica la cabecera (o la primera tras la descripción); a revisar.
  var ultima = -1;
  fichas.forEach(function (v, k) { if (LETRAS2_.test(v)) ultima = k; });
  var orden = enteros.filter(function (x) { return t.cantidad_antes_de_descripcion ? x[0] < ultima : x[0] > ultima; });
  if (!orden.length) orden = enteros;
  var elegido = orden[Math.min(t.ordinal_cantidad, orden.length - 1)];
  if (pvl !== null && Math.abs(logRatio_(elegido[1], pvl)) < 0.25 && orden.length > 1) {
    elegido = orden.filter(function (x) { return x !== elegido; })[0] || elegido;     // eso era el precio
  }
  return [Math.trunc(elegido[1]), elegido[2], false];
}

/** [posición, valor, texto] de los números de la fila que no son códigos, fechas, RUT ni tamaños («250 ML»). */
function numerosFila_(fichas, usados) {
  var salida = [];
  fichas.forEach(function (v, k) {
    if (usados[k] || !v || FECHA_LIBRE_.test(v) || RUT_.test(v)) return;
    var siguiente = k + 1 < fichas.length ? fichas[k + 1] : '';
    var anterior = k > 0 ? fichas[k - 1] : '';
    if (UNIDAD_TAMANO_.test(siguiente) || /(spf|fps|x)$/i.test(anterior)) return;
    var limpio = v.trim().replace(/^\$+/, '').trim();
    if (!NUMERO_COMPLETO_.test(limpio)) return;
    if (/^\d+$/.test(limpio) && limpio.length >= 7) return;     // código o teléfono que no cruzó: no es una cantidad
    var valor = decimal(limpio, 'cl');
    if (valor !== null) salida.push([k, valor, v]);
  });
  return salida;
}

function pvlLlaves_(llaves, maestro) {
  var campos = Object.keys(llaves);
  for (var i = 0; i < campos.length; i++) {
    var materiales = campos[i] !== 'codigo_cliente' ? maestro.buscar(campos[i], llaves[campos[i]], null) : [];
    if (materiales.length === 1) {
      var pvl = maestro.productos[materiales[0]].pvl;
      return pvl === undefined ? null : pvl;
    }
  }
  return null;
}

function logRatio_(a, b) {
  return Math.log(Math.max(a, 1e-9) / Math.max(b, 1e-9));
}

// =========================================================================== cabecera

function buscarLibre_(patrones, texto) {
  for (var i = 0; i < patrones.length; i++) {
    if (!patrones[i]) continue;
    var m = new RegExp(patrones[i], 'im').exec(texto);
    if (m && m.length > 1 && m[1]) return m[1].trim();
  }
  return null;
}

function fechaLibre_(valor, contrato) {
  if (!valor) return null;
  var v = valor.replace(/\./g, '/').replace(/-/g, '/');
  return fecha(valor, contrato.fecha_formato) || fecha(v, '%d/%m/%Y') || fecha(v, '%d/%m/%y');
}

function cabeceraLibre_(texto, contrato, nombreArchivo) {
  var cab = nuevaCabecera();
  var rc = {};
  Object.keys(contrato.cabecera).forEach(function (k) {
    if (contrato.cabecera[k].indexOf('etiqueta:') !== 0) rc[k] = contrato.cabecera[k];
  });
  cab.oc = buscarLibre_([rc.oc || ''].concat(PATRONES_OC_), texto);
  if (!cab.oc && contrato.oc_desde_nombre_archivo) {
    var m = new RegExp(contrato.oc_desde_nombre_archivo).exec(nombreArchivo);
    cab.oc = m ? m[1] : null;
  }
  if (!cab.oc) cab.oc = buscarLibre_(PATRONES_OC_, nombreArchivo);
  cab.oc = cab.oc ? textoId(cab.oc) : null;
  cab.fecha_entrega = fechaLibre_(buscarLibre_([rc.fecha_entrega || ''].concat(PATRONES_ENTREGA_), texto), contrato);
  cab.fecha_oc = fechaLibre_(buscarLibre_([rc.fecha_oc || ''].concat(PATRONES_FECHA_OC_), texto), contrato);
  cab.destino_texto = (buscarLibre_(PATRONES_DESTINO_, texto) || '').slice(0, 150).trim();
  cab.codigo_local = buscarLibre_(PATRONES_LOCAL_, texto);
  cab.totales_impresos = { items: null, unidades: entero(buscarLibre_(PATRONES_TOTAL_UNIDADES_, texto) || ''), neto: null };
  return cab;
}

/** Datos de cabecera repetidos en cada fila de la tabla (Falabella, Paris, Ripley…). */
function cabeceraDeColumnas_(cab, filas, t, contrato) {
  function primero(campo) {
    for (var i = 0; i < filas.length; i++) { var v = valorTabla_(t, filas[i], campo); if (v) return v; }
    return '';
  }
  var v;
  if ((v = primero('fecha_entrega'))) cab.fecha_entrega = fechaLibre_(v, contrato) || cab.fecha_entrega;
  if ((v = primero('fecha_oc'))) cab.fecha_oc = fechaLibre_(v, contrato) || cab.fecha_oc;
  if ((v = primero('codigo_local'))) cab.codigo_local = codigo(v);
  if ((v = primero('destino_texto'))) cab.destino_texto = v.slice(0, 150);
}

/** «TOTAL ITEM   TOTAL CANTIDAD   TOTAL NETO» y en la fila siguiente «2   3.708   49.038.782». */
function totalEnTabla_(filas) {
  for (var i = 0; i < filas.length - 1; i++) {
    var p = plano_(filas[i].texto);
    var etiquetas = [];
    var re = /total\s+(\w+)/g;
    var m;
    while ((m = re.exec(p)) !== null) etiquetas.push(m[1]);
    if (etiquetas.length < 2) continue;
    var idx = -1;
    for (var k = 0; k < etiquetas.length; k++) if (/^(cant|unid)/.test(etiquetas[k])) { idx = k; break; }
    var valores = numerosEn_(filas[i + 1].texto);
    if (idx >= 0 && valores.length === etiquetas.length) return entero(valores[idx]);
  }
  return null;
}
