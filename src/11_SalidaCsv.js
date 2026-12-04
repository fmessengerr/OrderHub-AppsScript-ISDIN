/**
 * CSV de carga SAP (16 posiciones) y su verificador independiente (réplica de salida_csv.py y verificador_csv.py).
 *
 * Reglas verificadas en los CSV históricos de Order Hub:
 * - sin cabecera, separador ";", fin de línea CRLF, SIN salto final, SIN BOM
 * - campo 1 = contador de pedido correlativo en TODO el archivo; sube con cada OC y cada 13 líneas
 * - posiciones 10, 20, … reinician en cada pedido
 * - [contador, "", ZDIC, Z005, 10, 00, solicitante, destino, OC, dd.mm.aaaa, "", "", posición, material, "", cantidad]
 */

function celdaCsv_(valor) {
  var s = valor === null || valor === undefined ? '' : String(valor);
  if (s.indexOf(SAP.separador) >= 0 || s.indexOf('"') >= 0) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** Agrupa las líneas exportables de cada OC en pedidos de ≤ 13 líneas: [[oc, {contador, oc, lineas}]]. */
function dividirEnPedidos(ocs, contadorInicial) {
  var resultado = [];
  var contador = contadorInicial || 1;
  ocs.forEach(function (oc) {
    var lineas = lineasParaCsv(oc);
    for (var i = 0; i < lineas.length; i += SAP.max_lineas_pedido) {
      var bloque = lineas.slice(i, i + SAP.max_lineas_pedido);
      var filas = bloque.map(function (ln, j) {
        return [SAP.posicion_inicial + j * SAP.incremento_posicion, ln.material, ln.cantidad || 0];
      });
      resultado.push([oc, { contador: contador, oc: oc.cabecera.oc || '', lineas: filas }]);
      contador++;
    }
  });
  return resultado;
}

function validarOcExportable(oc) {
  var faltan = [['solicitante', oc.solicitante], ['destino_id', oc.destino_id], ['oc', oc.cabecera.oc]]
    .filter(function (p) { return !p[1]; }).map(function (p) { return p[0]; });
  if (!(oc.fecha_preferente || oc.cabecera.fecha_entrega)) faltan.push('fecha');
  if (faltan.length) throw new Error('OC ' + (oc.cabecera.oc || '?') + ' (' + oc.cliente + '): faltan ' + faltan.join(', '));
  if (ocBloqueada(oc)) {
    throw new Error('OC ' + oc.cabecera.oc + ' bloqueada: ' + oc.motivos.map(function (m) { return m.mensaje; }).join('; '));
  }
}

/** {contenido, pedidos}. Lanza un error si alguna OC no es exportable. */
function generarCsv(ocs) {
  ocs.forEach(validarOcExportable);
  var filas = [];
  var pedidos = [];
  dividirEnPedidos(ocs).forEach(function (par) {
    var oc = par[0];
    var pedido = par[1];
    pedidos.push(pedido);
    var f = fechaDMA(oc.fecha_preferente || oc.cabecera.fecha_entrega, '.');
    pedido.lineas.forEach(function (l) {
      var campos = [pedido.contador, '', SAP.clase_pedido, SAP.org_ventas, SAP.canal, SAP.sector, oc.solicitante,
        oc.destino_id, oc.cabecera.oc, f, '', '', l[0], l[1], '', l[2]];
      filas.push(campos.map(celdaCsv_).join(SAP.separador));
    });
  });
  return { contenido: filas.join(SAP.fin_de_linea), pedidos: pedidos };
}

/** Mismo patrón que Order Hub: PREFIJO + OCs unidas por "_" (tope 8, luego "_yNmas"). */
function nombreCsv(prefijo, ocs, maxOcs) {
  maxOcs = maxOcs || 8;
  var lista = [];
  ocs.forEach(function (oc) {
    if (lineasParaCsv(oc).length && lista.indexOf(oc.cabecera.oc) < 0) lista.push(oc.cabecera.oc);
  });
  var sufijo = lista.length > maxOcs ? lista.slice(0, maxOcs).join('_') + '_y' + (lista.length - maxOcs) + 'mas' : lista.join('_');
  return prefijo + sufijo + '.csv';
}

// =========================================================================== verificador independiente
// Segunda implementación de las reglas del archivo: NO usa SAP ni generarCsv. Relee el texto producido y lo contrasta
// con la especificación del challenge. Si el generador tuviera un error, el verificador no lo heredaría.

var VERIF_ = { campos: 16, fijos: { 3: 'ZDIC', 4: 'Z005', 5: '10', 6: '00' }, vacios: [2, 11, 12, 15], maxLineas: 13, paso: 10 };

function verificarCsv(contenido, maestro, ocs) {
  var inf = { ok: true, filas: 0, pedidos: 0, ocs: [], unidades: 0, hallazgos: [] };
  function error(fila, campo, mensaje) { inf.hallazgos.push({ fila: fila, campo: campo, severidad: 'ERROR', mensaje: mensaje }); inf.ok = false; }
  function aviso(fila, campo, mensaje) { inf.hallazgos.push({ fila: fila, campo: campo, severidad: 'ADVERTENCIA', mensaje: mensaje }); }

  var texto = contenido;
  if (texto.charCodeAt(0) === 0xfeff) {
    error(null, 'codificacion', 'El archivo empieza con BOM; los CSV de carga SAP no lo llevan.');
    texto = texto.slice(1);
  }
  if (!texto) { error(null, 'archivo', 'El CSV está vacío.'); return inf; }
  if (/[\n\r]$/.test(texto)) error(null, 'fin_de_linea', 'El archivo termina con un salto de línea (los de Order Hub no).');
  if (/(^|[^\r])\n/.test(texto)) error(null, 'fin_de_linea', 'Hay saltos de línea sin CR: deben ser CRLF.');
  if (/^\D/.test(texto)) error(null, 'cabecera', 'La primera fila no es de datos: el CSV de carga va sin cabecera.');

  var filas = texto.replace(/\r\n/g, '\n').split('\n').map(function (f) { return f.split(';'); });
  inf.filas = filas.length;
  var contadorPrevio = 0, posicionPrevia = 0, lineasPedido = 0, clavePedido = null;
  filas.forEach(function (c, k) {
    var i = k + 1;
    if (c.length !== VERIF_.campos) { error(i, 'fila', 'La fila ' + i + ' tiene ' + c.length + ' campos (deben ser 16).'); return; }
    Object.keys(VERIF_.fijos).forEach(function (pos) {
      if (c[pos - 1] !== VERIF_.fijos[pos]) error(i, 'posicion_' + pos, 'Fila ' + i + ': posición ' + pos + ' = «' + c[pos - 1] + '» (debe ser «' + VERIF_.fijos[pos] + '»).');
    });
    VERIF_.vacios.forEach(function (pos) {
      if (c[pos - 1] !== '') error(i, 'posicion_' + pos, 'Fila ' + i + ': la posición ' + pos + ' debe ir vacía.');
    });
    if (!/^\d+$/.test(c[15])) {
      error(i, 'cantidad', 'Fila ' + i + ': cantidad «' + c[15] + '» debe ser un entero ≥ 0 (sin decimales ni signos).');
    } else {
      if (Number(c[15]) === 0) aviso(i, 'cantidad', 'Fila ' + i + ': línea con cantidad 0.');
      inf.unidades += Number(c[15]);
    }
    if (!/^(\d{9}|\d{12})$/.test(c[13])) error(i, 'material', 'Fila ' + i + ': material «' + c[13] + '» debe tener 9 o 12 dígitos (sin «.0» ni notación científica).');
    else if (maestro && !maestro.existeMaterial(c[13])) error(i, 'material', 'Fila ' + i + ': el material ' + c[13] + ' no existe en el maestro de productos.');
    var mf = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(c[9]);
    if (!mf || !isoFecha_(Number(mf[3]), Number(mf[2]), Number(mf[1]))) error(i, 'fecha', 'Fila ' + i + ': fecha «' + c[9] + '» debe ser una fecha válida dd.mm.aaaa.');
    [[7, 'solicitante'], [8, 'destinatario']].forEach(function (p) {
      if (!/^\d+$/.test(c[p[0] - 1])) error(i, p[1], 'Fila ' + i + ': ' + p[1] + ' «' + c[p[0] - 1] + '» debe ser numérico.');
    });
    if (!c[8].trim()) error(i, 'oc', 'Fila ' + i + ': falta el número de OC (posición 9).');
    else if (inf.ocs.indexOf(c[8]) < 0) inf.ocs.push(c[8]);

    if (!/^\d+$/.test(c[0])) { error(i, 'contador', 'Fila ' + i + ': el contador de pedido «' + c[0] + '» no es un número.'); return; }
    var contador = Number(c[0]);
    var clave = [c[6], c[7], c[8], c[9]].join('|');
    if (contador !== contadorPrevio) {
      if (contador !== contadorPrevio + 1) error(i, 'contador', 'Fila ' + i + ': el contador salta de ' + contadorPrevio + ' a ' + contador + '.');
      contadorPrevio = contador; posicionPrevia = 0; lineasPedido = 0; clavePedido = clave;
      inf.pedidos++;
    } else if (clave !== clavePedido) {
      error(i, 'pedido', 'Fila ' + i + ': el pedido ' + contador + ' mezcla OC, destino o fecha distintos.');
    }
    lineasPedido++;
    if (lineasPedido > VERIF_.maxLineas) error(i, 'pedido', 'Fila ' + i + ': el pedido ' + contador + ' supera el tope de 13 líneas.');
    var posicion = /^\d+$/.test(c[12]) ? Number(c[12]) : null;
    if (posicion !== posicionPrevia + VERIF_.paso) error(i, 'posicion', 'Fila ' + i + ': posición ' + c[12] + ' (esperada ' + (posicionPrevia + VERIF_.paso) + ').');
    posicionPrevia = posicion !== null ? posicion : posicionPrevia + VERIF_.paso;
  });

  if (ocs) {
    var cuenta = {};
    ocs.forEach(function (oc) {
      lineasParaCsv(oc).forEach(function (ln) {
        var k = oc.cabecera.oc + '|' + ln.material + '|' + (ln.cantidad || 0);
        cuenta[k] = (cuenta[k] || 0) + 1;
      });
    });
    filas.forEach(function (c) {
      if (c.length !== VERIF_.campos || !/^\d+$/.test(c[15])) return;
      var k = c[8] + '|' + c[13] + '|' + Number(c[15]);
      cuenta[k] = (cuenta[k] || 0) - 1;
    });
    Object.keys(cuenta).forEach(function (k) {
      var p = k.split('|');
      if (cuenta[k] > 0) error(null, 'contenido', 'Falta en el CSV: OC ' + p[0] + ', material ' + p[1] + ', cantidad ' + p[2] + ' (' + cuenta[k] + ' vez/veces).');
      if (cuenta[k] < 0) error(null, 'contenido', 'Sobra en el CSV: OC ' + p[0] + ', material ' + p[1] + ', cantidad ' + p[2] + ' (' + (-cuenta[k]) + ' vez/veces).');
    });
  }
  inf.resumen = resumenVerificacion_(inf);
  return inf;
}

function resumenVerificacion_(inf) {
  function n(c, s, p) { return miles(c) + ' ' + (c === 1 ? s : p); }
  if (inf.ok) {
    return 'CSV verificado ✅ · ' + n(inf.filas, 'línea', 'líneas') + ' · ' + n(inf.pedidos, 'pedido SAP', 'pedidos SAP') +
      ' · ' + inf.ocs.length + ' OC · ' + n(inf.unidades, 'unidad', 'unidades');
  }
  var errores = inf.hallazgos.filter(function (h) { return h.severidad === 'ERROR'; });
  return 'CSV con ' + n(errores.length, 'error', 'errores') + ': ' + errores.slice(0, 3).map(function (h) { return h.mensaje; }).join('; ');
}
