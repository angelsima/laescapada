/* La Escapada Local · código compartido por index.html y admin.html
   Conexión con Supabase (sin librerías), cálculo de fechas y lugares. */
(function (global) {
  'use strict';

  const CONFIG = {
    url: 'https://kxcgsehbgvnwddjgacfm.supabase.co',
    clave: 'sb_publishable_SqtkmfndqM-rc5--JinMUg_lojdaTa4',
    // Dirección pública de la web, sin barra final (p. ej. 'https://laescapadalocal.es').
    // Vacía: el generador la saca del archivo CNAME o de la dirección de GitHub Pages.
    sitio: '',
    // Identificadores de afiliado. Vacíos = los enlaces funcionan igual, pero sin comisión.
    afiliados: {
      stay22: '',     // Stay22 (alojamiento de varias webs): tu «aid»
      booking: '',    // Booking.com: tu «aid» (solo se usa si no hay Stay22)
      civitatis: ''   // Civitatis (actividades): tu número de afiliado
    },
    // Google AdSense. Solo en las páginas para Google, nunca en el buscador.
    // Antes de rellenarlo hace falta un aviso de cookies certificado por Google.
    anuncios: { cliente: '', hueco: '' }  // 'ca-pub-…' y el id del bloque de anuncio
  };

  /* ---------------- Supabase por REST ---------------- */
  const SESION = 'escapada:sesion';
  const leerSesion = () => { try { return JSON.parse(localStorage.getItem(SESION) || 'null'); } catch (_) { return null; } };
  const guardarSesion = s => { try { s ? localStorage.setItem(SESION, JSON.stringify(s)) : localStorage.removeItem(SESION); } catch (_) {} };

  class ErrorSB extends Error { constructor(msg, estado) { super(msg); this.estado = estado; } }

  async function pedir(ruta, opciones = {}, reintento = true) {
    const s = leerSesion();
    const cab = Object.assign({ apikey: CONFIG.clave, 'Content-Type': 'application/json' }, opciones.headers || {});
    if (s && s.access_token) cab.Authorization = 'Bearer ' + s.access_token;
    let r;
    try { r = await fetch(CONFIG.url + ruta, Object.assign({}, opciones, { headers: cab })); }
    catch (_) { throw new ErrorSB('No hay conexión con la base de datos.', 0); }
    if (r.status === 401 && reintento && s && s.refresh_token) {
      if (await refrescar()) return pedir(ruta, opciones, false);
    }
    const texto = await r.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch (_) { datos = texto; }
    if (!r.ok) {
      const msg = (datos && (datos.message || datos.msg || datos.error_description || datos.error)) || ('Error ' + r.status);
      throw new ErrorSB(msg, r.status);
    }
    return datos;
  }

  async function refrescar() {
    const s = leerSesion();
    if (!s || !s.refresh_token) return false;
    try {
      const r = await fetch(CONFIG.url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { apikey: CONFIG.clave, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh_token })
      });
      if (!r.ok) { guardarSesion(null); return false; }
      guardarSesion(await r.json());
      return true;
    } catch (_) { return false; }
  }

  const sb = {
    sesion: leerSesion,
    async entrar(email, clave) {
      const r = await fetch(CONFIG.url + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers: { apikey: CONFIG.clave, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: clave })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new ErrorSB(d.error_description === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : (d.error_description || d.msg || 'No se ha podido entrar.'), r.status);
      guardarSesion(d);
      return d;
    },
    salir() { guardarSesion(null); },
    leer: (tabla, consulta = '') => pedir('/rest/v1/' + tabla + (consulta ? '?' + consulta : '')),
    // Lee todas las filas aunque pasen del límite de 1.000 por consulta
    async leerTodo(tabla, consulta = '') {
      const pagina = 1000; let desde = 0; const out = [];
      for (let vuelta = 0; vuelta < 50; vuelta++) {
        const filas = await pedir('/rest/v1/' + tabla + '?' + (consulta ? consulta + '&' : '') + 'limit=' + pagina + '&offset=' + desde);
        out.push(...(filas || []));
        if (!filas || filas.length < pagina) break;
        desde += pagina;
      }
      return out;
    },
    insertar: (tabla, filas, extra = '') => pedir('/rest/v1/' + tabla + (extra ? '?' + extra : ''), { method: 'POST', headers: { Prefer: 'return=representation' + (extra.includes('on_conflict') ? ',resolution=merge-duplicates' : '') }, body: JSON.stringify(filas) }),
    actualizar: (tabla, filtro, cambios) => pedir('/rest/v1/' + tabla + '?' + filtro, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cambios) }),
    borrar: (tabla, filtro) => pedir('/rest/v1/' + tabla + '?' + filtro, { method: 'DELETE' }),
    rpc: (fn, args) => pedir('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args || {}) })
  };

  /* ---------------- Fechas ---------------- */
  // Días como número entero (días desde 1970-01-01, en UTC) para no pelearse con husos horarios
  const dn = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 864e5);
  const desdeDn = n => { const t = new Date(n * 864e5); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), w: t.getUTCDay() }; };
  const isoADn = s => { const p = String(s || '').split('-').map(Number); return p.length === 3 && p.every(Number.isFinite) && p[0] > 0 ? dn(p[0], p[1], p[2]) : null; };
  const pad = n => String(n).padStart(2, '0');
  const dnAIso = n => { const D = desdeDn(n); return D.y + '-' + pad(D.m) + '-' + pad(D.d); };
  const hoyDn = () => { const t = new Date(); return dn(t.getFullYear(), t.getMonth() + 1, t.getDate()); };

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const M3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const D3 = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const ORD = { 1: 'Primer', 2: 'Segundo', 3: 'Tercer', 4: 'Cuarto', 5: 'Quinto', '-1': 'Último' };

  // Domingo de Pascua (algoritmo gregoriano anónimo)
  function pascua(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return dn(y, mes, dia);
  }

  // Aplica una regla a un año → {a, b, aprox} o null
  function aplicarRegla(r, y) {
    if (!r || !r.t) return null;
    const dur = Math.max(1, +r.dur || 1);
    const aprox = !!r.aprox;
    switch (r.t) {
      case 'fija': {
        if (!(r.m >= 1 && r.m <= 12 && r.d >= 1)) return null;
        const a = dn(y, r.m, r.d); return { a, b: a + dur - 1, aprox };
      }
      case 'nth': {
        if (!(r.m >= 1 && r.m <= 12)) return null;
        const n = +r.n || 1, dow = ((+r.dow % 7) + 7) % 7;
        let a;
        if (n > 0) { const p = dn(y, r.m, 1); a = p + ((dow - desdeDn(p).w + 7) % 7) + 7 * (n - 1); }
        else { const u = dn(y, r.m + 1, 1) - 1; a = u - ((desdeDn(u).w - dow + 7) % 7); }
        return { a, b: a + dur - 1, aprox };
      }
      case 'tras': {
        const base = dn(y, r.m, r.d) + 1, dow = ((+r.dow % 7) + 7) % 7;
        const a = base + ((dow - desdeDn(base).w + 7) % 7);
        return { a, b: a + dur - 1, aprox };
      }
      case 'pascua': {
        const a = pascua(y) + (+r.off || 0); return { a, b: a + dur - 1, aprox };
      }
      case 'mes': {
        if (!(r.m >= 1 && r.m <= 12)) return null;
        const s = dn(y, r.m, 1), e = dn(y, r.m + 1, 1) - 1, t = Math.floor((e - s + 1) / 3);
        if (r.parte === 'principios') return { a: s, b: s + t - 1, aprox: true };
        if (r.parte === 'mediados') return { a: s + t, b: s + 2 * t - 1, aprox: true };
        if (r.parte === 'finales') return { a: s + 2 * t, b: e, aprox: true };
        return { a: s, b: e, aprox: true };
      }
      case 'periodo': {
        if (!(r.m1 >= 1 && r.m1 <= 12)) return null;
        const m2 = r.m2 >= 1 && r.m2 <= 12 ? r.m2 : r.m1;
        const fin = m2 >= r.m1 ? dn(y, m2 + 1, 1) - 1 : dn(y + 1, m2 + 1, 1) - 1;
        return { a: dn(y, r.m1, 1), b: fin, aprox: true };
      }
      default: return null;
    }
  }

  // Apariciones de una ficha entre dos años, con las ediciones (fechas confirmadas o corregidas) por encima de la regla
  function apariciones(ficha, ediciones, y0, y1) {
    const out = [];
    const porAnio = {};
    (ediciones || []).forEach(e => { porAnio[e.anio] = e; });
    for (let y = y0; y <= y1; y++) {
      const ed = porAnio[y];
      if (ed) {
        if (ed.estado === 'cancelada') { out.push({ y, cancelada: true, nota: ed.nota }); continue; }
        const a = isoADn(ed.inicio), b = isoADn(ed.fin);
        if (a != null) out.push({ y, a, b: b != null && b >= a ? b : a, aprox: false, estado: ed.estado === 'confirmada' ? 'confirmada' : 'provisional', nota: ed.nota });
        continue;
      }
      const s = aplicarRegla(ficha.regla, y);
      if (s) out.push({ y, a: s.a, b: s.b, aprox: s.aprox, estado: 'prevista' });
    }
    return out;
  }

  function textoRango(a, b, conDia) {
    const A = desdeDn(a), B = desdeDn(b);
    const dia = X => (conDia ? D3[X.w] + ' ' : '') + X.d;
    if (a === b) return dia(A) + ' ' + M3[A.m - 1];
    if (A.m === B.m && A.y === B.y) return dia(A) + '–' + dia(B) + ' ' + M3[A.m - 1];
    return dia(A) + ' ' + M3[A.m - 1] + ' – ' + dia(B) + ' ' + M3[B.m - 1];
  }

  // Texto de una aparición aproximada: «Principios de agosto», «Agosto»…
  function textoAprox(ap, regla) {
    if (regla && regla.t === 'mes') {
      const p = { principios: 'Principios de ', mediados: 'Mediados de ', finales: 'Finales de ' }[regla.parte];
      return p ? p + MESES[regla.m - 1] : cap(MESES[regla.m - 1]);
    }
    if (regla && regla.t === 'periodo') {
      const A = desdeDn(ap.a), B = desdeDn(ap.b);
      return A.m === B.m ? cap(MESES[A.m - 1]) : 'De ' + MESES[A.m - 1] + ' a ' + MESES[B.m - 1];
    }
    return 'Hacia el ' + textoRango(ap.a, ap.b, false);
  }

  // Regla en palabras (para el editor y cuando la ficha no trae texto)
  function reglaEnPalabras(r) {
    if (!r || !r.t) return 'Sin fecha fija';
    const dur = Math.max(1, +r.dur || 1);
    const durTxt = dur > 1 ? ' (' + dur + ' días)' : '';
    const ap = r.aprox ? 'Hacia: ' : '';
    switch (r.t) {
      case 'fija': {
        if (dur === 1) return ap + r.d + ' de ' + MESES[r.m - 1];
        const fin = desdeDn(dn(2001, r.m, r.d) + dur - 1);
        return ap + (fin.m === r.m ? 'Del ' + r.d + ' al ' + fin.d + ' de ' + MESES[r.m - 1] : 'Del ' + r.d + ' de ' + MESES[r.m - 1] + ' al ' + fin.d + ' de ' + MESES[fin.m - 1]);
      }
      case 'nth': return ap + ORD[String(r.n)] + ' ' + DIAS[r.dow] + ' de ' + MESES[r.m - 1] + durTxt;
      case 'tras': return ap + 'Primer ' + DIAS[r.dow] + ' después del ' + r.d + ' de ' + MESES[r.m - 1] + durTxt;
      case 'pascua': {
        const o = +r.off || 0;
        if (o === -7 && dur === 8) return 'Semana Santa';
        const fijos = { '-7': 'Domingo de Ramos', '-3': 'Jueves Santo', '-2': 'Viernes Santo', 0: 'Domingo de Pascua', 49: 'Pentecostés', 60: 'Jueves de Corpus', 63: 'Domingo de Corpus', '-46': 'Miércoles de Ceniza' };
        if (fijos[o] && dur === 1) return ap + fijos[o];
        return ap + (o < 0 ? Math.abs(o) + ' días antes' : o + ' días después') + ' del Domingo de Pascua' + durTxt;
      }
      case 'mes': {
        const p = { principios: 'Principios de ', mediados: 'Mediados de ', finales: 'Finales de ' }[r.parte];
        return p ? p + MESES[r.m - 1] : 'En ' + MESES[r.m - 1];
      }
      case 'periodo': return 'De ' + MESES[r.m1 - 1] + ' a ' + MESES[(r.m2 || r.m1) - 1];
      default: return 'Sin fecha fija';
    }
  }

  /* ---------------- Lugares ---------------- */
  const NIVELES = { pais: 'país', region: 'región', provincia: 'provincia', comarca: 'comarca', municipio: 'municipio', barrio: 'barrio', paraje: 'paraje' };

  function indiceLugares(lista) {
    const porId = new Map(lista.map(l => [l.id, l]));
    const hijos = new Map();
    lista.forEach(l => { if (l.padre_id) { if (!hijos.has(l.padre_id)) hijos.set(l.padre_id, []); hijos.get(l.padre_id).push(l); } });
    const cadena = id => { const out = []; let x = porId.get(id); let guard = 0; while (x && guard++ < 12) { out.push(x); x = porId.get(x.padre_id); } return out; };
    // «Baza · Granada · Andalucía» (sin repetir nombres seguidos ni el país si es España)
    const etiqueta = (id, { conPais = false } = {}) => {
      const c = cadena(id);
      const nombres = [];
      c.forEach(l => {
        if (l.nivel === 'pais' && !conPais && l.nombre === 'España' && c.length > 1) return;
        if (nombres[nombres.length - 1] !== l.nombre) nombres.push(l.nombre);
      });
      return nombres.join(' · ');
    };
    const de = (id, nivel) => cadena(id).find(l => l.nivel === nivel) || null;
    return { porId, hijos, cadena, etiqueta, de };
  }

  // Solo España en la web pública: quita el nivel «España» (sus hijos pasan a ser la raíz).
  // Con internacional = true deja solo lo de otros países.
  const esEspana = (l, porId) => {
    if (typeof l.en_espana === 'boolean') return l.en_espana;
    let x = l, g = 0; while (x && x.padre_id && g++ < 12) x = porId.get(x.padre_id);
    return !!x && nrm(x.nombre) === 'espana';
  };
  function separarAmbito(lugares, fichas, internacional) {
    const porId = new Map(lugares.map(l => [l.id, l]));
    const quedan = lugares.filter(l => esEspana(l, porId) === !internacional);
    const raizEs = internacional ? null : quedan.find(l => !l.padre_id && l.nivel === 'pais');
    // «España» solo se queda como lugar si hay algo apuntado sin concretar dónde
    const usaRaiz = raizEs && fichas.some(f => f.lugar_id === raizEs.id);
    const outL = quedan.filter(l => l !== raizEs || usaRaiz).map(l => raizEs && l.padre_id === raizEs.id ? Object.assign({}, l, { padre_id: null }) : l);
    const ids = new Set(outL.map(l => l.id));
    const outF = fichas.filter(f => ids.has(f.lugar_id));
    return { lugares: outL, fichas: outF };
  }

  /* ---------------- Utilidades ---------------- */
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nrm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const urlSegura = u => /^https?:\/\//i.test(u || '') ? u : '';
  const slug = s => nrm(s).replace(/ñ/g, 'n').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'x';

  /* ---------------- Páginas para Google (rutas compartidas con el generador) ---------------- */
  // Ruta de la página de cada ficha: «fiestas/fallas-valencia.html» o «que-ver/casas-azules-juzcar.html»
  function rutasFichas(fichas, L) {
    const usadas = new Map(); const out = new Map();
    fichas.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))).forEach(f => {
      const lg = L.cadena(f.lugar_id)[0];
      let base = slug(f.nombre);
      if (lg && !base.includes(slug(lg.nombre))) base = (base + '-' + slug(lg.nombre)).slice(0, 80);
      const carpeta = f.tipo === 'siempre' ? 'que-ver/' : 'fiestas/';
      let r = carpeta + base, n = 1;
      while (usadas.has(r)) r = carpeta + base + '-' + (++n);
      usadas.set(r, true); out.set(f.id, r + '.html');
    });
    return out;
  }
  // «lugares/andalucia/granada/guadix.html»
  const rutaLugar = (id, L) => 'lugares/' + L.cadena(id).slice().reverse().map(l => slug(l.nombre)).join('/') + '.html';

  // Próxima vez que pasa (o la que está pasando), saltándose las canceladas
  function proxima(ficha, ediciones, desde) {
    const h = desde != null ? desde : hoyDn(), y = desdeDn(h).y;
    return apariciones(ficha, ediciones, y - 1, y + 2).find(x => !x.cancelada && x.b >= h) || null;
  }

  /* ---------------- Dormir y hacer allí (enlaces de afiliado) ---------------- */
  function enlacesViaje(ficha, L, ap) {
    const c = L.cadena(ficha.lugar_id);
    if (!c.length) return null;
    const sitio = c[0];
    const prov = c.find(l => l.nivel === 'provincia');
    const pais = c.find(l => l.nivel === 'pais');
    const partes = [sitio.nombre, prov && prov !== sitio ? prov.nombre : '', pais ? pais.nombre : 'España'].filter(Boolean);
    const direccion = partes.filter((v, i) => partes.indexOf(v) === i).join(', ');
    let checkin = '', checkout = '';
    if (ap && !ap.aprox && ficha.tipo === 'sucede') {
      checkin = dnAIso(ap.a);
      checkout = dnAIso(Math.max(ap.a + 1, Math.min(ap.b + 1, ap.a + 3)));
    }
    const A = CONFIG.afiliados || {};
    const q = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    let dormir;
    if (A.stay22) dormir = 'https://www.stay22.com/allez/roam?' + q({ aid: A.stay22, campaign: slug(ficha.nombre), address: direccion, checkin, checkout });
    else dormir = 'https://www.booking.com/searchresults.es.html?' + q({ ss: direccion, checkin, checkout, group_adults: checkin ? 2 : '', no_rooms: checkin ? 1 : '', aid: A.booking });
    const destino = prov || sitio;
    const hacer = A.civitatis ? 'https://www.civitatis.com/es/' + slug(destino.nombre) + '/?aid=' + encodeURIComponent(A.civitatis) : '';
    let fechas = '';
    if (checkin) fechas = textoRango(ap.a, isoADn(checkout), false) + ' ' + desdeDn(ap.a).y;
    return {
      dormir, hacer, sitio: sitio.nombre, destino: destino.nombre, fechas,
      afiliado: !!(A.stay22 || A.booking || A.civitatis)
    };
  }

  // Coordenadas de una ficha: las suyas (punto exacto) o las del lugar más concreto que las tenga
  function coordsFicha(f, L) {
    if (f && f.lat != null && f.lng != null) return { lat: +f.lat, lng: +f.lng, exacto: true };
    const c = L ? L.cadena(f.lugar_id) : [];
    const l = c.find(x => x.lat != null && x.lng != null);
    return l ? { lat: +l.lat, lng: +l.lng, exacto: false, nivel: l.nivel } : null;
  }
  // Enlace a Google Maps: al punto si lo hay; si no, a la búsqueda por nombre y lugar
  function enlaceMapa(f, L) {
    const c = coordsFicha(f, L);
    if (c && (c.exacto || c.nivel === 'municipio' || c.nivel === 'barrio')) return 'https://www.google.com/maps/search/?api=1&query=' + c.lat.toFixed(6) + '%2C' + c.lng.toFixed(6);
    const lugar = L ? L.etiqueta(f.lugar_id, { conPais: true }).split(' · ').join(', ') : '';
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((f.donde ? f.donde + ', ' : '') + (f.tipo === 'siempre' ? f.nombre + ', ' : '') + lugar);
  }

  // Distancia en línea recta entre dos puntos, en km
  function distanciaKm(p, q) {
    const r = Math.PI / 180, dLa = (q.lat - p.lat) * r, dLo = (q.lng - p.lng) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(p.lat * r) * Math.cos(q.lat * r) * Math.sin(dLo / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // Solo vale un punto concreto: el de la ficha o el de su pueblo (no el centro de una provincia)
  function puntoFino(f, L) {
    const c = coordsFicha(f, L);
    return c && (c.exacto || c.nivel === 'municipio' || c.nivel === 'barrio') ? c : null;
  }
  const textoKm = km => km < 2 ? 'aquí mismo' : 'a ' + (km < 10 ? Math.round(km) : Math.round(km / 5) * 5) + ' km';
  // «Cerca de aquí, esos días»: lo que pasa a menos de `radio` km en las fechas de la ficha
  // (un día de margen por cada lado) y lo que está siempre cerca. Para lo que está siempre,
  // las fiestas de cerca en los próximos 12 meses. eds: { ficha_id: [ediciones] }.
  function cercanas(f, todas, L, eds, { ap = null, radio = 50, radioSiempre = 40, max = 5, maxSiempre = 4, hoy = null } = {}) {
    const c0 = puntoFino(f, L); if (!c0) return null;
    const h = hoy != null ? hoy : hoyDn();
    let a, b, modo;
    if (f.tipo === 'siempre') { modo = 'año'; a = h; b = h + 365; }
    else {
      if (!ap) ap = proxima(f, eds[f.id], h);
      if (!ap) return null;
      modo = 'fechas'; a = ap.a - 1; b = ap.b + 1;
    }
    const y0 = desdeDn(a).y - 1, y1 = desdeDn(b).y;
    const fiestas = [], siempre = [];
    todas.forEach(g => {
      if (g.id === f.id) return;
      const cg = puntoFino(g, L); if (!cg) return;
      const km = distanciaKm(c0, cg);
      if (g.tipo === 'siempre') { if (km <= radioSiempre) siempre.push({ f: g, ap: null, km }); return; }
      if (km > radio) return;
      const x = apariciones(g, eds[g.id], y0, y1).filter(p => !p.cancelada && p.a <= b && p.b >= a).sort((p, q) => p.a - q.a)[0];
      if (x) fiestas.push({ f: g, ap: x, km });
    });
    // Con fechas: primero lo de fecha cierta y lo más cerca; en el año: por fecha
    if (modo === 'fechas') fiestas.sort((p, q) => (p.ap.aprox ? 1 : 0) - (q.ap.aprox ? 1 : 0) || p.km - q.km);
    else fiestas.sort((p, q) => p.ap.a - q.ap.a || p.km - q.km);
    siempre.sort((p, q) => ((q.f.sellos || []).length ? 1 : 0) - ((p.f.sellos || []).length ? 1 : 0) || p.km - q.km);
    return { modo, ap, a: modo === 'fechas' ? ap.a : a, b: modo === 'fechas' ? ap.b : b, radio, radioSiempre,
      fiestas: fiestas.slice(0, max), siempre: siempre.slice(0, maxSiempre), nFiestas: fiestas.length, nSiempre: siempre.length };
  }

  global.Escapada = {
    CONFIG, sb, ErrorSB,
    dn, desdeDn, isoADn, dnAIso, hoyDn, pascua, aplicarRegla, apariciones, textoRango, textoAprox, reglaEnPalabras, proxima,
    MESES, M3, DIAS, D3, NIVELES, indiceLugares, separarAmbito, cap, esc, nrm, urlSegura, pad, slug,
    rutasFichas, rutaLugar, enlacesViaje, coordsFicha, enlaceMapa, distanciaKm, puntoFino, textoKm, cercanas
  };
})(typeof window !== 'undefined' ? window : globalThis);
