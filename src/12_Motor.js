/**
 * Orquestación de punta a punta (réplica de pipeline.py, servicio.py y persistencia/comun.py), sin servicios de Google.
 *
 *   Lectura (lo que la capa Google sacó del archivo) ─▶ detectar cliente ─▶ DocumentoCrudo ─▶ mapear
 *     ─▶ resolver ─▶ validar ─▶ [revisión humana: 10_Decisiones.js] ─▶ confirmar ─▶ CSV verificado + registros
 *
 * Lectura = { nombre, hash_md5, ref, formato: 'xlsx'|'html'|'texto'|'pdf'|'imagen',
 *             hojas: [{titulo, oculta, filas}],     // planillas (convertidas por Drive)
 *             texto: '...',                          // HTML o CSV/texto ya decodificado
 *             lineas: [{pagina, n, texto}],          // PDF (pdf.js en el navegador) u OCR (Drive)
 *             ocr: bool }                            // las líneas vienen de OCR (PDF escaneado o imagen)
 *
 * Repositorio: { hojas: {leer(nombre) → [{col: texto}], anexar(nombre, cabeceras, filas)},
 *                archivos: {guardarCsv(nombre, contenido) → url, archivarOriginal(archivo, nuevoNombre) → url} }
 */

// --------------------------------------------------------------------------- lectura → documento

function muestraLectura(lectura) {
  if (lectura.formato === 'xlsx') {
    var partes = [];
    lectura.hojas.forEach(function (h) {
      partes.push(h.titulo);
      h.filas.slice(0, 30).forEach(function (f) {
        partes.push(f.map(valorCelda_).filter(function (v) { return v !== null && v !== ''; }).map(String).join(' | '));
      });
    });
    return partes.join('\n');
  }
  if (lectura.formato === 'html') return textoHtml(lectura.texto.slice(0, 2 * 1024 * 1024));
  if (lectura.formato === 'texto') return lectura.texto.slice(0, 20 * 1024);
  if (lectura.formato === 'pdf' || lectura.formato === 'imagen') {
    return (lectura.lineas || []).filter(function (l) { return l.pagina === 1; }).map(function (l) { return l.texto; }).join('\n');
  }
  return '';
}

var TABULARES_ = ['tabla_excel', 'documento_excel', 'html_xls'];

function documentoDesdeLectura(lectura, contrato) {
  var f = lectura.formato;
  if (TABULARES_.indexOf(contrato.lector) >= 0 && (f === 'pdf' || f === 'imagen')) {
    throw new Error(lectura.nombre + ' es un ' + (f === 'pdf' ? 'PDF' : 'imagen') + ', pero la plantilla de ' +
      contrato.alias + ' espera una planilla. ¿Es el archivo correcto?');
  }
  if ((contrato.lector === 'pdf_texto' || contrato.lector === 'pdf_imagen') && f !== 'pdf' && f !== 'imagen') {
    throw new Error(lectura.nombre + ' no es un PDF, pero la plantilla de ' + contrato.alias + ' espera un PDF. ¿Es el archivo correcto?');
  }
  if (f === 'xlsx') return docDesdeHojas(lectura.hojas, contrato.hoja, lectura.nombre, lectura.hash_md5);
  if (f === 'html') return leerHtmlTabla(lectura.texto, lectura.nombre, lectura.hash_md5);
  if (f === 'texto') return leerDelimitado(lectura.texto, lectura.nombre, lectura.hash_md5);
  if (f === 'pdf' || f === 'imagen') {
    var lineas = (lectura.lineas || []).map(function (l) {
      // OCR: columnas separadas por UN espacio, como las deja pdfplumber (los contratos lo esperan así)
      return lectura.ocr ? { pagina: l.pagina, n: l.n, texto: espaciosSimples(l.texto) } : l;
    });
    if (!lineas.some(function (l) { return l.texto.trim(); })) throw new Error('No se pudo leer texto en ' + lectura.nombre + '.');
    return { tipo: 'texto', nombre_archivo: lectura.nombre, hash_md5: lectura.hash_md5, celdas: [], numeros_fila: [], lineas: lineas };
  }
  throw new Error(mensajeNoSoportado(lectura.nombre, f));
}

// --------------------------------------------------------------------------- motor

function Motor(maestro, contratos, repo) {
  this.maestro = maestro;
  this.contratos = contratos;
  this.repo = repo;
}

