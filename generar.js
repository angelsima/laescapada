#!/usr/bin/env node
/* La Escapada Local · generador de páginas para Google
   Lee la base de datos (solo lo público: España y publicado) y escribe una página
   estática por ficha, por lugar, por mes y por sello, más sitemap.xml y robots.txt.

   Uso:   node herramientas/generar.js
   Prueba sin conexión:   node herramientas/generar.js --datos datos.json --salida /tmp/web
   Lo lanza solo GitHub cada noche (.github/workflows/paginas.yml). */
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
require(path.join(RAIZ, 'comun.js'));
const E = globalThis.Escapada;
const { esc, cap, desdeDn, dnAIso, hoyDn, MESES, D3, M3, slug } = E;

const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const SALIDA = path.resolve(arg('--salida') || RAIZ);
const NOMBRE = 'La Escapada Local';

/* ---------- dirección pública ---------- */
function sitioBase() {
  if (E.CONFIG.sitio) return E.CONFIG.sitio.replace(/\/+$/, '');
  if (process.env.SITIO) return process.env.SITIO.replace(/\/+$/, '');
  const cname = path.join(RAIZ, 'CNAME');
  if (fs.existsSync(cname)) { const d = fs.readFileSync(cname, 'utf8').trim(); if (d) return 'https://' + d.replace(/\/+$/, ''); }
  const repo = process.env.GITHUB_REPOSITORY;
  if (repo) { const [due, nom] = repo.split('/'); return nom.toLowerCase() === due.toLowerCase() + '.github.io' ? 'https://' + nom.toLowerCase() : 'https://' + due.toLowerCase() + '.github.io/' + nom; }
  return '';
}
const SITIO = sitioBase();

/* ---------- datos ---------- */
async function leerDatos() {
  const f = arg('--datos');
  if (f) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { lugares: d.lugares || [], fichas: (d.fichas || []).filter(x => !x.estado || x.estado === 'publicada'), ediciones: d.ediciones || [], sellos: d.sellos || [] };
  }
  const [lugares, fichas, ediciones, sellos] = await Promise.all([
    E.sb.leerTodo('lugares', 'select=id,nombre,nivel,padre_id,en_espana,lat,lng&order=nombre'),
    E.sb.leerTodo('fichas', 'select=id,tipo,nombre,resumen,descripcion,lugar_id,donde,temas,sellos,regla,cuando_texto,practico,enlace,instagram,actualizado_en,lat,lng&estado=eq.publicada&order=nombre'),
    E.sb.leerTodo('ediciones', 'select=ficha_id,anio,inicio,fin,estado,nota'),
    E.sb.leer('sellos', 'select=codigo,nombre,corto,ambito,orden&order=orden')
  ]);
  return { lugares, fichas, ediciones, sellos: sellos || [] };
}

/* ---------- utilidades de página ---------- */
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');
const corto = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/[\s,.;:]+\S*$/, '') + '…' : s; };
const prefijo = ruta => '../'.repeat(ruta.split('/').length - 1);
const STAMP_COLOR = { fiti: 'fiti', fitn: 'fitn', fita: 'fita', unesco_inmaterial: 'unesco', unesco_mundial: 'unesco', parque_nacional: 'verde', biosfera: 'verde', geoparque: 'verde', parque_natural: 'verde' };

function anuncio() {
  const A = E.CONFIG.anuncios || {};
  if (!A.cliente || !A.hueco) return '';
  return '<div class="anuncio"><span>Publicidad</span><ins class="adsbygoogle" style="display:block" data-ad-client="' + esc(A.cliente) + '" data-ad-slot="' + esc(A.hueco) + '" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>';
}

