/**
 * Decisiones humanas sobre una OC en revisión (réplica de decisiones.py). La interfaz SOLO cambia estados con estas
 * funciones, que corren en el servidor: así no puede saltarse las reglas.
 * - un material manual SIEMPRE existe en el maestro (V11, bug B6 del original)
 * - omitir exige motivo (queda en Lineas_Revision)
 * - toda acción deja un motivo INFO de usuario; se conserva solo la ÚLTIMA decisión:
 *     U01 omitida · U02 corregida/confirmada · U03 destino elegido · U04 no cargada (queda en revisión, el resto va a SAP)
 */

var NO_CARGADA = 'U04';

function ErrorDecision(mensaje) {
  var e = new Error(mensaje);
  e.name = 'ErrorDecision';
  return e;
}

function lineaN_(oc, n) {
  for (var i = 0; i < oc.lineas.length; i++) if (oc.lineas[i].n === n) return oc.lineas[i];
  throw ErrorDecision('La línea ' + n + ' no existe en la OC ' + oc.cabecera.oc);
}

function registrar_(ln, cod, mensaje) {
  ln.motivos = ln.motivos.filter(function (m) { return m.codigo[0] !== 'U'; });
  ln.motivos.push(motivo(cod, SEVERIDAD.INFO, mensaje));
}

function enteroDecision_(cantidad) {
  if (typeof cantidad === 'string' && /^\s*\d+\s*$/.test(cantidad)) cantidad = Number(cantidad);
  if (typeof cantidad !== 'number' || !Number.isInteger(cantidad) || cantidad < 0) {
    throw ErrorDecision('La cantidad debe ser un número entero igual o mayor que 0.');
  }
  return cantidad;
}

/** Fija material y cantidad validados → OK_MANUAL (resuelve un SIN_CRUCE / conflicto, corrige o recupera). */
function corregirLinea(oc, n, material, cantidad, maestro, recordar) {
  var ln = lineaN_(oc, n);
  var mat = material !== null && material !== undefined && material !== '' ? textoId(material) : null;
  if (!mat) throw ErrorDecision('Indique un material (elija un candidato o escríbalo).');
  if (!maestro.existeMaterial(mat)) throw ErrorDecision('El material ' + mat + ' no existe en el maestro de productos. Revise el número.');
  var cant = enteroDecision_(cantidad);
  var cambios = [];
  if (mat !== ln.material) cambios.push('material ' + (ln.material || '—') + ' → ' + mat);
  if (cant !== ln.cantidad) cambios.push('cantidad ' + (ln.cantidad !== null ? ln.cantidad : '?') + ' → ' + cant);
  ln.material = mat;
  ln.cantidad = cant;
  ln.descriptor_maestro = maestro.productos[mat].descriptor;
  ln.via = 'manual';
  ln.conflicto = null;
  ln.estado = ESTADO.OK_MANUAL;
  ln.recordar_equivalencia = !!recordar;
  var detalle = cambios.length ? cambios.join(', ') : 'confirmado material ' + mat + ' y cantidad ' + cant;
  registrar_(ln, 'U02', 'Corregida por el usuario: ' + detalle + (recordar ? '; se recordará para próximas OC.' : '.'));
  return ln;
}

function asignarMaterial(oc, n, material, maestro, recordar) {
  var ln = lineaN_(oc, n);
  if (ln.cantidad === null) throw ErrorDecision('La línea ' + n + ' no tiene una cantidad legible: ingrésela junto con el material.');
  return corregirLinea(oc, n, material, ln.cantidad, maestro, recordar);
}

function elegirCandidato(oc, n, material, maestro, recordar) {
  var ln = lineaN_(oc, n);
  var m = textoId(material);
  if (!ln.candidatos.some(function (c) { return c.material === m; })) {
    throw ErrorDecision('«' + material + '» no es uno de los candidatos propuestos para la línea ' + n + '.');
  }
  return asignarMaterial(oc, n, material, maestro, recordar);
}

function editarCantidad(oc, n, cantidad) {
  var ln = lineaN_(oc, n);
  var cant = enteroDecision_(cantidad);
  var anterior = ln.cantidad;
  ln.cantidad = cant;
  if (ln.material && ln.estado !== ESTADO.OMITIDA && ln.estado !== ESTADO.SIN_CRUCE && ln.estado !== ESTADO.REVISAR_CONFLICTO) {
    ln.estado = ESTADO.OK_MANUAL;
  }
  registrar_(ln, 'U02', 'Corregida por el usuario: cantidad ' + (anterior !== null ? anterior : '?') + ' → ' + cant +
    ' (en la OC: «' + ln.cantidad_texto + '»).');
  return ln;
}

function aceptarCantidad(oc, n) {
  var ln = lineaN_(oc, n);
  if (ln.estado !== ESTADO.REVISAR_CANTIDAD || !ln.material || ln.cantidad === null) {
    throw ErrorDecision('La línea ' + n + ' no tiene una cantidad pendiente de confirmar.');
  }
  ln.estado = ESTADO.OK_MANUAL;
  registrar_(ln, 'U02', 'Corregida por el usuario: confirmada la cantidad ' + ln.cantidad + '.');
  return ln;
}