/** Cliente del archivo: por la huella de su plantilla y, si no (foto, texto pegado…), por su nombre en el documento. */
Motor.prototype.detectar = function (lectura) {
  var porHuella = this.detectarPorHuella_(lectura);
  if (porHuella) return porHuella;
  try {
    return detectarClienteLibre(documentoUniversal(lectura), this.contratos, this.maestro);
  } catch (e) {
    return null;          // archivo sin texto legible: se informa al analizar
  }
};

Motor.prototype.detectarPorHuella_ = function (lectura) {
  var escaneado = (lectura.formato === 'pdf' && lectura.ocr) || false;
  return detectarCliente(lectura.nombre, muestraLectura(lectura), this.contratos, escaneado);
};

Motor.prototype.explicarDeteccion = function (lectura) {
  return explicarDeteccion(lectura.nombre, muestraLectura(lectura), this.contratos, lectura.formato === 'pdf' && lectura.ocr);
};

/** Lee y analiza un archivo → [OC] con estados y motivos. `lote`: ["CLIENTE|OC"] de todos los archivos cargados. */
Motor.prototype.analizar = function (lectura, cliente, lote) {
  var t0 = Date.now();
  if (cliente && !this.contratos[cliente]) throw new Error('No hay plantilla para el cliente ' + cliente + '.');
  var contrato = this.contratos[cliente || this.detectarPorHuella_(lectura)] || null;
  var ocs = [];
  var errorPlantilla = null;
  if (contrato) {
    // Con la plantilla del cliente. Si el archivo no es de ese formato (una foto de una OC que suele llegar en Excel,
    // o el cliente cambió sus columnas) no hay OC y se pasa al modo libre.
    try {
      ocs = mapear(documentoDesdeLectura(lectura, contrato), contrato).filter(function (oc) { return oc.lineas.length; });
    } catch (e) {
      errorPlantilla = e.message;
    }
  }
  var libre = null;
  if (!ocs.length) {
    var doc = documentoUniversal(lectura);
    var segunTexto = detectarClienteLibre(doc, this.contratos, this.maestro);
    if (contrato && segunTexto && segunTexto !== contrato.cliente) {
      throw new Error(lectura.nombre + ' parece una OC de ' + this.contratos[segunTexto].alias + ', no de ' + contrato.alias +
        '. Revise el cliente elegido.');
    }
    contrato = contrato || (segunTexto ? this.contratos[segunTexto] : null);
    if (!contrato) throw new Error('No se reconoce el cliente de ' + lectura.nombre + ': elíjalo manualmente.');
    libre = leerLibre(doc, contrato, this.maestro);
    ocs = libre.ocs;
    if (!ocs.length) {
      throw new Error(errorPlantilla || 'No se encontraron productos de ISDIN en ' + lectura.nombre + '. ¿Es una orden de ' +
        'compra? Si es una imagen, revise que se lea bien (sin cortes ni desenfoque).');
    }
    if (errorPlantilla && contrato.huella.ext.indexOf(extension(lectura.nombre)) >= 0) {
      // Mismo tipo de archivo que su plantilla pero ya no calza: el formato cambió (columnas nuevas, etc.).
      ocs.forEach(function (oc) {
        oc.motivos.push(motivo(MOTIVO_FORMATO, SEVERIDAD.INFO, 'El formato de ' + contrato.alias + ' cambió respecto de su ' +
          'plantilla (' + errorPlantilla + '). Se leyó en modo libre; si el cambio se mantiene, actualice la plantilla.'));
      });
    }
    contrato = contratoLibre(contrato);
  }
  var contexto = {
    ocs_registradas: this.repo.ocsRegistradas(),
    hashes_procesados: this.repo.hashesProcesados(),
    ocs_del_lote: lote || ocs.map(function (o) { return o.cliente + '|' + (o.cabecera.oc || ''); }),
  };
  var equivalencias = this.repo.equivalencias();
  var self = this;
  ocs.forEach(function (oc) {
    oc.archivo.ruta = lectura.ref || '';
    oc.archivo.nombre = oc.archivo.nombre || lectura.nombre;
    oc.archivo.hash_md5 = oc.archivo.hash_md5 || lectura.hash_md5 || '';
    if (lectura.ocr) {
      oc.motivos.push(motivo('L05', SEVERIDAD.INFO, 'Leída con OCR (documento escaneado o imagen): revise que las cantidades ' +
        'coincidan con el documento.'));
    }
    resolver(oc, contrato, self.maestro, equivalencias);
    validar(oc, contrato, self.maestro, contexto);
  });
  if (libre) marcarCantidadesDudosas(libre);
  var duracion = (Date.now() - t0) / 1000 / Math.max(ocs.length, 1);
  ocs.forEach(function (oc) { oc.cabecera.extra.duracion_analisis_s = duracion.toFixed(2); });
  return ocs;
};

