/**
 * Modelo canónico de Orden de Compra (OC) — réplica de modelo.py y contratos.py como objetos JSON simples.
 *
 * OC = {
 *   id_proceso, cliente, contrato_version,
 *   archivo: { nombre, ruta, hash_md5 },
 *   cabecera: { oc, fecha_oc, fecha_entrega, destino_texto, codigo_local, totales_impresos: {items, unidades, neto}, extra },
 *   lineas: [Linea], solicitante, destino_id, destino_nombre, fecha_preferente, oai, motivos: [Motivo]
 * }
 * Linea = { n, origen: {fila, pagina, linea, texto}, ean, codigo_cliente, product_id, material_impreso, descripcion,
 *           cantidad, cantidad_texto, precio, material, descriptor_maestro, via, candidatos, conflicto, estado,
 *           motivos, recordar_equivalencia }
 * Motivo = { codigo, severidad, mensaje }  ·  Candidato = { material, descripcion, via, score }
 *
 * Flujo de estados: mapeador → PENDIENTE · resolvedor → OK_AUTO | OK_APRENDIDO | SIN_CRUCE | REVISAR_CONFLICTO ·
 * validador → puede bajar a REVISAR_CANTIDAD · usuario → OK_MANUAL | OMITIDA. Solo las OK_* van al CSV.
 */

var CAMPOS_CABECERA = ['oc', 'fecha_oc', 'fecha_entrega', 'destino_texto', 'codigo_local'];
var CAMPOS_LINEA = ['ean', 'codigo_cliente', 'product_id', 'material_impreso', 'descripcion', 'cantidad', 'precio'];
var LLAVES_VALIDAS = ['ean', 'codigo_cliente', 'product_id', 'material_impreso'];
var TIPOS_LECTOR = ['tabla_excel', 'documento_excel', 'html_xls', 'pdf_texto', 'pdf_imagen'];

/** Completa un contrato con los valores por defecto del esquema (contratos.py) y lo valida. */
function normalizarContrato(c) {
  if (!c || !c.cliente) throw new Error('El contrato no tiene «cliente».');
  if (!c.alias) throw new Error('El contrato de ' + c.cliente + ' no tiene «alias».');
  if (!c.solicitante) throw new Error('El contrato de ' + c.cliente + ' no tiene «solicitante».');
  if (!c.csv_prefijo) throw new Error('El contrato de ' + c.cliente + ' no tiene «csv_prefijo».');
  if (TIPOS_LECTOR.indexOf(c.lector) < 0) throw new Error('Lector desconocido en ' + c.cliente + ': ' + c.lector);
  var d = c.destino || {};
  var r = {
    cliente: String(c.cliente),
    alias: String(c.alias),
    version: c.version || 1,
    activo: c.activo !== false,
    solicitante: String(c.solicitante),
    lista_maestro: c.lista_maestro || null,
    csv_prefijo: String(c.csv_prefijo),
    huella: { ext: (c.huella && c.huella.ext) || [], contiene: (c.huella && c.huella.contiene) || [],
      nombre_archivo: (c.huella && c.huella.nombre_archivo) || null },
    lector: c.lector,
    hoja: c.hoja || null,
    campos: c.campos || {},
    cabecera: c.cabecera || {},
    fila_regex: c.fila_regex || null,
    totales: c.totales || {},
    normalizar: c.normalizar || {},
    fecha_formato: c.fecha_formato || null,
    numero_formato: c.numero_formato === 'us' ? 'us' : 'cl',
    llaves: c.llaves || ['ean', 'codigo_cliente'],
    agrupar_por: c.agrupar_por || null,
    destino: { modo: d.modo || 'UNICO', id_destino: d.id_destino != null ? String(d.id_destino) : null,
      campo: d.campo || null, mapa: d.mapa || {}, por_defecto: d.por_defecto != null ? String(d.por_defecto) : null },
    pedir_al_usuario: c.pedir_al_usuario || [],
    oc_desde_nombre_archivo: c.oc_desde_nombre_archivo || null,
    unidades: c.unidades || {},
    reglas: c.reglas || {},
  };
  r.llaves.forEach(function (k) {
    if (LLAVES_VALIDAS.indexOf(k) < 0) throw new Error('Llave desconocida en ' + c.cliente + ': ' + k);
  });
  return r;
}

function nuevoId_() {
  var s = '';
  for (var i = 0; i < 12; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

function nuevaLinea(n, origen, datos) {
  var ln = {
    n: n, origen: origen || { fila: null, pagina: null, linea: null, texto: '' },
    ean: null, codigo_cliente: null, product_id: null, material_impreso: null, descripcion: '',
    cantidad: null, cantidad_texto: '', precio: null,
    material: null, descriptor_maestro: '', via: null, candidatos: [], conflicto: null,
    estado: ESTADO.PENDIENTE, motivos: [], recordar_equivalencia: false,
  };
  Object.keys(datos || {}).forEach(function (k) { ln[k] = datos[k]; });
  return ln;
}

function nuevaCabecera(datos) {
  var cab = { oc: null, fecha_oc: null, fecha_entrega: null, destino_texto: '', codigo_local: null,
    totales_impresos: { items: null, unidades: null, neto: null }, extra: {} };
  Object.keys(datos || {}).forEach(function (k) { cab[k] = datos[k]; });
  return cab;
}

function nuevaOC(cliente, version, archivo, cabecera, lineas, solicitante) {
  return {
    id_proceso: nuevoId_(), cliente: cliente, contrato_version: version || 1,
    archivo: { nombre: archivo.nombre, ruta: archivo.ruta || '', hash_md5: archivo.hash_md5 || '' },
    cabecera: cabecera || nuevaCabecera(), lineas: lineas || [], solicitante: solicitante || null,
    destino_id: null, destino_nombre: '', fecha_preferente: null, oai: false, motivos: [],
  };
}

function motivo(codigoMotivo, severidad, mensaje) {
  return { codigo: codigoMotivo, severidad: severidad, mensaje: mensaje };
}

function esOk(estado) {
  return ESTADOS_OK.indexOf(estado) >= 0;
}

function vaAlCsv(ln) {
  return esOk(ln.estado) && !!ln.material && (ln.cantidad || 0) >= 0;
}

function lineasParaCsv(oc) {
  return oc.lineas.filter(vaAlCsv);
}

function ocBloqueada(oc) {
  return oc.motivos.some(function (m) { return m.severidad === SEVERIDAD.BLOQUEA; });
}

function nExcepciones(oc) {
  return oc.lineas.filter(function (ln) { return !esOk(ln.estado) && ln.estado !== ESTADO.OMITIDA; }).length;
}

function semaforo(oc) {
  if (ocBloqueada(oc)) return 'ROJO';
  return nExcepciones(oc) ? 'AMBAR' : 'VERDE';
}

function copiar(obj) {
  return JSON.parse(JSON.stringify(obj));
}
