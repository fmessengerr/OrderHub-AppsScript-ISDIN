/**
 * Validador: catálogo de reglas V01–V15 (réplica de validador.py). Añade motivos a la OC y a sus líneas.
 *
 * | V01 | La OC tiene número                                   | BLOQUEA | OC    |
 * | V02 | (cliente, OC) ya registrada                          | BLOQUEA | OC    |
 * | V03 | Mismo archivo (hash) ya procesado con otro nº de OC  | REVISAR | OC    |
 * | V04 | La misma OC aparece 2 veces en el lote               | BLOQUEA | OC    |
 * | V05 | Σ cantidades = total de unidades impreso             | REVISAR | OC    |
 * | V06 | Nº de líneas = TOTAL ITEM impreso                    | REVISAR | OC    |
 * | V07 | Cantidad entera ≥ 0 (0 → aviso, criterio ISDIN Q1)   | REVISAR | línea |
 * | V08 | Conflicto entre llaves                               | REVISAR | línea |
 * | V09 | Código cliente ambiguo en el maestro                 | REVISAR | línea |
 * | V10 | Destino resuelto y del solicitante                   | BLOQUEA | OC    |
 * | V11 | Material de una línea OK existe en el maestro        | BLOQUEA | línea |
 * | V14 | Fecha de entrega anterior a la emisión o > 60 días   | INFO    | OC    |
 * | V15 | Documento que no parece OC (lo declara el contrato)  | REVISAR | OC    |
 *
 * Idempotente: cada pasada quita los motivos V de la anterior (salvo la V04 entre archivos, que pone el servicio).
 * Las líneas OK_MANUAL / OMITIDA son decisiones humanas: nunca se les cambia el estado.
 *
 * contexto = { ocs_registradas: {"CLIENTE|OC": true}, hashes_procesados: {hash: oc}, ocs_del_lote: ["CLIENTE|OC"], hoy }
 */

var DIAS_MAXIMOS_ENTREGA = 60;

function validar(oc, contrato, maestro, contexto) {
  contexto = contexto || {};
  limpiarV_(oc);
  validarCabecera_(oc, contexto);
  validarDocumento_(oc, contrato);
  var aviso = avisoFecha(oc, contexto.hoy);
  if (aviso) oc.motivos.push(motivo('V14', SEVERIDAD.INFO, aviso));
  validarTotales_(oc);
  oc.lineas.forEach(function (ln) { validarLinea_(ln, oc, contrato, maestro); });
  validarDestino_(oc, maestro);
  return oc;
}

function esV_(m) {
  return m.codigo[0] === 'V';
}

function limpiarV_(oc) {
  oc.motivos = oc.motivos.filter(function (m) { return !esV_(m) || m.codigo === 'V04'; });
  oc.lineas.forEach(function (ln) { ln.motivos = ln.motivos.filter(function (m) { return !esV_(m); }); });
}

function validarCabecera_(oc, contexto) {
  var numero = oc.cabecera.oc;
  if (!numero) {
    oc.motivos.push(motivo('V01', SEVERIDAD.BLOQUEA,
      'El documento no trae número de orden de compra. Ingréselo antes de generar el pedido.'));
    return;
  }
  var clave = oc.cliente + '|' + numero;
  if ((contexto.ocs_registradas || {})[clave]) {
    oc.motivos.push(motivo('V02', SEVERIDAD.BLOQUEA, 'La OC ' + numero + ' de ' + oc.cliente +
      ' ya fue registrada anteriormente. No se volverá a cargar en SAP.'));
  }
  var hash = oc.archivo.hash_md5;
  var otra = hash ? (contexto.hashes_procesados || {})[hash] : null;
  if (otra && otra !== numero) {
    oc.motivos.push(motivo('V03', SEVERIDAD.REVISAR, 'Este mismo archivo ya se procesó antes como la OC ' + otra +
      '. Verifique que no sea un reenvío.'));
  }
  var veces = (contexto.ocs_del_lote || []).filter(function (k) { return k === clave; }).length;
  if (veces > 1 && !oc.motivos.some(function (m) { return m.codigo === 'V04'; })) {
    oc.motivos.push(motivo('V04', SEVERIDAD.BLOQUEA, 'La OC ' + numero + ' aparece ' + veces +
      ' veces en los archivos cargados. Deje solo una.'));
  }
}

function validarDocumento_(oc, contrato) {
  var duda = contrato.reglas.documento_dudoso;
  if (typeof duda === 'string') duda = duda.trim();
  if (!duda) return;
  var porQue = typeof duda === 'string' ? duda : 'el formato de este cliente no es una orden de compra clásica';
  oc.motivos.push(motivo('V15', SEVERIDAD.REVISAR, 'Este documento no parece una orden de compra (' + porQue +
    '). Confirme con el cliente que corresponde cargarlo en SAP antes de generar el pedido.'));
}

function hoyISO_() {
  var d = new Date();
  if (typeof Utilities !== 'undefined') return Utilities.formatDate(d, ZONA_HORARIA, 'yyyy-MM-dd');
  return d.getFullYear() + '-' + dos_(d.getMonth() + 1) + '-' + dos_(d.getDate());
}