/** V04 a nivel de lote: la misma OC en dos archivos distintos. */
function marcarDuplicadasEntreArchivos(ocs) {
  var vistas = {};
  ocs.forEach(function (oc) {
    if (!oc.cabecera.oc) return;
    var k = oc.cliente + '|' + oc.cabecera.oc;
    if (vistas[k] && vistas[k] !== oc.archivo.nombre && !oc.motivos.some(function (m) { return m.codigo === 'V04'; })) {
      oc.motivos.push(motivo('V04', SEVERIDAD.BLOQUEA, 'La OC ' + oc.cabecera.oc + ' ya viene en el archivo «' + vistas[k] + '».'));
    }
    if (!vistas[k]) vistas[k] = oc.archivo.nombre;
  });
}

/** Revalida en el servidor (no se confía en la interfaz), genera el CSV, lo verifica y registra todo. */
Motor.prototype.confirmar = function (ocs, usuario) {
  var t0 = Date.now();
  var clientes = {};
  ocs.forEach(function (oc) { clientes[oc.cliente] = true; });
  if (Object.keys(clientes).length > 1) throw new Error('Un CSV agrupa OC de un solo cliente: confirme cada cliente por separado.');
  var contexto = { ocs_registradas: this.repo.ocsRegistradas() };
  var self = this;
  ocs.forEach(function (oc) {
    var contrato = contratoParaOC(self.contratos, oc);
    // No se confía en lo que llega de la página: el solicitante es el del contrato y las líneas que no decidió una
    // persona se recalculan con el maestro (una línea OK_AUTO alterada no pasa). El destino elegido se respeta y V10
    // comprueba que sea del cliente.
    oc.solicitante = contrato.solicitante;
    resolverLineas(oc, contrato, self.maestro, self.repo.equivalencias());
    validar(oc, contrato, self.maestro, contexto);
    var lista = listaParaConfirmar(oc);
    if (!lista[0]) throw new Error('OC ' + (oc.cabecera.oc || oc.archivo.nombre) + ': ' + lista[1]);
  });
  var gen = generarCsv(ocs);
  var verificacion = verificarCsv(gen.contenido, this.maestro, ocs);
  if (!verificacion.ok) throw new Error('El CSV no superó la verificación automática y no se generó. ' + verificacion.resumen);
  var resultado = {
    csv_nombre: nombreCsv(this.contratos[ocs[0].cliente].csv_prefijo, ocs),
    csv_contenido: gen.contenido,
    pedidos: gen.pedidos,
    ocs_guardadas: ocs.filter(function (oc) { return lineasParaCsv(oc).length; }).map(function (oc) { return oc.cabecera.oc; }),
    ocs_omitidas: ocs.filter(function (oc) { return !lineasParaCsv(oc).length; }).map(function (oc) { return oc.cabecera.oc || '?'; }),
    url_csv: null,
    verificacion: verificacion,
  };
  var duracion = (Date.now() - t0) / 1000 / Math.max(ocs.length, 1);
  ocs.forEach(function (oc) { oc.cabecera.extra.duracion_confirmacion_s = duracion.toFixed(2); });
  return this.repo.guardar(ocs, resultado, usuario || '', this.maestro, this.contratos);
};

/** Resumen de una OC para la interfaz (pedidos SAP, unidades, semáforo, si está lista). */
function resumenOC(oc) {
  var lineas = lineasParaCsv(oc);
  var pedidos = dividirEnPedidos([oc]).map(function (p) { return p[1]; });
  var lista = listaParaConfirmar(oc);
  return {
    oc: oc.cabecera.oc, cliente: oc.cliente, destino: oc.destino_nombre || oc.destino_id,
    lineas_csv: lineas.length, lineas_total: oc.lineas.length,
    unidades: lineas.reduce(function (s, ln) { return s + (ln.cantidad || 0); }, 0),
    pedidos_sap: pedidos.length, lineas_por_pedido: pedidos.map(function (p) { return p.lineas.length; }),
    pendientes: pendientes(oc).length, semaforo: semaforo(oc), lista: lista[0], mensaje: lista[1],
  };
}

