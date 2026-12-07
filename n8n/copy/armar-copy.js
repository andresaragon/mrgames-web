// Texto de las publicaciones automáticas de Mr Games (Facebook e Instagram).
// Fuente única: scripts/n8n-copy.mjs lo inserta en el nodo «Armar copy» de los dos workflows (quita los `export`).
// Precio, nombre y enlaces salen de la BD; los bonos, de las reglas publicadas en /bonos. Nunca los redacta un LLM.
// Cada día de la semana (isodow, hora de Bogotá) tiene su formato, para que el feed no repita el mismo post.

export const WHATSAPP = '573235045163';
export const WHATSAPP_VISIBLE = '+57 323 504 5163';

export const cop = (n) => '$' + Math.round(Number(n)).toLocaleString('es-CO') + ' COP';

// Reglas de app/bonos/page.tsx: bono de $25.000 para juegos de más de $99.000 y de $15.000 para los demás;
// hasta $59.000 bono garantizado, de $60.000 a $99.000 eliges juego de regalo o bono, desde $100.000 regalo + bono.
/** @param {number | string} precio */
export function bonoDe(precio) {
  const p = Number(precio);
  const valor = p > 99000 ? 25000 : 15000;
  if (p < 60000) return { tipo: 'bono', valor, texto: `💰 Con este juego te llevas un bono de ${cop(valor)} para tu próxima compra.` };
  if (p < 100000) return { tipo: 'elige', valor, texto: `🎁 Con este juego eliges: un juego de regalo o un bono de ${cop(valor)} para tu próxima compra.` };
  return { tipo: 'regalo_y_bono', valor, texto: `🎁 Con este juego te llevas un juego de regalo Y un bono de ${cop(valor)} para tu próxima compra.` };
}

const GANCHOS = {
  combo: ['🧩 COMBO DE LA SEMANA', '🧩 Arranca la semana con combo', '🧩 El combo de esta semana'],
  versus: ['⚔️ ¿CUÁL TE LLEVAS?', '⚔️ Duelo de la semana: ¿cuál eliges?', '⚔️ Solo puedes elegir uno… ¿cuál?'],
  viernes: ['🎁 FIN DE SEMANA CON REGALO', '🎁 Viernes de regalo', '🎁 Para el fin de semana: juego + regalo'],
  sabado: ['🎯 SÁBADO DE ELEGIR', '🎯 Sábado: tú eliges tu premio', '🎯 Este juego viene con premio a tu elección'],
  domingo: ['📌 ¿Ya sabes cómo funcionan nuestros bonos?', '📌 Cada compra en Mr Games te devuelve algo', '📌 Domingo de bonos'],
  dia: ['🎮 JUEGO DEL DÍA', '🎮 Recomendado de hoy', '🎮 Hoy te recomendamos'],
};

const CTAS = ['Escríbenos por WhatsApp y te lo apartamos', 'Pregunta disponibilidad por WhatsApp', 'Haz tu pedido por WhatsApp'];

const TAGS_PLATAFORMA = {
  Xbox: ['#Xbox', '#XboxColombia', '#XboxSeriesX', '#XboxOne', '#XboxGames'],
  'PlayStation 5': ['#PS5', '#PlayStation5', '#PlayStationColombia', '#PlayStation'],
  'Nintendo Switch': ['#NintendoSwitch', '#SwitchColombia', '#Nintendo'],
  PC: ['#PCGaming', '#Steam', '#PCGamerColombia'],
};
const TAGS_GENERALES = ['#Videojuegos', '#GamerColombia', '#JuegosColombia', '#Gaming', '#Gamer', '#TiendaGamer'];
const TAGS_UBICACION = ['#Colombia', '#GamersDeColombia'];

export const LIMITE = { facebook: 2000, instagram: 2200 };

// Formato según el día (1 = lunes … 7 = domingo). Lunes y miércoles necesitan otros juegos; viernes y sábado, un juego
// del tramo que anuncian (el título no puede prometer un premio que ese precio no da). Si no, juego del día.
/** @param {number} dia @param {any[] | undefined} extras @param {number | string} precio */
export function formatoDe(dia, extras, precio) {
  const n = Array.isArray(extras) ? extras.length : 0;
  const tipo = bonoDe(precio).tipo;
  if (dia === 1 && n >= 2) return 'combo';
  if (dia === 3 && n >= 1) return 'versus';
  if (dia === 5 && tipo === 'regalo_y_bono') return 'viernes';
  if (dia === 6 && tipo === 'elige') return 'sabado';
  if (dia === 7) return 'domingo';
  return 'dia';
}