/** V14: aviso si la fecha de entrega parece un error (p. ej. año mal escrito); null si está bien. */
function avisoFecha(oc, hoy) {
  var f = oc.fecha_preferente || oc.cabecera.fecha_entrega;
  if (!f) return null;
  var problemas = [];
  var lejos = [];
  var emision = oc.cabecera.fecha_oc;
  if (emision && f < emision) problemas.push('es anterior a la emisión de la OC (' + fechaDMA(emision) + ')');
  else if (emision && diasEntre(emision, f) > DIAS_MAXIMOS_ENTREGA) lejos.push('la emisión de la OC (' + fechaDMA(emision) + ')');
  if (oc.fecha_preferente) {           // la eligió una persona: también se compara con hoy
    hoy = hoy || hoyISO_();
    if (oc.fecha_preferente < hoy) problemas.push('ya pasó');
    else if (diasEntre(hoy, oc.fecha_preferente) > DIAS_MAXIMOS_ENTREGA) lejos.push('hoy');
  }
  if (lejos.length) problemas.push('queda a más de ' + DIAS_MAXIMOS_ENTREGA + ' días de ' + lejos.join(' y de '));
  if (!problemas.length) return null;
  return 'La fecha de entrega ' + fechaDMA(f) + ' ' + problemas.join(' y ') + '. Revise que esté bien escrita.';
}

function validarTotales_(oc) {
  var imp = oc.cabecera.totales_impresos || {};
  if (imp.unidades !== null && imp.unidades !== undefined) {
    var suma = oc.lineas.reduce(function (s, ln) { return s + (ln.cantidad || 0); }, 0);
    if (suma !== imp.unidades) {
      oc.motivos.push(motivo('V05', SEVERIDAD.REVISAR, 'La suma de unidades leídas (' + miles(suma) + ') no coincide ' +
        'con el total impreso en la OC (' + miles(imp.unidades) + '). Revise si falta o sobra alguna línea.'));
    }
  }
  if (imp.items !== null && imp.items !== undefined && oc.lineas.length !== imp.items) {
    oc.motivos.push(motivo('V06', SEVERIDAD.REVISAR, 'Se leyeron ' + oc.lineas.length + ' líneas, pero la OC indica ' +
      imp.items + ' ítems. Revise si falta o sobra alguna línea.'));
  }
}

function validarLinea_(ln, oc, contrato, maestro) {
  if (ESTADOS_DEL_USUARIO.indexOf(ln.estado) < 0) {
    validarCantidad_(ln, contrato);
    if (ln.estado === ESTADO.REVISAR_CONFLICTO && ln.conflicto) {
      var cod = ln.conflicto.indexOf(CONFLICTO_AMBIGUO) === 0 ? 'V09' : 'V08';
      ln.motivos.push(motivo(cod, SEVERIDAD.REVISAR, ln.conflicto));
    }
  }
  if (esOk(ln.estado) && !maestro.existeMaterial(ln.material)) {
    var mensaje = 'El material ' + (ln.material || '(vacío)') + ' de la línea ' + ln.n + ' no existe en el maestro de ' +
      'productos. Corríjalo antes de generar el pedido.';
    ln.motivos.push(motivo('V11', SEVERIDAD.BLOQUEA, mensaje));
    oc.motivos.push(motivo('V11', SEVERIDAD.BLOQUEA, mensaje));
  }
}

function validarCantidad_(ln, contrato) {
  if (ln.cantidad === null || ln.cantidad === undefined) {
    ln.motivos.push(motivo('V07', SEVERIDAD.REVISAR, 'No se pudo leer la cantidad de la línea ' + ln.n +
      ' (en la OC: «' + ln.cantidad_texto + '»). Ingrésela.'));
    aRevisarCantidad_(ln);
  } else if (ln.cantidad < 0) {
    ln.motivos.push(motivo('V07', SEVERIDAD.REVISAR, 'La cantidad de la línea ' + ln.n + ' es negativa (' + ln.cantidad + ').'));
    aRevisarCantidad_(ln);
  } else if (ln.cantidad === 0) {
    if (contrato.reglas.excluir_cantidad_cero) {
      ln.motivos.push(motivo('V07', SEVERIDAD.INFO, 'La línea ' + ln.n +
        ' pide 0 unidades: se omite y no se envía a SAP (regla del cliente).'));
      ln.estado = ESTADO.OMITIDA;
    } else {
      ln.motivos.push(motivo('V07', SEVERIDAD.INFO, 'La línea ' + ln.n + ' viene con 0 unidades en la OC: se enviará ' +
        'así a SAP (criterio de ISDIN). Si no corresponde, omítala.'));
    }
  }
}

function aRevisarCantidad_(ln) {
  // Un problema de producto (sin cruce, conflicto) es más grave y se resuelve primero: no se pisa.
  if (esOk(ln.estado)) ln.estado = ESTADO.REVISAR_CANTIDAD;
}

function validarDestino_(oc, maestro) {
  if (!oc.solicitante) {
    oc.motivos.push(motivo('V10', SEVERIDAD.BLOQUEA,
      'No se sabe a qué cliente SAP (solicitante) corresponde la OC. Revise la configuración del cliente.'));
    return;
  }
  var validos = maestro.destinosDe(oc.solicitante).map(function (d) { return d.id_destino; });
  if (!oc.destino_id) {
    oc.motivos.push(motivo('V10', SEVERIDAD.BLOQUEA, 'No se pudo determinar el local o bodega de destino de la OC. ' +
      'Selecciónelo antes de generar el pedido.'));
  } else if (validos.indexOf(oc.destino_id) < 0) {
    oc.motivos.push(motivo('V10', SEVERIDAD.BLOQUEA, 'El destino ' + oc.destino_id + ' no pertenece a este cliente ' +
      '(solicitante ' + oc.solicitante + '). Seleccione un destino del cliente.'));
  }
}