function pagina({ ruta, titulo, desc, cuerpo, migas = [], ld = [], tipoOg = 'website' }) {
  const p = prefijo(ruta);
  const url = SITIO ? SITIO + '/' + ruta : '';
  const A = E.CONFIG.anuncios || {};
  if (migas.length && url) ld = ld.concat([{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: migas.map((m, i) => ({ '@type': 'ListItem', position: i + 1, name: m.t, item: m.r != null ? SITIO + '/' + m.r : url })) }]);
  return '<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n'
    + '<title>' + esc(titulo) + '</title>\n<meta name="description" content="' + esc(corto(desc, 158)) + '">\n'
    + (url ? '<link rel="canonical" href="' + esc(url) + '">\n<meta property="og:url" content="' + esc(url) + '">\n' : '')
    + '<meta property="og:title" content="' + esc(titulo.replace(' · ' + NOMBRE, '')) + '">\n<meta property="og:description" content="' + esc(corto(desc, 200)) + '">\n'
    + '<meta property="og:type" content="' + tipoOg + '">\n<meta property="og:site_name" content="' + NOMBRE + '">\n<meta property="og:locale" content="es_ES">\n'
    + '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E%3Crect width=\'32\' height=\'32\' rx=\'7\' fill=\'%232647D6\'/%3E%3Cpath d=\'M9 22l7-13 7 13\' fill=\'none\' stroke=\'%23FFC53D\' stroke-width=\'3.2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E">\n'
    + '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
    + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800&family=Figtree:wght@400;600;700&family=IBM+Plex+Mono:wght@500&display=swap">\n'
    + '<link rel="stylesheet" href="' + p + 'paginas.css">\n'
    + (A.cliente && A.hueco ? '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + esc(A.cliente) + '" crossorigin="anonymous"></script>\n' : '')
    + ld.map(o => '<script type="application/ld+json">' + json(o) + '</script>\n').join('')
    + '</head>\n<body>\n<div class="wrap">\n'
    + '<header class="top"><a class="marca" href="' + p + 'index.html">La Escapada <span>Local</span></a>'
    + '<nav aria-label="Secciones"><a href="' + p + 'index.html">Buscador</a><a href="' + p + 'lugares.html">Comunidades</a><a href="' + p + 'calendario.html">Meses</a><a href="' + p + 'sellos.html">Sellos</a></nav></header>\n'
    + (migas.length ? '<nav class="migas" aria-label="Estás en">' + migas.map((m, i) => i < migas.length - 1 ? '<a href="' + p + (m.r || 'index.html') + '">' + esc(m.t) + '</a>' : '<span aria-current="page">' + esc(m.t) + '</span>').join('<i>›</i>') + '</nav>\n' : '')
    + '<main>\n' + cuerpo + '\n</main>\n'
    + '<footer class="pie">Las fechas «previstas» salen de la regla de cada año y aún no son oficiales: confírmalas en la web del organizador antes de reservar.'
    + '<br><a href="' + p + 'index.html">Busca por fechas y lugar en ' + NOMBRE + '</a></footer>\n'
    + '</div>\n</body>\n</html>\n';
}

/* ---------- principal ---------- */
(async function () {
  const bruto = await leerDatos();
  const amb = E.separarAmbito(bruto.lugares, bruto.fichas, false);
  const lugares = amb.lugares, fichas = amb.fichas, sellos = bruto.sellos;
  const L = E.indiceLugares(lugares);
  const EDS = {}; bruto.ediciones.forEach(e => (EDS[e.ficha_id] = EDS[e.ficha_id] || []).push(e));
  const SELLO = Object.fromEntries(sellos.map(s => [s.codigo, s]));
  const RUTAS = E.rutasFichas(fichas, L);
  const hoy = hoyDn(), H = desdeDn(hoy).y, M = desdeDn(hoy).m;
  const ANIO = M >= 10 ? H + 1 : H;          // año que se anuncia en los títulos
  const AP = new Map(fichas.map(f => [f.id, f.tipo === 'siempre' ? null : E.proxima(f, EDS[f.id], hoy)]));

  // Qué páginas hay
  const enLugar = new Map();   // lugar → fichas de su zona
  fichas.forEach(f => L.cadena(f.lugar_id).forEach(l => { if (!enLugar.has(l.id)) enLugar.set(l.id, []); enLugar.get(l.id).push(f); }));
  const rutaL = id => E.rutaLugar(id, L);
  const migasLugar = id => [{ t: 'Inicio', r: 'index.html' }, { t: 'Comunidades', r: 'lugares.html' }].concat(L.cadena(id).slice().reverse().filter(l => l.nivel !== 'pais').map(l => ({ t: l.nombre, r: rutaL(l.id) })));
  const sitioDe = f => L.cadena(f.lugar_id)[0];
  const etiqueta = id => L.etiqueta(id);

  const fechaTxt = (f, ap) => {
    if (!ap) return 'Siempre';
    if (ap.aprox) return E.textoAprox(ap, f.regla) + ' ' + desdeDn(ap.a).y;
    if (ap.a === ap.b) { const A = desdeDn(ap.a); return cap(E.DIAS[A.w]) + ' ' + A.d + ' de ' + MESES[A.m - 1] + ' de ' + A.y; }
    return E.textoRango(ap.a, ap.b, true) + ' ' + desdeDn(ap.b).y;
  };
  const estadoTxt = ap => !ap ? '' : ap.estado === 'confirmada' ? 'Confirmada' : ap.aprox ? 'Más o menos' : ap.estado === 'provisional' ? 'Provisional' : 'Prevista';
  const sellosHTML = (f, p) => (f.sellos || []).filter(s => SELLO[s]).map(s => '<a class="sello st-' + (STAMP_COLOR[s] || 'otro') + '" href="' + p + 'sellos/' + slug(s) + '.html" title="' + esc(SELLO[s].nombre) + '">' + esc(SELLO[s].corto) + '</a>').join('');
  const fila = (f, ap, p, opts = {}) => {
    const r = RUTAS.get(f.id);
    const A = ap ? desdeDn(ap.a) : null;
    const caja = !ap ? '<span class="dia"><b>∞</b><small>siempre</small></span>'
      : ap.aprox ? '<span class="dia apx"><b>~</b><small>' + M3[A.m - 1] + '</small></span>'
      : '<span class="dia"><b>' + A.d + (ap.b !== ap.a ? '<em>–' + desdeDn(ap.b).d + '</em>' : '') + '</b><small>' + D3[A.w] + ' · ' + M3[A.m - 1] + '</small></span>';
    return '<li><a class="fila' + (ap && ap.aprox ? ' apx' : '') + '" href="' + p + r + '">' + caja
      + '<span class="cu"><b>' + esc(f.nombre) + '</b><span>' + esc((opts.sinLugar ? fechaTxt(f, ap) : etiqueta(f.lugar_id) + (ap ? ' · ' + fechaTxt(f, ap) : '')) + (opts.km != null ? ' · ' + E.textoKm(opts.km) : '')) + '</span>'
      + (ap ? '<span class="est e-' + slug(estadoTxt(ap)) + '">' + estadoTxt(ap) + '</span>' : '') + '</span></a></li>';
  };
  const porFecha = (x, y) => (x.ap ? x.ap.a : 1e9) - (y.ap ? y.ap.a : 1e9) || x.f.nombre.localeCompare(y.f.nombre, 'es');
  // Agrupa por mes (de la próxima vez que pasa)
  const porMeses = (items, p, opts) => {
    const g = new Map();
    items.filter(x => x.ap).sort(porFecha).forEach(x => { const A = desdeDn(x.ap.a); const k = A.y * 100 + A.m; if (!g.has(k)) g.set(k, []); g.get(k).push(x); });
    let h = '', n = 0;
    g.forEach((xs, k) => {
      h += '<section class="mes"><h2>' + cap(MESES[k % 100 - 1]) + ' <span>' + Math.floor(k / 100) + '</span></h2><ul class="lista">' + xs.map(x => fila(x.f, x.ap, p, opts)).join('') + '</ul></section>';
      if (++n === 2) h += anuncio();
    });
    return h;
  };

  const paginas = [];   // { ruta, html }
  const pon = (ruta, html) => paginas.push({ ruta, html });

  /* ----- una página por ficha ----- */
  fichas.forEach(f => {
    const ruta = RUTAS.get(f.id), p = prefijo(ruta);
    const ap = AP.get(f.id);
    const sitio = sitioDe(f);
    const prov = L.cadena(f.lugar_id).find(l => l.nivel === 'provincia');
    const region = L.cadena(f.lugar_id).find(l => l.nivel === 'region');
    const lugarTxt = etiqueta(f.lugar_id);
    const anio = ap ? desdeDn(ap.a).y : null;
    const siempre = f.tipo === 'siempre';

    // Fechas: la próxima y la siguiente
    let fechas = '';
    if (!siempre) {
      const y0 = ap ? desdeDn(ap.a).y : H;
      const aps = E.apariciones(f, EDS[f.id], y0, y0 + 1);
      fechas = '<div class="fechas">' + aps.map(x => x.cancelada
        ? '<div class="f"><span class="a">' + x.y + '</span><span class="r">No se celebra</span>' + (x.nota ? '<span class="nt">' + esc(x.nota) + '</span>' : '') + '</div>'
        : '<div class="f' + (x.estado === 'confirmada' ? ' ok' : '') + '"><span class="a">' + x.y + '</span><span class="r">' + esc(fechaTxt(f, x).replace(/ de \d{4}$/, '').replace(/ \d{4}$/, '')) + '</span><span class="est e-' + slug(estadoTxt(x)) + '">' + estadoTxt(x) + '</span>' + (x.nota ? '<span class="nt">' + esc(x.nota) + '</span>' : '') + '</div>').join('')
        + '</div><p class="cada">Cada año: ' + esc(f.cuando_texto || E.reglaEnPalabras(f.regla)) + '</p>';
    }

    // Dormir y hacer allí
    const v = E.enlacesViaje(f, L, ap);
    const viaje = v ? '<aside class="viaje"><h2>' + esc(v.fechas ? 'Duerme en ' + v.sitio + ' esos días' : 'Tu escapada a ' + v.sitio) + '</h2><div class="bts">'
      + '<a class="btn pri" href="' + esc(v.dormir) + '" target="_blank" rel="noopener sponsored">Ver alojamiento' + (v.fechas ? ' · ' + esc(v.fechas) : '') + '</a>'
      + (v.hacer ? '<a class="btn" href="' + esc(v.hacer) + '" target="_blank" rel="noopener sponsored">Qué hacer en ' + esc(v.destino) + '</a>' : '') + '</div>'
      + (v.fechas ? '<small>Con las fechas ' + (ap.estado === 'confirmada' ? 'confirmadas' : 'previstas') + ' ya puestas. Las fiestas grandes llenan pronto: mira con tiempo.</small>' : '')
      + (v.afiliado ? '<small>Si reservas desde aquí, esta web se lleva una pequeña comisión y a ti no te cuesta más.</small>' : '') + '</aside>' : '';

    const pr = f.practico || {};
    const practico = [['inscripcion', 'Entradas o inscripción'], ['cortes', 'Cortes y tráfico'], ['alojamiento', 'Alojamiento'], ['consejo', 'Consejo']].filter(([k]) => pr[k]).map(([k, t]) => '<section class="bloque"><h2>' + t + '</h2><p>' + esc(pr[k]) + '</p></section>').join('');
    const enl = E.urlSegura(f.enlace), ig = E.urlSegura(f.instagram);

    // Cerca de aquí (por distancia): esos días, y lo que está siempre cerca
    const cer = E.cercanas(f, fichas, L, EDS, { ap, hoy, max: 6, maxSiempre: 4 });
    const yaCerca = new Set(cer ? cer.fiestas.concat(cer.siempre).map(x => x.f.id) : []);
    let cercaHTML = '';
    if (cer && (cer.fiestas.length || cer.siempre.length)) {
      cercaHTML = '<section class="mas cerca"><h2>' + (cer.modo === 'fechas' ? 'Cerca de aquí esos días' : 'Fiestas cerca de aquí') + '</h2>'
        + '<p class="nota">' + esc(cer.modo === 'fechas' ? fechaTxt(f, ap) + ' · a menos de ' + cer.radio + ' km en línea recta' : 'En los próximos 12 meses · a menos de ' + cer.radio + ' km en línea recta') + '</p>'
        + (cer.fiestas.length ? '<ul class="lista">' + cer.fiestas.map(x => fila(x.f, x.ap, p, { km: x.km })).join('') + '</ul>' : '')
        + (cer.siempre.length ? '<h3>' + (cer.modo === 'fechas' ? 'Y para ver de camino' : 'Más para ver cerca') + '</h3><ul class="lista">' + cer.siempre.map(x => fila(x.f, null, p, { km: x.km })).join('') + '</ul>' : '')
        + '</section>';
    }
    // Enlaces internos: misma provincia y mismas fechas
    const zona = prov || region || sitio;
    const cerca = zona.nivel === 'pais' ? [] : (enLugar.get(zona.id) || []).filter(x => x.id !== f.id && !yaCerca.has(x.id)).map(x => ({ f: x, ap: AP.get(x.id) })).sort(porFecha).slice(0, 8);
    let mismas = [];
    if (ap && !ap.aprox) mismas = fichas.filter(x => x.id !== f.id && x.tipo !== 'siempre').map(x => ({ f: x, ap: AP.get(x.id) }))
      .filter(x => x.ap && !x.ap.aprox && x.ap.a <= ap.b + 3 && x.ap.b >= ap.a - 3 && !cerca.some(c => c.f.id === x.f.id) && !yaCerca.has(x.f.id)).sort(porFecha).slice(0, 6);

    const titulo = siempre ? f.nombre + ' (' + sitio.nombre + '): qué ver · ' + NOMBRE
      : f.nombre + (anio ? ' ' + anio : '') + ': fechas y qué saber · ' + NOMBRE;
    const desc = (siempre ? '' : (ap ? fechaTxt(f, ap) + (ap.estado === 'confirmada' ? ' (confirmado)' : ap.aprox ? ' (aproximado)' : ' (previsto)') + '. ' : '')) + (f.resumen || f.nombre + ' en ' + lugarTxt + '.');

    const ld = [];
    if (ap && !ap.aprox && f.tipo === 'sucede' && SITIO) {
      ld.push({
        '@context': 'https://schema.org', '@type': 'Event', name: f.nombre,
        startDate: dnAIso(ap.a), endDate: dnAIso(ap.b),
        eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        location: Object.assign({ '@type': 'Place', name: f.donde || sitio.nombre, address: { '@type': 'PostalAddress', addressLocality: sitio.nombre, addressRegion: (prov || region || sitio).nombre, addressCountry: 'ES' } }, (() => { const c = E.coordsFicha(f, L); return c ? { geo: { '@type': 'GeoCoordinates', latitude: +c.lat.toFixed(5), longitude: +c.lng.toFixed(5) } } : {}; })()),
        description: f.resumen || undefined, url: SITIO + '/' + ruta
      });
    }

    const cuerpo = '<article class="ficha">'
      + '<p class="tipo">' + ({ sucede: 'Fiesta y evento', temporada: 'De temporada', siempre: 'Siempre está' })[f.tipo] + '</p>'
      + '<h1>' + esc(f.nombre) + '</h1>'
      + '<p class="lugar">' + esc(lugarTxt) + (f.donde ? ' · ' + esc(f.donde) : '') + '</p>'
      + ((f.sellos || []).length ? '<div class="sellos">' + sellosHTML(f, p) + '</div>' : '')
      + fechas
      + (f.resumen ? '<p class="texto">' + esc(f.resumen) + '</p>' : '')
      + (f.descripcion ? '<p class="texto">' + esc(f.descripcion) + '</p>' : '')
      + viaje
      + practico
      + ((f.temas || []).length ? '<p class="temas">' + f.temas.map(t => '<span>' + esc(t) + '</span>').join('') + '</p>' : '')
      + '<div class="acciones"><a class="btn" href="' + p + 'index.html?donde=' + encodeURIComponent(sitio.id) + '#f-' + f.id + '">Qué más hay en ' + esc(sitio.nombre) + '</a>'
      + (enl ? '<a class="btn" href="' + esc(enl) + '" target="_blank" rel="noopener">Web oficial</a>' : '')
      + '<a class="btn" href="' + esc(E.enlaceMapa(f, L)) + '" target="_blank" rel="noopener">Ver en Google Maps</a>'
      + (ig ? '<a class="btn" href="' + esc(ig) + '" target="_blank" rel="noopener">Instagram</a>' : '') + '</div>'
      + cercaHTML
      + anuncio()
      + (cerca.length ? '<section class="mas"><h2>Más en ' + esc(zona.nombre) + '</h2><ul class="lista">' + cerca.map(x => fila(x.f, x.ap, p)).join('') + '</ul><a class="ver" href="' + p + rutaL(zona.id) + '">Todo lo de ' + esc(zona.nombre) + ' →</a></section>' : '')
      + (mismas.length ? '<section class="mas"><h2>Por las mismas fechas en otros sitios</h2><ul class="lista">' + mismas.map(x => fila(x.f, x.ap, p)).join('') + '</ul></section>' : '')
      + '</article>';
    pon(ruta, pagina({ ruta, titulo, desc, cuerpo, migas: migasLugar(f.lugar_id).concat([{ t: f.nombre }]), ld, tipoOg: 'article' }));
  });

  /* ----- una página por lugar ----- */
  lugares.forEach(l => {
    const fs_ = enLugar.get(l.id); if (!fs_ || !fs_.length || l.nivel === 'pais') return;
    const ruta = rutaL(l.id), p = prefijo(ruta);
    const items = fs_.map(f => ({ f, ap: AP.get(f.id) }));
    const con = items.filter(x => x.ap), siempre = items.filter(x => !x.ap);
    const hijos = (L.hijos.get(l.id) || []).filter(h => enLugar.has(h.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const destacadas = con.filter(x => (x.f.sellos || []).length).slice(0, 3).map(x => x.f.nombre);
    const titulo = 'Fiestas en ' + l.nombre + ' ' + ANIO + ': calendario y qué ver · ' + NOMBRE;
    const desc = con.length + (con.length === 1 ? ' fiesta' : ' fiestas') + ' en ' + l.nombre + ' con sus fechas de ' + ANIO + (siempre.length ? ' y ' + siempre.length + ' cosas que ver todo el año' : '') + (destacadas.length ? ': ' + destacadas.join(', ') + '…' : '.');
    const cuerpo = '<h1>Fiestas en ' + esc(l.nombre) + '</h1>'
      + '<p class="intro">' + con.length + (con.length === 1 ? ' fiesta o evento' : ' fiestas y eventos') + (siempre.length ? ' y ' + siempre.length + (siempre.length === 1 ? ' sitio que ver' : ' sitios que ver') : '') + ' en ' + esc(L.etiqueta(l.id)) + ', ordenados por la próxima vez que pasan.</p>'
      + '<p><a class="btn pri" href="' + p + 'index.html?donde=' + encodeURIComponent(l.id) + '">Buscar en ' + esc(l.nombre) + ' por fechas</a></p>'
      + (hijos.length ? '<nav class="sub" aria-label="Dentro de ' + esc(l.nombre) + '">' + hijos.map(h => '<a href="' + p + rutaL(h.id) + '">' + esc(h.nombre) + ' <span>' + enLugar.get(h.id).length + '</span></a>').join('') + '</nav>' : '')
      + porMeses(con, p)
      + (siempre.length ? '<section class="mes"><h2>Qué ver todo el año</h2><ul class="lista">' + siempre.sort(porFecha).map(x => fila(x.f, null, p)).join('') + '</ul></section>' : '');
    pon(ruta, pagina({ ruta, titulo, desc, cuerpo, migas: migasLugar(l.id) }));
  });

  // Índice de comunidades
  {
    const ruta = 'lugares.html';
    const raices = lugares.filter(l => !l.padre_id && l.nivel !== 'pais' && enLugar.has(l.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const cuerpo = '<h1>Fiestas por comunidades</h1><p class="intro">Elige una comunidad o provincia para ver su calendario de fiestas y qué ver.</p>'
      + '<div class="rejilla">' + raices.map(r => '<section><h2><a href="' + rutaL(r.id) + '">' + esc(r.nombre) + '</a> <span>' + enLugar.get(r.id).length + '</span></h2>'
        + '<p>' + (L.hijos.get(r.id) || []).filter(h => enLugar.has(h.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(h => '<a href="' + rutaL(h.id) + '">' + esc(h.nombre) + '</a>').join(' · ') + '</p></section>').join('') + '</div>';
    pon(ruta, pagina({ ruta, titulo: 'Fiestas de España por comunidades ' + ANIO + ' · ' + NOMBRE, desc: 'Calendario de fiestas tradicionales, de interés turístico y qué ver en cada comunidad, provincia y pueblo de España.', cuerpo, migas: [{ t: 'Inicio', r: 'index.html' }, { t: 'Comunidades' }] }));
  }

  /* ----- una página por mes (de este mes a diciembre del año que viene) ----- */
  const meses = [];
  for (let y = H; y <= H + 1; y++) for (let m = (y === H ? M : 1); m <= 12; m++) {
    const a = E.dn(y, m, 1), b = E.dn(y, m + 1, 1) - 1;
    const items = [];
    fichas.forEach(f => {
      if (f.tipo === 'siempre') return;
      E.apariciones(f, EDS[f.id], y - 1, y).filter(x => !x.cancelada && x.a <= b && x.b >= a).forEach(ap => items.push({ f, ap }));
    });
    if (!items.length) continue;
    const ruta = 'calendario/' + y + '/' + slug(MESES[m - 1]) + '.html', p = prefijo(ruta);
    meses.push({ y, m, ruta, n: items.length });
    const exactos = items.filter(x => !x.ap.aprox).sort(porFecha), aprox = items.filter(x => x.ap.aprox).sort(porFecha);
    // Por comunidades
    const grupos = new Map();
    exactos.forEach(x => { const r = L.cadena(x.f.lugar_id).slice(-1)[0]; if (!grupos.has(r.id)) grupos.set(r.id, { r, xs: [] }); grupos.get(r.id).xs.push(x); });
    const gl = [...grupos.values()].sort((u, v) => v.xs.length - u.xs.length || u.r.nombre.localeCompare(v.r.nombre, 'es'));
    const nombres = exactos.filter(x => (x.f.sellos || []).length).slice(0, 3).map(x => x.f.nombre);
    const cuerpo = '<h1>Fiestas en ' + MESES[m - 1] + ' de ' + y + '</h1>'
      + '<p class="intro">' + items.length + ' fiestas y eventos en España en ' + MESES[m - 1] + ' de ' + y + (aprox.length ? ' (' + aprox.length + ' todavía sin día exacto)' : '') + ', por comunidades.</p>'
      + '<p><a class="btn pri" href="' + p + 'index.html?desde=' + dnAIso(a) + '&amp;hasta=' + dnAIso(b) + '">Filtrar ' + MESES[m - 1] + ' por lugar o tema</a></p>'
      + gl.map((g, i) => '<section class="mes"><h2>' + (g.r.nivel === 'pais' ? 'Por toda España' : '<a href="' + p + rutaL(g.r.id) + '">' + esc(g.r.nombre) + '</a>') + ' <span>' + g.xs.length + '</span></h2><ul class="lista">' + g.xs.map(x => fila(x.f, x.ap, p)).join('') + '</ul></section>' + (i === 1 ? anuncio() : '')).join('')
      + (aprox.length ? '<section class="mes"><h2>Más o menos en ' + MESES[m - 1] + '</h2><ul class="lista">' + aprox.map(x => fila(x.f, x.ap, p)).join('') + '</ul></section>' : '')
      + '<nav class="pasos">' + '</nav>';
    pon(ruta, pagina({ ruta, titulo: 'Fiestas en ' + MESES[m - 1] + ' de ' + y + ' en España: calendario · ' + NOMBRE,
      desc: items.length + ' fiestas y eventos en España en ' + MESES[m - 1] + ' de ' + y + (nombres.length ? ', entre ellas ' + nombres.join(', ') : '') + '. Con fechas previstas y confirmadas.',
      cuerpo, migas: [{ t: 'Inicio', r: 'index.html' }, { t: 'Meses', r: 'calendario.html' }, { t: cap(MESES[m - 1]) + ' ' + y }] }));
  }
  // Flechas entre meses
  paginas.forEach(pg => {
    const i = meses.findIndex(x => x.ruta === pg.ruta); if (i < 0) return;
    const ant = meses[i - 1], sig = meses[i + 1];
    pg.html = pg.html.replace('<nav class="pasos"></nav>', '<nav class="pasos">' + (ant ? '<a href="../../' + ant.ruta + '">← ' + cap(MESES[ant.m - 1]) + ' ' + ant.y + '</a>' : '<span></span>') + (sig ? '<a href="../../' + sig.ruta + '">' + cap(MESES[sig.m - 1]) + ' ' + sig.y + ' →</a>' : '') + '</nav>');
  });
  {
    const ruta = 'calendario.html';
    const anios = [...new Set(meses.map(x => x.y))];
    const cuerpo = '<h1>Calendario de fiestas</h1><p class="intro">Todas las fiestas de España mes a mes, con fechas previstas aunque aún no sean oficiales.</p>'
      + anios.map(y => '<section class="mes"><h2>' + y + '</h2><div class="meses">' + meses.filter(x => x.y === y).map(x => '<a href="' + x.ruta + '"><b>' + cap(MESES[x.m - 1]) + '</b><span>' + x.n + '</span></a>').join('') + '</div></section>').join('');
    pon(ruta, pagina({ ruta, titulo: 'Calendario de fiestas de España ' + ANIO + ' mes a mes · ' + NOMBRE, desc: 'Fiestas tradicionales y de interés turístico de España mes a mes, con las fechas de ' + H + ' y ' + (H + 1) + '.', cuerpo, migas: [{ t: 'Inicio', r: 'index.html' }, { t: 'Meses' }] }));
  }

  /* ----- una página por sello ----- */
  const usados = sellos.filter(s => fichas.some(f => (f.sellos || []).includes(s.codigo)));
  usados.forEach(s => {
    const ruta = 'sellos/' + slug(s.codigo) + '.html', p = prefijo(ruta);
    const items = fichas.filter(f => (f.sellos || []).includes(s.codigo)).map(f => ({ f, ap: AP.get(f.id) }));
    const con = items.filter(x => x.ap), siempre = items.filter(x => !x.ap);
    const cuerpo = '<p class="sello-grande st-' + (STAMP_COLOR[s.codigo] || 'otro') + '">' + esc(s.corto) + '</p><h1>' + esc(s.nombre) + '</h1>'
      + '<p class="intro">' + items.length + ' en España' + (con.length ? ', con las fechas de su próxima edición' : '') + '.</p>'
      + '<p><a class="btn pri" href="' + p + 'index.html?sellos=' + encodeURIComponent(s.codigo) + '">Buscar por fechas con este sello</a></p>'
      + porMeses(con, p)
      + (siempre.length ? '<section class="mes"><h2>Todo el año</h2><ul class="lista">' + siempre.sort(porFecha).map(x => fila(x.f, null, p)).join('') + '</ul></section>' : '');
    pon(ruta, pagina({ ruta, titulo: s.nombre + ': calendario ' + ANIO + ' · ' + NOMBRE, desc: 'Las ' + items.length + ' ' + s.nombre.toLowerCase() + ' de España' + (con.length ? ' ordenadas por fecha, con las fechas de ' + ANIO : '') + '.', cuerpo, migas: [{ t: 'Inicio', r: 'index.html' }, { t: 'Sellos', r: 'sellos.html' }, { t: s.corto }] }));
  });
  {
    const ruta = 'sellos.html';
    const cuerpo = '<h1>Sellos oficiales</h1><p class="intro">Fiestas de interés turístico, patrimonio de la UNESCO, parques nacionales y reservas de la biosfera.</p>'
      + '<div class="rejilla">' + usados.map(s => '<section><h2><a href="sellos/' + slug(s.codigo) + '.html">' + esc(s.nombre) + '</a> <span>' + fichas.filter(f => (f.sellos || []).includes(s.codigo)).length + '</span></h2></section>').join('') + '</div>';
    pon(ruta, pagina({ ruta, titulo: 'Fiestas de interés turístico y sellos oficiales de España · ' + NOMBRE, desc: 'Fiestas de Interés Turístico Internacional y Nacional, patrimonio de la UNESCO, parques nacionales y reservas de la biosfera de España.', cuerpo, migas: [{ t: 'Inicio', r: 'index.html' }, { t: 'Sellos' }] }));
  }

  /* ----- escribir ----- */
  for (const d of ['fiestas', 'que-ver', 'lugares', 'calendario', 'sellos']) fs.rmSync(path.join(SALIDA, d), { recursive: true, force: true });
  for (const pg of paginas) {
    const f = path.join(SALIDA, pg.ruta);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, pg.html);
  }
  fs.copyFileSync(path.join(__dirname, 'paginas.css'), path.join(SALIDA, 'paginas.css'));
  if (SITIO) {
    const urls = [SITIO + '/'].concat(paginas.map(pg => SITIO + '/' + pg.ruta));
    fs.writeFileSync(path.join(SALIDA, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map(u => '<url><loc>' + esc(u) + '</loc></url>').join('\n') + '\n</urlset>\n');
  }
  fs.writeFileSync(path.join(SALIDA, 'robots.txt'), 'User-agent: *\nDisallow: /admin.html\n' + (SITIO ? 'Sitemap: ' + SITIO + '/sitemap.xml\n' : ''));
  const A = E.CONFIG.anuncios || {};
  if (A.cliente) fs.writeFileSync(path.join(SALIDA, 'ads.txt'), 'google.com, ' + A.cliente.replace(/^ca-/, '') + ', DIRECT, f08c47fec0942fa0\n');
  const n = k => paginas.filter(pg => pg.ruta.startsWith(k)).length;
  console.log('Páginas: ' + paginas.length + ' (fichas ' + (n('fiestas/') + n('que-ver/')) + ', lugares ' + n('lugares/') + ', meses ' + n('calendario/') + ', sellos ' + n('sellos/') + ')');
  console.log(SITIO ? 'Dirección: ' + SITIO : 'Aviso: sin dirección pública; no se ha escrito sitemap.xml (rellena CONFIG.sitio en comun.js).');
})().catch(err => { console.error('No se han podido generar las páginas:', err.message || err); process.exit(1); });