/** Lo que irá a SAP (un CSV por cliente) SIN guardarlo: misma función que al confirmar + verificador. */
function vistaPrevia(ocs, contratos, maestro) {
  var porCliente = {};
  var orden = [];
  ocs.forEach(function (oc) {
    if (!listaParaConfirmar(oc)[0]) return;
    if (!porCliente[oc.cliente]) { porCliente[oc.cliente] = []; orden.push(oc.cliente); }
    porCliente[oc.cliente].push(oc);
  });
  return orden.map(function (cliente) {
    var grupo = porCliente[cliente];
    var gen = generarCsv(grupo);
    return { cliente: cliente, csv_nombre: nombreCsv(contratos[cliente].csv_prefijo, grupo), contenido: gen.contenido,
      pedidos: gen.pedidos.length, verificacion: verificarCsv(gen.contenido, maestro, grupo) };
  });
}

/** Para informar al cliente qué no se cargó y por qué. */
function filasNoCargadas(ocs) {
  var filas = [];
  ocs.forEach(function (oc) {
    lineasNoCargadas(oc).forEach(function (ln) {
      var m = ln.motivos.filter(function (x) { return x.codigo === 'U01' || x.codigo === 'U04'; })[0];
      var texto = m ? m.mensaje.slice(m.mensaje.indexOf(': ') + 2) : motivoRechazo(ln);
      filas.push({ 'Cliente': oc.cliente, 'OC': oc.cabecera.oc || '', 'Línea': String(ln.n),
        'Código en la OC': ln.ean || ln.codigo_cliente || ln.material_impreso || ln.product_id || '',
        'Descripción': ln.descripcion, 'Cantidad pedida': ln.cantidad === null ? '' : String(ln.cantidad), 'Motivo': texto });
    });
  });
  return filas;
}

// --------------------------------------------------------------------------- repositorio (reglas comunes)

var LLAVES_EQUIVALENCIA = ['codigo_cliente', 'ean', 'product_id', 'material_impreso'];

function Repositorio(hojas, archivos) {
  this.hojas = hojas;
  this.archivos = archivos;
}