/**
 * @param {any} p
 * @param {{ red: string, dia: number | string, extras?: any[], rnd?: () => number }} opciones
 */
export function armarCopy(p, { red, dia, extras = [], rnd = Math.random }) {
  if (red !== 'facebook' && red !== 'instagram') throw new Error(`red desconocida: ${red}`);
  if (!p || !p.slug || !p.image_url || !(Number(p.price) > 0)) {
    throw new Error(`Producto ${p && p.id} con datos incompletos (slug/imagen/precio)`);
  }
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const shuffle = (arr) => arr.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const fb = red === 'facebook';
  const ficha = (slug) => (fb ? 'https://' : '') + `mrgames.com.co/producto/${slug}`;
  const nombre = (g) => `${g.name}${g.platform ? ' · ' + g.platform : ''}`;
  const validos = (extras || []).filter((g) => g && g.name && g.slug && Number(g.price) > 0);
  const formato = formatoDe(Number(dia), validos, p.price);
  const bono = bonoDe(p.price);

  let cuerpo;
  if (formato === 'combo') {
    const juegos = [p, ...validos.slice(0, 2)];
    cuerpo = [
      ...juegos.map((g, i) => `${i + 1}️⃣ ${nombre(g)} — ${cop(g.price)}`),
      '',
      '🎁 Arma tu combo: tu 2do y 3er juego llevan bono o regalo.',
      'Arma el tuyo con estos o con cualquier juego del catálogo.',
    ];
  } else if (formato === 'versus') {
    const otro = validos[0];
    cuerpo = [
      `1️⃣ ${nombre(p)} — ${cop(p.price)}`,
      `2️⃣ ${nombre(otro)} — ${cop(otro.price)}`,
      '',
      '👇 Comenta 1 o 2 y cuéntanos por qué.',
      '🎁 Y si te llevas los dos, el 2do juego lleva bono o regalo.',
    ];
  } else if (formato === 'domingo') {
    cuerpo = [
      `🎮 ${nombre(p)}`,
      `💰 ${cop(p.price)}`,
      '',
      'En Mr Games cada compra te devuelve algo:',
      '• Hasta $59.000: bono de $15.000 para tu próxima compra.',
      '• De $60.000 a $99.000: eliges juego de regalo o bono.',
      '• Desde $100.000: juego de regalo Y bono de $25.000.',
      '• Refieres a un amigo y compra: ambos ganan.',
    ];
  } else {
    cuerpo = [`🎮 ${nombre(p)}`, `💰 ${cop(p.price)}`, '', bono.texto];
  }

  const plat = TAGS_PLATAFORMA[p.platform] || ['#Xbox', '#XboxColombia'];
  const hashtags = ['#MrGames', ...shuffle(plat).slice(0, 2), ...shuffle(TAGS_GENERALES).slice(0, 2), pick(TAGS_UBICACION)]
    .filter((t, i, a) => a.indexOf(t) === i)
    .join(' ');
  const interes = formato === 'combo'
    ? `el combo de la semana: ${[p, ...validos.slice(0, 2)].map((g) => g.name).join(', ')}`
    : `${p.name} (${p.platform || 'consola'})`;
  const wa = fb ? `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola Mr Games, me interesa ${interes}.`)}` : WHATSAPP_VISIBLE;

  const caption = [
    pick(GANCHOS[formato]),
    '',
    ...cuerpo,
    '',
    `🛒 Ficha completa: ${ficha(p.slug)}`,
    `💬 ${pick(CTAS)}: ${wa}`,
    `📋 Condiciones de bonos: ${fb ? 'https://' : ''}mrgames.com.co/bonos`,
    '',
    hashtags,
  ].join('\n');

  if (caption.length > LIMITE[red]) throw new Error(`Caption demasiado largo para ${red}`);
  return { caption, formato };
}
