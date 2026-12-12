import {spanish} from './locales/es.js';

const key = 'suarez-language';
const params = new URLSearchParams(location.search);
let language = params.get('lang');
try { if (!['en', 'es'].includes(language)) language = localStorage.getItem(key); } catch {}
if (!['en', 'es'].includes(language)) language = 'en';
const originals = new WeakMap();
const attributes = new WeakMap();
const ignored = 'script,style,noscript,code,pre,[translate="no"],[data-language-toggle]';
export const locale = () => language === 'es' ? 'es-US' : 'en-US';
export function translate(value) {
  if (language !== 'es') return value;
  const text = value.replace(/\s+/g, ' ').trim();
  let result = spanish[text];
  if (!result) {
    const arrow = text.match(/^(.*?)\s*([↗↘])$/);
    if (arrow && spanish[arrow[1]]) result = spanish[arrow[1]] + ' ' + arrow[2];
  }
  // Text that follows a name kept in its own tag starts with the separator: "· 3 min walk".
  if (!result && text.startsWith('· ')) result = '· ' + translate(text.slice(2));
  if (!result && text.includes(' · ')) result = text.split(' · ').map(part => translate(part)).join(' · ');
  if (!result && text.includes(' | ')) result = text.split(' | ').map(part => spanish[part] || part).join(' | ');
  if (!result) {
    for (const [pattern, replacement] of patterns) {
      if (pattern.test(text)) { result = text.replace(pattern, replacement); break; }
    }
  }
  const output = result || text;
  const dated = output.replace(/\b(?:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), )?(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})\b/g, (match, weekday, month, day, year) => {
    const date = new Date(`${month} ${day}, ${year} 12:00:00`);
    return date.toLocaleDateString('es-US', {year:'numeric', month:month.length <= 3 ? 'short' : 'long', day:'numeric', ...(weekday ? {weekday:'long'} : {})});
  }).replace(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})$/, (match, weekday, month, day) => {
    // A weekday date without a year, e.g. the next meeting: "miércoles, 9 de diciembre".
    const date = new Date(`${month} ${day}, ${new Date().getFullYear()} 12:00:00`);
    return date.toLocaleDateString('es-US', {weekday:'long', month:'long', day:'numeric'});
  });
  return value.replace(value.trim(), dated);
}
const patterns = [
  [/^([\d,]+) emails$/, '$1 correos'],
  [/^Every email David has sent to residents since (.+), in his own words\.$/, (_, when) => `Todos los correos que David ha enviado a los residentes desde ${new Date('1 ' + when).toLocaleDateString('es-US', {month: 'long', year: 'numeric'})}, en sus propias palabras.`],
  [/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})$/, (_, month, day) => `${day} ${({Jan: 'ene', Apr: 'abr', Aug: 'ago', Dec: 'dic'})[month] || month.toLowerCase()}`],
  [/^lower than ([\d.]+) ft$/, 'a menos de $1 pies'],
  [/^([\d,]+) addresses with a measured street height\.$/, '$1 direcciones con altura de la calle medida.'],
  [/^([\d,]+) of ([\d,]+) addresses sit on a street lower than ([\d.]+) ft\.$/, '$1 de $2 direcciones están en una calle a menos de $3 pies.'],
  [/^(.* · )?(Passed|Failed|Deferred|Referred|Withdrawn) (\d+-\d+(?:-\d+)?)( · .*)?$/, (_, before = '', outcome, tally, after = '') => `${before}${({Passed:'Aprobado',Failed:'Rechazado',Deferred:'Aplazado',Referred:'Remitido',Withdrawn:'Retirado'})[outcome]} ${tally}${after}`],
  [/^Voting record of (.+)$/, 'Historial de votos de $1'],
  [/^Official City profile of (.+)$/, 'Perfil oficial de $1'],
  [/^1 licensed short-term rental unit nearby\.$/, '1 unidad con licencia de alquiler a corto plazo cerca.'],
  [/^High tide (-?[\d.]+) ft$/, 'Marea alta $1 pies'],
  [/^Your street (-?[\d.]+) ft$/, 'Su calle $1 pies'],
  [/^(-?[\d.]+) ft$/, '$1 pies'],
  [/^(?:The street sits (-?[\d.]+) ft above the predicted tide\. |The predicted tide comes within (-?[\d.]+) ft of the street\. |(The predicted tide is as high as the street)\. )?Today’s highest tide is (-?[\d.]+) ft at (.+?)\.(?: The gauge reads (-?[\d.]+) ft now\.)?$/, (_, above, within, equal, height, time, now) => `${above ? `La calle está ${above} pies por encima de la marea prevista. ` : within ? `La marea prevista llega a ${within} pies de la calle. ` : equal ? 'La marea prevista es tan alta como la calle. ' : ''}La marea más alta de hoy es de ${height} pies a las ${time}.${now ? ` El mareógrafo marca ${now} pies ahora.` : ''}`],
  [/^In a 1-in-100-year flood, FEMA expects water to reach about ([\d.]+) ft, measured from the same zero as the street height here\. FEMA’s map says (\d+) ft because it uses an older zero\.$/, 'En una inundación de 1 en 100 años, FEMA prevé que el agua llegue a unos $1 pies, medidos desde el mismo cero que la altura de la calle aquí. El mapa de FEMA dice $2 pies porque usa un cero más antiguo.'],
  [/^Be ready to leave if the County orders Zone ([A-E]) to evacuate\. Orders can change with each storm, so follow the County’s latest instructions\.$/, 'Esté listo para salir si el Condado ordena evacuar la Zona $1. Las órdenes pueden cambiar con cada tormenta, así que siga las instrucciones más recientes del Condado.'],
  [/^Zone ([A-E])$/, 'Zona $1'],
  [/^([\d,]+) ft away$/, 'a $1 pies'],
  [/^([\d.]+) mi away$/, 'a $1 millas'],
  [/^(\d+) min walk$/, '$1 min a pie'],
  [/^(\d+) stories$/, '$1 pisos'],
  [/^Until (.+)$/, 'Hasta el $1'],
  [/^Permit ended (.+)$/, 'El permiso venció el $1'],
  [/^Show (\d+) more$/, 'Mostrar $1 más'],
  [/^(\d+) licensed short-term rental units? nearby\.$/, '$1 unidades con licencia de alquiler a corto plazo cerca.'],
  [/^We didn’t find (.+) in the titles of this year’s commission items\.$/, 'No encontramos $1 en los títulos de los asuntos de la comisión de este año.'],
  [/^Address, zoning and historic data from the City of Miami Beach\. .* Saved (.+)\. This page is a guide, not a survey or an insurance determination\.$/, 'Direcciones, zonificación y datos históricos de la Ciudad de Miami Beach. Zonas de inundación de FEMA. Zonas de evacuación del Condado de Miami-Dade. Altura de la calle según el vuelo topográfico del USGS de 2024; una calle elevada desde entonces estará más alta. Guardado el $1. Esta página es una guía, no un estudio topográfico ni una determinación de seguro.'],
  [/^(\d+) roll-call votes from the 2026 approved minutes, through (.+)\. (\d+) were not unanimous\.$/, '$1 votaciones nominales de las actas aprobadas de 2026, hasta el $2. $3 no fueron unánimes.'],
  [/^(\d+) items were left out because the minutes don’t list one roll call with names for them\. Some had several motions\.$/, 'Se excluyeron $1 asuntos porque las actas no incluyen una sola votación nominal con nombres. Algunos tuvieron varias mociones.'],
  [/^The (\d+) votes that weren’t unanimous$/, 'Los $1 votos que no fueron unánimes'],
  [/^(\d+) of (\d+)$/, '$1 de $2'],
  [/^Counts come from the City Clerk’s approved minutes for (\d+) meetings\. Minutes for (\d+) more meetings are not approved yet\.$/, 'Los totales provienen de las actas aprobadas de $1 reuniones de la Secretaría Municipal. Las actas de $2 reuniones más aún no están aprobadas.'],
  [/^(\d+) more items passed together on consent agendas\. One motion covers all of them, so they are not counted here\.$/, 'Otros $1 asuntos se aprobaron juntos en agendas de consentimiento. Una sola moción los cubre a todos, así que no se cuentan aquí.'],
  [/^(\d+) items? (?:was|were) left out because the printed tally and the roll call in the minutes disagree\.$/, 'Se excluyeron $1 asuntos porque el total impreso y la votación nominal de las actas no coinciden.'],
  [/^Last meeting: (.+)$/, 'Última reunión: $1'],
  [/^Review the (.+) agenda( ↗)?$/, 'Ver la agenda del $1$2'],
  [/^Last agenda · (.+)$/, 'Última agenda · $1'],
  [/^Heard (.+)$/, 'Tratado el $1'],
  [/^Next meeting: (.+)\.$/, 'Próxima reunión: $1.'],
  [/^(\d+) items were considered\.$/, 'Se consideraron $1 asuntos.'],
  [/^Review that agenda( ↗)?$/, 'Ver esa agenda$1'],
  [/^(\d+) items on the (.+) agenda \(meeting held\)$/, '$1 asuntos en la agenda del $2 (reunión celebrada)'],
  [/^(\d+) items on the (.+) agenda$/, '$1 asuntos en la agenda del $2'],
  [/^(\d+) items considered$/, '$1 asuntos considerados'],
  [/^The agenda has not been posted yet\.$/, 'La agenda aún no se ha publicado.'],
  [/^(\d+) items for consideration\.?$/, '$1 asuntos para consideración'],
  [/^(\d+) of (\d+) agenda items shown$/, '$1 de $2 asuntos de la agenda'],
  [/^([\d,]+) recorded actions? shown$/, '$1 decisiones registradas'],
  [/^(\d+) mapped features? across Miami Beach$/, '$1 elementos de proyectos en Miami Beach'],
  [/^(\d+) mapped features? in (.+)$/, '$1 elementos de proyectos en $2'],
  [/^(\d+) mapped features?$/, '$1 elementos de proyectos'],
  [/^(\d+) projects?$/, '$1 proyectos'],
  [/^(\d+) project features\. Zoom in to explore\.$/, '$1 elementos de proyectos. Acerque el mapa para explorar.'],
  [/^(\d+) project features$/, '$1 elementos de proyectos'],
  [/^City announcement$/, 'Anuncio de la Ciudad'],
  [/^(\d+) official announcements$/, '$1 anuncios oficiales'],
  
  [/^(\d+) upcoming items$/, '$1 asuntos próximos'],
  [/^2026 approved minutes$/, 'Actas aprobadas de 2026'],
  [/^(.+): (Approved minutes published|Pending approved minutes)$/, (_, date, status) => `${date}: ${spanish[status]}`],
  [/^2026 records through (.+)$/, 'Documentos de 2026 hasta el $1'],
  [/^Every item the City Commission voted on in 2026, through (.+)\.$/, 'Cada asunto que la Comisión votó en 2026, hasta el $1.'],
  [/^(\d[\d,]*) recorded actions? shown$/, '$1 decisiones mostradas'],
  [/^(\d+) meetings indexed from published minutes$/, '$1 reuniones indexadas a partir de actas publicadas'],
  [/^(.+) \((\d+)\)$/, (_, label, count) => `${spanish[label] || label} (${count})`],
  [/^(.+) · (\d+) listed items$/, '$1 · $2 asuntos enumerados'],
  [/^(\d+) listed items$/, '$1 asuntos enumerados'],
  [/^Using (.+)$/, 'Dirección seleccionada: $1'],
  [/^Published index through (.+)\. This coverage date may lag the latest approved minutes\.$/, 'Índice publicado hasta el $1. Esta fecha puede ser anterior a las actas aprobadas más recientes.'],
  [/^Calendar snapshot saved (.+)\. (\d+) upcoming events in the saved feed\. Dates and access details can change\.$/, 'Calendario guardado el $1. Hay $2 próximos eventos en la fuente guardada. Las fechas y los datos de acceso pueden cambiar.'],
  [/^City Public Works GIS$/, 'GIS de Obras Públicas de la Ciudad'],
  [/^Snapshot saved (.+)\. Checked by the six-hour publishing workflow\. A project can have several mapped features\.$/, 'Datos guardados el $1. Revisados por el proceso de actualización cada seis horas. Un proyecto puede tener varios elementos en el mapa.'],

  [/^Snapshot saved (.+)$/, 'Datos guardados el $1'],
  [/^(\d+) resident resources?$/, '$1 recursos para residentes'],
  [/^(\d+) videos · Official YouTube channel$/, '$1 videos · Canal oficial de YouTube'],
  [/^Show all (\d+) upcoming events$/, 'Mostrar los $1 próximos eventos'],
  [/^(\d+) recorded actions$/, '$1 decisiones registradas'],
  [/^\((\d+) active\)$/, '($1 activos)'],
  [/^Official City portrait of (.+)$/, 'Retrato oficial de $1'],
  [/^Watch (.+)$/, 'Ver $1'],
  [/^Previous (.+) videos$/, 'Videos anteriores de $1'],
  [/^Next (.+) videos$/, 'Siguientes videos de $1'],
  [/^(.+) videos$/, '$1 videos'],
  [/^Group (\d+)$/, 'Grupo $1'],
];
function textNode(node) {
  if (!node.parentElement || node.parentElement.closest(ignored)) return;
  // Preserve option values even where the original HTML relied on its label as the value.
  const option = node.parentElement.closest('option');
  if (option && !option.hasAttribute('value')) option.value = option.textContent;
  let saved = originals.get(node);
  if (!saved || node.nodeValue !== saved.rendered) saved = {source: node.nodeValue};
  const rendered = translate(saved.source);
  if (node.nodeValue !== rendered) node.nodeValue = rendered;
  saved.rendered = rendered;
  originals.set(node, saved);
}
function element(node) {
  if (node.closest(ignored)) return;
  let saved = attributes.get(node);
  if (!saved) { saved = {}; attributes.set(node, saved); }
  for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
    const current = node.getAttribute(name);
    if (current === null) continue;
    if (!saved[name] || current !== saved[name].rendered) saved[name] = {source: current};
    const rendered = translate(saved[name].source);
    if (current !== rendered) node.setAttribute(name, rendered);
    saved[name].rendered = rendered;
  }
}
function visit(root) {
  if (root.nodeType === Node.TEXT_NODE) return textNode(root);
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) element(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode.nodeType === Node.TEXT_NODE) textNode(walker.currentNode);
    else element(walker.currentNode);
  }
}
const observer = new MutationObserver(records => {
  observer.disconnect();
  for (const record of records) {
    if (record.type === 'childList') record.addedNodes.forEach(visit);
    else visit(record.target);
  }
  observe();
});
function observe() {
  observer.observe(document.documentElement, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['aria-label','title','placeholder','alt']});
}
function apply() {
  observer.disconnect();
  document.documentElement.lang = language;
  visit(document.documentElement);
  document.querySelectorAll('[data-language-toggle]').forEach(button => {
    button.setAttribute('aria-label', language === 'es' ? 'Switch to English' : 'Cambiar a español');
    button.title = language === 'es' ? 'Switch to English' : 'Cambiar a español';
    button.setAttribute('aria-pressed', String(language === 'es'));
    button.querySelector('[data-lang-es]')?.classList.toggle('is-current', language === 'es');
    button.querySelector('[data-lang-en]')?.classList.toggle('is-current', language === 'en');
  });
  document.querySelectorAll('[data-language-note]').forEach(note => { note.hidden = language !== 'es'; });
  observe();
}
// Used by data renderers to format newly loaded dates in the selected language.
window.suarezLocale = locale;
// Carry the choice through links even when browser storage is disabled.
document.addEventListener('click', event => {
  const anchor = event.target.closest('a[href]');
  // A link with hreflang picks its own language.
  if (!anchor || anchor.hreflang) return;
  const url = new URL(anchor.href);
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return;
  url.searchParams.set('lang', language);
  anchor.href = url.href;
}, true);
document.addEventListener('click', event => {
  if (!event.target.closest('[data-language-toggle]')) return;
  language = language === 'en' ? 'es' : 'en';
  try { localStorage.setItem(key, language); } catch {}
  const url = new URL(location.href);
  url.searchParams.set('lang', language);
  history.replaceState(null, '', url);
  apply();
  document.dispatchEvent(new CustomEvent('language:change', {detail:language}));
});
window.addEventListener('storage', event => {
  if (event.key === key) { language = event.newValue === 'es' ? 'es' : 'en'; apply(); }
});
apply();