function ahora_() {
  var d = new Date();
  if (typeof Utilities !== 'undefined') {
    return { iso: Utilities.formatDate(d, ZONA_HORARIA, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      dma: Utilities.formatDate(d, ZONA_HORARIA, 'dd/MM/yyyy'), mes: Number(Utilities.formatDate(d, ZONA_HORARIA, 'M')) };
  }
  var iso = d.getFullYear() + '-' + dos_(d.getMonth() + 1) + '-' + dos_(d.getDate()) + 'T' + dos_(d.getHours()) + ':' +
    dos_(d.getMinutes()) + ':' + dos_(d.getSeconds());
  return { iso: iso, dma: dos_(d.getDate()) + '/' + dos_(d.getMonth() + 1) + '/' + d.getFullYear(), mes: d.getMonth() + 1 };
}

function leerSeguro_(hojas, nombre) {
  try { return hojas.leer(nombre); } catch (e) { return []; }
}

/** {"CLIENTE|OC": true} de las OC ya cargadas a SAP, salvo las anuladas después de su última exportación. */
Repositorio.prototype.ocsRegistradas = function () {
  var registradas = {};
  leerSeguro_(this.hojas, HOJA.PEDIDOS).forEach(function (f) {
    if (f.Orden_compra) registradas[f.Cliente + '|' + f.Orden_compra] = true;
  });
  var anuladas = this.anulaciones();
  if (!Object.keys(anuladas).length) return registradas;
  var ultima = {};
  leerSeguro_(this.hojas, HOJA.LOG).forEach(function (f) {
    if (!f.csv) return;
    var k = (f.cliente || '') + '|' + (f.oc || '');
    if (!ultima[k] || f.fecha > ultima[k]) ultima[k] = f.fecha || '';
  });
  Object.keys(registradas).forEach(function (k) {
    if (anuladas[k] && anuladas[k] >= (ultima[k] || '')) delete registradas[k];
  });
  return registradas;
};

Repositorio.prototype.anulaciones = function () {
  var r = {};
  leerSeguro_(this.hojas, HOJA.ANULACIONES).forEach(function (f) {
    var k = (f.cliente || '') + '|' + (f.oc || '');
    if (!r[k] || f.fecha > r[k]) r[k] = f.fecha || '';
  });
  return r;
};

Repositorio.prototype.anular = function (cliente, oc, motivoTexto, usuario) {
  this.hojas.anexar(HOJA.ANULACIONES, CABECERAS.Anulaciones, [[cliente, oc, motivoTexto, usuario || '', ahora_().iso]]);
};

Repositorio.prototype.hashesProcesados = function () {
  var r = {};
  leerSeguro_(this.hojas, HOJA.LOG).forEach(function (f) { if (f.hash) r[f.hash] = f.oc; });
  return r;
};

Repositorio.prototype.equivalencias = function () {
  var r = {};
  leerSeguro_(this.hojas, HOJA.EQUIVALENCIAS).forEach(function (f) {
    if (f.material) r[claveEquivalencia(f.cliente, f.llave, f.valor)] = f.material;
  });
  return r;
};

function llaveParaAprender_(ln, contrato) {
  var orden = (contrato ? contrato.llaves : []).filter(function (k) { return LLAVES_EQUIVALENCIA.indexOf(k) >= 0; });
  if (!orden.length) orden = LLAVES_EQUIVALENCIA;
  for (var i = 0; i < orden.length; i++) {
    var v = normalizarLlave(orden[i], ln[orden[i]]);
    if (v) return [orden[i], v];
  }
  return null;
}

function redondear2_(x) {
  return Math.round(x * 100) / 100;
}

/** Escribe el CSV (primero: si falla no se escribe nada más, bug B11), archiva el original y anexa los registros. */
Repositorio.prototype.guardar = function (ocs, resultado, usuario, maestro, contratos) {
  if (this.hojas.olvidar) this.hojas.olvidar();
  var ya = this.ocsRegistradas();
  var repetidas = ocs.filter(function (oc) { return lineasParaCsv(oc).length && ya[oc.cliente + '|' + oc.cabecera.oc]; })
    .map(function (oc) { return oc.cabecera.oc; });
  if (repetidas.length) throw new Error('OC ya registradas, no se guardan de nuevo: ' + repetidas.join(', '));

  var ahora = ahora_();
  var urlCsv = this.archivos.guardarCsv(resultado.csv_nombre, resultado.csv_contenido);
  resultado.url_csv = urlCsv;

  var filas = {};
  ['Pedidos', 'Pedidos_detalle', 'Log_Auditoria', 'Lineas_Revision', 'Equivalencias_Aprendidas'].forEach(function (h) { filas[h] = []; });
  var self = this;
  ocs.forEach(function (oc) {
    var contrato = contratos[oc.cliente];
    var urlOc = null;
    if (lineasParaCsv(oc).length) {
      var alias = contrato ? contrato.alias : oc.cliente;
      var ext = oc.archivo.nombre.indexOf('.') >= 0 ? '.' + oc.archivo.nombre.split('.').pop() : '';
      urlOc = self.archivos.archivarOriginal(oc.archivo, alias + '_OC_' + oc.cabecera.oc + ext);
    }
    filasOC_(oc, resultado, usuario, ahora, urlCsv, urlOc, contrato, maestro, filas);
  });
  Object.keys(filas).forEach(function (h) {
    if (filas[h].length) self.hojas.anexar(h, CABECERAS[h], filas[h]);
  });
  return resultado;
};

function filasOC_(oc, resultado, usuario, ahora, urlCsv, urlOc, contrato, maestro, filas) {
  var fPedido = fechaDMA(oc.fecha_preferente || oc.cabecera.fecha_entrega);
  var oai = oc.oai ? 'OAI' : 'No';
  var exportables = lineasParaCsv(oc);
  var unidades = 0;
  var valor = 0;
  exportables.forEach(function (ln) {
    var p = maestro.productos[ln.material || ''];
    var pvl = p && p.pvl ? p.pvl : 0;        // columna PVL del maestro (corrige bug B2)
    var cant = ln.cantidad || 0;
    unidades += cant;
    valor += cant * pvl;
    var f = {};
    CABECERAS.Pedidos_detalle.forEach(function (c) { f[c] = ''; });
    Object.assign(f, {
      'N_mes': ahora.mes, 'Mes': MESES[ahora.mes - 1], 'Fecha_procesamiento': ahora.dma, 'SAP_ID': oc.solicitante,
      'Cliente': oc.cliente, 'Id_destino': oc.destino_id, 'Destino': oc.destino_nombre, 'Fecha_pedido': fPedido,
      'Orden_compra': oc.cabecera.oc, 'Material_ID': ln.material, 'Sku_cliente': ln.codigo_cliente || '',
      'Codigo_Ean': (p && p.ean) || ln.ean || '', 'Descriptor': ln.descriptor_maestro || (p ? p.descriptor : '') || ln.descripcion,
      'PVL': redondear2_(pvl), 'Solicitado': cant, 'Net Sales': redondear2_(cant * pvl), 'Fecha despacho': fPedido,
      'OAI': oai, 'Peligrosidad': p ? p.peligrosidad : '',
    });
    filas.Pedidos_detalle.push(CABECERAS.Pedidos_detalle.map(function (c) { return f[c]; }));
  });
  if (exportables.length) {
    var g = {};
    CABECERAS.Pedidos.forEach(function (c) { g[c] = ''; });
    Object.assign(g, {
      'N_mes': ahora.mes, 'Mes': MESES[ahora.mes - 1], 'Fecha_procesamiento': ahora.dma, 'Fecha_pedido': fPedido,
      'SAP_ID': oc.solicitante, 'Cliente': oc.cliente, 'Id_destino': oc.destino_id, 'Destino': oc.destino_nombre,
      'Orden_compra': oc.cabecera.oc, 'Unidades': unidades, 'Valor': redondear2_(valor), 'OAI': oai, 'Usuario': usuario,
      'OC_Cliente': urlOc || oc.archivo.ruta, 'CSV': urlCsv,
    });
    filas.Pedidos.push(CABECERAS.Pedidos.map(function (c) { return g[c]; }));
  }
  // Revisión: toda línea que no fue automática deja rastro (corrige bug B12)
  oc.lineas.forEach(function (ln) {
    if (ln.estado === ESTADO.OK_AUTO) return;
    var original = [ln.codigo_cliente || ln.ean || ln.product_id || ln.material_impreso || '',
      'cant=' + (ln.cantidad_texto || ln.cantidad), (ln.descripcion || '').slice(0, 60)].filter(Boolean).join(' ');
    var final = ln.estado === ESTADO.OMITIDA ? 'OMITIDA' : (ln.material || '-') + ' x ' + ln.cantidad;
    filas.Lineas_Revision.push([oc.id_proceso, ahora.iso, oc.cliente, oc.cabecera.oc, ln.n, ln.estado,
      ln.motivos.map(function (m) { return m.codigo + ': ' + m.mensaje; }).join(' | '), original, final]);
    if (ln.recordar_equivalencia && ln.material && ln.estado === ESTADO.OK_MANUAL) {
      var k = llaveParaAprender_(ln, contrato);
      if (k) filas.Equivalencias_Aprendidas.push([oc.cliente, k[0], k[1], ln.material, usuario, ahora.iso]);
    }
  });
  var contadores = resultado.pedidos.filter(function (p) { return p.oc === oc.cabecera.oc; }).map(function (p) { return String(p.contador); });
  var extra = oc.cabecera.extra;
  var duracion = ['duracion_analisis_s', 'duracion_confirmacion_s'].reduce(function (s, k) { return s + (parseFloat(extra[k]) || 0); }, 0);
  filas.Log_Auditoria.push([oc.id_proceso, ahora.iso, usuario, oc.cliente, oc.cabecera.oc || '', oc.archivo.nombre,
    oc.archivo.hash_md5, oc.lineas.length,
    oc.lineas.filter(function (ln) { return ln.estado === ESTADO.OK_AUTO || ln.estado === ESTADO.OK_APRENDIDO; }).length,
    oc.lineas.filter(function (ln) { return ln.estado === ESTADO.OK_MANUAL; }).length,
    oc.lineas.filter(function (ln) { return ln.estado === ESTADO.OMITIDA; }).length,
    contadores.join(','), exportables.length ? urlCsv : '', redondear2_(duracion)]);
}
