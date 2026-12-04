/**
 * Maestro de productos (Product_Codigos) y destinatarios (Destinatarios) con índices de búsqueda. Réplica de maestro.py.
 *
 * Los índices devuelven SIEMPRE listas de materiales para detectar ambigüedades (p. ej. el código AHUM 94235 apunta a
 * 2 materiales distintos en el maestro entregado).
 *
 * Capa logística (opcional, hoja «Datos_Logisticos»): el catálogo completo de ISDIN Chile. Solo productos de venta
 * (TIPO = PV), con índices APARTE: el maestro comercial manda siempre y la capa logística solo se consulta cuando una
 * línea no cruza con él (resolvedor).
 */

function Maestro(filasProductos, filasDestinatarios) {
  this.productos = {};                 // material → producto
  this.porEan = {};                    // ean → [materiales]
  this.porProductId = {};
  this.porCodigoCliente = {};          // lista ("CV", "FB"…) → código → [materiales]
  this.destinatarios = [];
  this.logPorEan = {};
  this.logPorProductId = {};
  this.logMateriales = {};
  this.cargarProductos_(filasProductos || []);
  this.cargarDestinatarios_(filasDestinatarios || []);
}

function agregarA_(indice, clave, material) {
  var lista = indice[clave] || (indice[clave] = []);
  if (lista.indexOf(material) < 0) lista.push(material);
}

function claves_(fila, mayusculas) {
  var g = {};
  Object.keys(fila).forEach(function (k) {
    if (k === null || k === undefined || k === '') return;
    var c = String(k).trim();
    g[mayusculas ? c.toUpperCase() : c.toLowerCase()] = fila[k];
  });
  return g;
}

function textoLibreMaestro_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/ /g, ' ').trim();
}

Maestro.prototype.cargarProductos_ = function (filas) {
  var self = this;
  filas.forEach(function (f) {
    var g = claves_(f, true);
    var material = textoId(g['MATERIAL ID']);
    if (!material) return;
    if (!self.productos[material]) {
      self.productos[material] = {
        product_id: textoId(g['PRODUCT ID']),
        material: material,
        ean: textoId(g['CODIGO EAN']),
        descriptor: textoLibreMaestro_(g['DESCRIPTOR']),
        categoria: String(g['CATEGORIA'] || ''),
        peligrosidad: String(g['CLASIFICACIÓN PELIGROSIDAD'] || ''),
        pvp_actual: decimal(g['PVP ACTUAL']),
        margen: decimal(g['MARGEN CLIENTE']),
        pvl: decimal(g['PVL']),
        origen: 'maestro',
      };
    }
    var p = self.productos[material];
    if (p.ean) agregarA_(self.porEan, p.ean, material);
    if (p.product_id) agregarA_(self.porProductId, p.product_id, material);
    var lista = String(g['CLIENTE'] || '').trim().toUpperCase();
    var cod = codigo(g['CODIGO']);
    if (lista && cod) {
      var porLista = self.porCodigoCliente[lista] || (self.porCodigoCliente[lista] = {});
      agregarA_(porLista, cod, material);
    }
  });
};