function omitirLinea(oc, n, motivoTexto) {
  var ln = lineaN_(oc, n);
  motivoTexto = String(motivoTexto || '').trim();
  if (!motivoTexto) throw ErrorDecision('Escriba por qué se omite la línea (queda en el registro de auditoría).');
  ln.estado = ESTADO.OMITIDA;
  ln.recordar_equivalencia = false;
  registrar_(ln, 'U01', 'Omitida por el usuario: ' + motivoTexto + '.');
  return ln;
}

function esPendiente(ln) {
  return ESTADOS_PENDIENTES.indexOf(ln.estado) >= 0;
}

function pendientes(oc) {
  return oc.lineas.filter(esPendiente);
}

/** Por qué la línea no se cargó, en palabras para el cliente. */
function motivoRechazo(ln) {
  var m = ln.motivos.filter(function (x) { return x.codigo[0] !== 'U' && x.severidad !== SEVERIDAD.INFO; })[0];
  if (m) return m.mensaje;
  var previo = ln.motivos.filter(function (x) { return x.codigo === 'U01' || x.codigo === NO_CARGADA; })[0];
  if (!previo) return 'quedó en revisión';
  var i = previo.mensaje.indexOf(': ');
  return i >= 0 ? previo.mensaje.slice(i + 2) : previo.mensaje;
}

/** Las líneas en revisión no frenan la OC: quedan fuera del CSV con su motivo y el resto se carga (ISDIN, Q&A 04/11). */
function noCargarPendientes(oc) {
  var pend = pendientes(oc);
  if (!pend.length) throw ErrorDecision('Esta OC no tiene líneas en revisión.');
  if (!oc.lineas.some(vaAlCsv)) throw ErrorDecision('Ninguna línea de esta OC está lista: no hay nada que cargar a SAP.');
  pend.forEach(function (ln) {
    var razon = motivoRechazo(ln);
    ln.estado = ESTADO.OMITIDA;
    ln.recordar_equivalencia = false;
    registrar_(ln, NO_CARGADA, 'No cargada a SAP: ' + razon);
  });
  return pend.map(function (ln) { return ln.n; });
}

function lineasNoCargadas(oc) {
  return oc.lineas.filter(function (ln) {
    return ln.estado === ESTADO.OMITIDA && ln.motivos.some(function (m) { return m.codigo === 'U01' || m.codigo === NO_CARGADA; });
  });
}

/** Datos que el archivo no trae (Mediven/MELI sin nº de OC) o que decide el usuario (fecha, OAI). */
function completarCabeceraOC(oc, numeroOc, fechaPreferente, oai) {
  if (numeroOc !== null && numeroOc !== undefined) {
    var valor = textoId(numeroOc);
    if (!valor) throw ErrorDecision('El número de OC no puede quedar vacío.');
    oc.cabecera.oc = valor;
    oc.motivos = oc.motivos.filter(function (m) { return m.codigo !== 'V01'; });
  }
  if (fechaPreferente !== null && fechaPreferente !== undefined) {
    var f = fecha(fechaPreferente, '%Y-%m-%d');
    if (!f) throw ErrorDecision('La fecha preferente no es válida.');
    oc.fecha_preferente = f;
  }
  if (oai !== null && oai !== undefined) oc.oai = !!oai;
  return oc;
}

/** El usuario elige el destino entre los del cliente (Q3). Nunca uno de otro cliente. */
function elegirDestino(oc, destinoId, maestro) {
  var validos = {};
  maestro.destinosDe(oc.solicitante || '').forEach(function (d) { if (!validos[d.id_destino]) validos[d.id_destino] = d; });
  var destino = textoId(destinoId);
  if (!validos[destino]) throw ErrorDecision('El destino ' + destinoId + ' no pertenece a este cliente.');
  oc.destino_id = destino;
  oc.destino_nombre = validos[destino].nombre_destino;
  oc.motivos = oc.motivos.filter(function (m) { return ['R03', 'R05', 'R06', 'V10', 'U03'].indexOf(m.codigo) < 0; });
  oc.motivos.push(motivo('U03', SEVERIDAD.INFO, 'Destino elegido por el usuario: ' + oc.destino_nombre + ' (' + destino + ').'));
  return oc;
}

/** [¿se puede generar el CSV?, explicación para el usuario]. */
function listaParaConfirmar(oc) {
  if (ocBloqueada(oc)) {
    return [false, 'Bloqueada: ' + oc.motivos.filter(function (m) { return m.severidad === SEVERIDAD.BLOQUEA; })
      .map(function (m) { return m.mensaje; }).join('; ')];
  }
  var p = pendientes(oc);
  if (p.length) {
    var cuantas = p.length === 1 ? 'Queda 1 línea' : 'Quedan ' + p.length + ' líneas';
    return [false, cuantas + ' por revisar: ' + p.slice(0, 10).map(function (ln) { return ln.n; }).join(', ')];
  }
  if (!lineasParaCsv(oc).length) return [false, 'No hay líneas para cargar en SAP (todas omitidas).'];
  if (!(oc.fecha_preferente || oc.cabecera.fecha_entrega)) return [false, 'Falta la fecha preferente de entrega.'];
  return [true, 'Lista para generar el CSV'];
}