/** Filas de Datos logísticos (matriz; las filas previas a la cabecera se ignoran). Devuelve cuántos productos nuevos. */
Maestro.prototype.agregarLogistico = function (filas) {
  var iCab = -1;
  for (var i = 0; i < filas.length; i++) {
    var vals = filas[i].map(function (v) { return v === null || v === undefined ? '' : String(v).trim().toLowerCase(); });
    if (vals.indexOf('codigo isdin') >= 0 && vals.indexOf('ean13') >= 0) { iCab = i; break; }
  }
  if (iCab < 0) throw new Error('El archivo de Datos logísticos no tiene las columnas «Codigo Isdin» y «EAN13».');
  var col = {};
  filas[iCab].forEach(function (v, j) {
    if (v !== null && v !== undefined && v !== '') {
      var k = String(v).trim().toLowerCase();
      if (!(k in col)) col[k] = j;
    }
  });
  var nuevos = 0;
  for (var r = iCab + 1; r < filas.length; r++) {
    var f = filas[r];
    var celda = function (nombre) { var j = col[nombre]; return j !== undefined && j < f.length ? f[j] : null; };
    var material = textoId(celda('codigo isdin'));
    if (!material || String(celda('tipo') || '').trim().toUpperCase() !== 'PV') continue;
    var ean = textoId(celda('ean13'));
    var pid = textoId(celda('product id'));
    if (!this.productos[material]) {
      this.productos[material] = {
        product_id: pid, material: material, ean: ean, origen: 'logistico',
        descriptor: espaciosSimples(celda('descripción') || celda('descripcion') || ''),
        categoria: '', peligrosidad: String(celda('clasificacion peligrosidad') || ''),
        pvp_actual: null, margen: null, pvl: null,
      };
      nuevos++;
    }
    this.logMateriales[material] = true;
    if (ean) agregarA_(this.logPorEan, ean, material);
    if (pid) agregarA_(this.logPorProductId, pid, material);
  }
  return nuevos;
};

Maestro.prototype.tieneLogistico = function () {
  return Object.keys(this.logMateriales).length > 0;
};

Maestro.prototype.buscarLogistico = function (llave, valor) {
  var v = valor ? textoId(valor) : null;
  if (!v) return [];
  if (llave === 'ean') return (this.logPorEan[v] || []).slice();
  if (llave === 'product_id') return (this.logPorProductId[v] || []).slice();
  if (llave === 'material_impreso') return this.logMateriales[v] ? [v] : [];
  return [];
};

Maestro.prototype.cargarDestinatarios_ = function (filas) {
  var self = this;
  filas.forEach(function (f) {
    var g = claves_(f, false);
    if (!g['id_destino']) return;
    self.destinatarios.push({
      id_origen: textoId(g['id_origen']) || '',
      nombre_origen: String(g['nombre_origen'] || '').trim(),
      id_destino: textoId(g['id_destino']) || '',
      nombre_destino: String(g['nombre_destino'] || '').trim(),
    });
  });
};

/** Materiales para una llave canónica. [] si no hay cruce; más de uno si es ambiguo. */
Maestro.prototype.buscar = function (llave, valor, lista) {
  if (!valor) return [];
  if (llave === 'ean') return (this.porEan[textoId(valor) || ''] || []).slice();
  if (llave === 'product_id') return (this.porProductId[textoId(valor) || ''] || []).slice();
  if (llave === 'material_impreso') {
    var m = textoId(valor);
    return m && this.productos[m] && this.productos[m].origen === 'maestro' ? [m] : [];
  }
  if (llave === 'codigo_cliente') {
    if (!lista) return [];
    var porLista = this.porCodigoCliente[String(lista).toUpperCase()] || {};
    return (porLista[codigo(valor) || ''] || []).slice();
  }
  throw new Error('Llave desconocida: ' + llave);
};

Maestro.prototype.existeMaterial = function (material) {
  return !!material && !!this.productos[textoId(material)];
};

/** Destinos válidos de UN cliente (corrige el bug B1 del original: nunca destinos de otros clientes). */
Maestro.prototype.destinosDe = function (solicitante) {
  return this.destinatarios.filter(function (d) { return d.id_origen === solicitante; });
};

/** Desde matrices (1.ª fila = cabecera), p. ej. lo que devuelve getValues() de una hoja. */
Maestro.desdeFilas = function (productos, destinatarios) {
  function aObjetos(m) {
    if (!m || !m.length) return [];
    var cab = m[0];
    return m.slice(1).map(function (fila) {
      var o = {};
      cab.forEach(function (c, j) { if (c !== null && c !== '') o[c] = j < fila.length ? fila[j] : null; });
      return o;
    });
  }
  return new Maestro(aObjetos(productos), aObjetos(destinatarios));
};
