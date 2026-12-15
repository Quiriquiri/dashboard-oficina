// ---------------------------------------------------------------
// Dashboard Oficina — lógica partilhada por todas as páginas
// Config específica deste board (ver claude/trello-dashboard-config.md)
// ---------------------------------------------------------------
const BOARD_ID = 'cARsYBsY';
const CARD_FIELDS = 'name,desc,due,dueComplete,start,dateCompleted,dateLastActivity,closed,idList,idMembers,labels,shortUrl,idShort';
const LIST_FIELDS = 'name,closed';
const BOARD_LABEL_FIELDS = 'all'; // full label palette of the board, for the labels editor
const BOARD_MEMBER_FIELDS = 'fullName,username'; // for the members editor
const CACHE_KEY = 'trello_dash_cache_v2';
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 min: navegar entre páginas não repete o fetch

// Listas identificadas pelo NOME (não pelo ID) — mais fácil de manter quando o João
// cria/renomeia listas no Trello, só é preciso atualizar este nome.
const LIST_NAME = {
  decorrerExterno: 'Intervenções Externas DECORRER',
  metalomecanica: 'Metalomecanica',
  // Até 03/08/2026 era uma única lista "Planeamento Interno", usada pela página geral
  // "Planeamento Interno" (agrupada por etiqueta). Nesse dia o João arquivou-a e criou uma
  // lista de planeamento própria para cada workshop (mesma ideia que já existia só para os
  // Ligeiros — ver WORKSHOPS abaixo) — a página geral passou a mostrar a união destas duas
  // (a de Ligeiros continua de fora daqui porque já tem a sua própria sub-secção em Decorrer
  // Interno, tal como antes).
  planeamentoInterno: ['Planeamento Interno Camiões', 'Planeamento Interno Máquinas'],
  concluidos: 'Concluído',
  // Usada na Reunião 08:30 (Logística/Externos) — ver secção "Reuniões diárias" abaixo.
  planeamentoExterno: 'Planeamento Externo',
};
// A Decorrer Interno: cada workshop tem a lista "a decorrer" e uma lista própria de
// trabalhos pendentes a aguardar planeamento (Ligeiros desde 09/07/2026; Pesados e Máquinas
// desde 03/08/2026, quando o João arquivou a lista geral "Planeamento Interno" e criou uma
// lista de planeamento por workshop, tal como já tinha feito para os Ligeiros).
// "Pequenos Equipamentos" (geradores, compactadores, etc.) foi adicionada a 15/12/2026,
// a pedido do João, para entrar também na Reunião 17:00 — não tem lista de planeamento
// própria (planeamentoList: null), tal como os Ligeiros não tinham antes de 09/07/2026.
const WORKSHOPS = [
  { key: 'ligeiros', label: 'Ligeiros', decorrerList: '[Simão] Oficina Ligeiros', planeamentoList: 'Planeamento Interno Ligeiros' },
  { key: 'pesados', label: 'Pesados', decorrerList: '[Simão] Oficina Camiões', planeamentoList: 'Planeamento Interno Camiões' },
  { key: 'maquinas', label: 'Máquinas', decorrerList: '[Simão] Oficina Máquinas', planeamentoList: 'Planeamento Interno Máquinas' },
  { key: 'pequenos-equip', label: 'Pequenos Equipamentos', decorrerList: '[Simão] Oficina Pequenos Equipamentos', planeamentoList: null },
];
const PEDREIRAS = [
  { key: 'sta-eulalia', label: 'Sta. Eulália', list: 'S.E. Oficina Sta. Eulália' },
  { key: 'sobrissul', label: 'Sobrissul', list: 'S.E. Oficina Sobrissul' },
  { key: 'cano', label: 'Cano', list: 'S.E. Oficina Cano' },
  { key: 'moleanos', label: 'Moleanos', list: 'S.E. Oficina Moleanos' },
  { key: 'moita-do-poco', label: 'Moita do Poço', list: 'S.E. Oficina Moita do Poço' },
];

// ---------------------------------------------------------------
// Cruzamento com o quadro "Pedidos Peças" — estado dos pedidos de material por
// equipamento. Ligação entre os dois quadros:
//   - Em OFICINA, o campo personalizado "Nº Equipamento" (Custom Field) tem o número.
//   - Em Pedidos Peças, o mesmo número vem escrito na descrição ("Nº Equipamento: 4039").
// O João está a preencher o campo personalizado nos cartões existentes aos poucos — até
// isso estar feito, os cartões sem o campo preenchido simplesmente não mostram nenhum
// pedido associado (não é erro, é falta de dado ainda).
// ---------------------------------------------------------------
const PEDIDOS_BOARD_ID = 'KXSNHg6h';
const PEDIDOS_CARD_FIELDS = 'name,desc,due,idList,closed,shortUrl,idShort';
const EQUIPAMENTO_FIELD_NAME = 'Nº Equipamento';
const PEDIDOS_LIST_NAME = {
  aComprar: 'A Comprar',
  aguardarCotacao: 'A Aguardar Cotação',
  aguardarInfoManutencao: 'Aguardar Informação Manutenção',
  respondidoEQM: 'Respondido por EQM',
  encomendado: 'Mat. Encom./Aguarda Rec.',
  levantado: 'Material Levantado',
};
// label/estilo mostrado no dashboard para cada lista do quadro Pedidos Peças; qualquer
// lista não reconhecida (renomeada, ou nova) cai num estilo neutro com o próprio nome.
const PEDIDOS_STATUS_META = {
  [PEDIDOS_LIST_NAME.aComprar]: { label: 'A comprar', cls: 'status-neutral' },
  [PEDIDOS_LIST_NAME.aguardarCotacao]: { label: 'Aguarda cotação', cls: 'status-neutral' },
  [PEDIDOS_LIST_NAME.aguardarInfoManutencao]: { label: 'Aguarda info EQM', cls: 'status-attention' },
  [PEDIDOS_LIST_NAME.respondidoEQM]: { label: 'Aguarda Compras', cls: 'status-progress' },
  [PEDIDOS_LIST_NAME.encomendado]: { label: 'Encomendado', cls: 'status-ordered', showDue: true },
  [PEDIDOS_LIST_NAME.levantado]: { label: 'Entregue', cls: 'status-done' },
};
// aceita "Nº Equipamento", "N.º Equipamento", "N.º. Equipamento", "No Equipamento",
// "N° Equipamento", em qualquer combinação de ".", "º", "°", "o" e espaços entre o "N" e
// "Equipamento", com ou sem ":" a seguir — extrai a sequência de 3 a 6 dígitos que se segue.
const EQUIP_NUM_RE = /n[\s.°º:o]{0,6}equipamento\s*:?\s*#?\s*(\d{3,6})/i;
function normalizeEquipNum(raw) {
  const digits = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (!digits) return null;
  return String(parseInt(digits, 10)); // tira zeros à esquerda, para "04039" == "4039"
}
function equipNumFromDesc(desc) {
  const m = EQUIP_NUM_RE.exec(desc || '');
  return m ? normalizeEquipNum(m[1]) : null;
}

// ---------------------------------------------------------------
// Mapa de Gantt por mecânico — usa 2 campos personalizados (dropdown) que já existem em
// todos os cartões de OFICINA: "Mecânico 1" e "Mecânico 2" (até 14/07/2026 era um único
// campo "Atribuído a"; o João alterou-o para "Mecânico 1" e criou "Mecânico 2" a
// 14/07/2026 para poder ter 2 mecânicos no mesmo serviço ao mesmo tempo). A lista de
// mecânicos vem das OPÇÕES desses campos (não está codificada aqui) — se o João
// adicionar/remover um mecânico no Trello, a página segue automaticamente, sem precisar
// de alteração neste ficheiro.
// Esta é a ÚNICA escrita que este ecrã faz num cartão do Trello: nunca toca em Início,
// Prazo, lista, etiquetas, nome ou descrição — só estes 2 campos personalizados.
// Um cartão pode ter 0 (por atribuir), 1 ou 2 mecânicos — cada um preenche um dos 2
// campos independentemente; não há ordem/prioridade entre "Mecânico 1" e "Mecânico 2",
// são só 2 sítios livres para até 2 nomes.
// ---------------------------------------------------------------
const MECHANIC_FIELD_NAMES = ['Mecânico 1', 'Mecânico 2'];
const GANTT_DAY_LABELS = ['2ªf', '3ªf', '4ªf', '5ªf', '6ªf', 'Sáb'];

const CAT_BLUE = '#2a78d6', CAT_AQUA = '#1baf7a', CAT_YELLOW = '#eda100', CAT_PURPLE = '#7a5cc0';
const LABEL_COLOR_MAP = {
  lime: '#0ca30c', orange: '#eb6834', orange_dark: '#d95926',
  purple_dark: '#4a3aa7', red: '#d03b3b', yellow: '#eda100',
  blue: '#2a78d6', sky: '#1baf7a', green: '#008300', green_dark: '#008300',
  pink: '#e87ba4', black: '#52514e', grey: '#898781', none: '#c3c2b7',
};
const MONTH_PT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const NO_DATE_SORT = '9999-12-31';
const FALTA_DE_PECAS_LABEL = 'Falta de Peças';

// ---------------------------------------------------------------
// Reuniões diárias (15/12/2026) — 2 páginas dedicadas, cada uma às voltas de um horário
// fixo, para apoiar as 2 reuniões de equipa do João:
//   - 17:00, com o chefe de oficina: o que está a decorrer nas 4 oficinas (ver WORKSHOPS),
//     com destaque para o que é novo desde a reunião anterior, prazos alterados, novas
//     avarias (etiqueta "Novas Avarias") e material já entregue.
//   - 08:30: cartões com a etiqueta "Logistica" (em qualquer lista do board), "A Decorrer
//     Externo" e "Planeamento Externo".
// Ver a secção "Novidades desde a última reunião" mais abaixo para o mecanismo de deteção
// de alterações (histórico de atividade do Trello).
// ---------------------------------------------------------------
const LOGISTICA_LABEL = 'Logistica';
const NOVAS_AVARIAS_LABEL = 'Novas Avarias';

const PAGES = [
  { key: 'index', file: 'index.html', label: 'Visão Geral' },
  { key: 'decorrer-externo', file: 'decorrer-externo.html', label: 'A Decorrer Externo' },
  { key: 'decorrer-interno', file: 'decorrer-interno.html', label: 'A Decorrer Interno' },
  { key: 'pedreiras', file: 'pedreiras.html', label: 'Pedreiras' },
  { key: 'metalomecanica', file: 'metalomecanica.html', label: 'Metalomecânica' },
  { key: 'planeamento-interno', file: 'planeamento-interno.html', label: 'Planeamento Interno' },
  { key: 'gantt-mecanicos', file: 'gantt-mecanicos.html', label: 'Gantt Mecânicos' },
  { key: 'falta-de-pecas', file: 'falta-de-pecas.html', label: 'Falta de Peças' },
  { key: 'pedidos-pecas', file: 'pedidos-pecas.html', label: 'Pedidos de Peças' },
  { key: 'reuniao-oficina', file: 'reuniao-oficina.html', label: 'Reunião 17:00 — Oficina' },
  { key: 'reuniao-logistica', file: 'reuniao-logistica.html', label: 'Reunião 08:30 — Logística' },
];

// ---------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------
function getCreds() {
  return { key: localStorage.getItem('trello_dash_key') || '', token: localStorage.getItem('trello_dash_token') || '' };
}
function setCreds(key, token) {
  localStorage.setItem('trello_dash_key', key);
  localStorage.setItem('trello_dash_token', token);
}

// ---------------------------------------------------------------
// Utils
// ---------------------------------------------------------------
function esc(s) {
  if (s === null || s === undefined) return '';
  const d = document.createElement('div');
  d.textContent = String(s);
  return d.innerHTML;
}
function parseDt(iso) { return iso ? new Date(iso) : null; }
function fmtDate(iso) {
  const dt = parseDt(iso);
  if (!dt) return '—';
  const p = n => String(n).padStart(2, '0');
  return `${p(dt.getUTCDate())}/${p(dt.getUTCMonth() + 1)}/${dt.getUTCFullYear()}`;
}
// Data+hora em hora LOCAL do browser (ao contrário de fmtDate, que mostra a data UTC do
// Trello) — usada só no seletor de corte das reuniões, onde interessa a hora do relógio.
function fmtDateTime(d) {
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function daysUntil(iso, now) {
  const dt = parseDt(iso);
  if (!dt) return null;
  return Math.floor((dt - now) / 86400000);
}
function createdFromId(id) {
  const ts = parseInt(id.substring(0, 8), 16);
  return new Date(ts * 1000);
}
function isDivider(name) {
  return /^[▼▲►◄].*[▼▲►◄]$/.test(name.trim());
}
function supplierOf(name) {
  const m = /^\[([^\]]+)\]/.exec(name.trim());
  return m ? m[1].trim() : null;
}
function daysRunning(card, now) {
  const base = card.start || card.created;
  const dt = parseDt(base);
  if (!dt) return { rd: null, real: false };
  return { rd: Math.floor((now - dt) / 86400000), real: !!card.start };
}
function slug(s) {
  const noAccents = String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return noAccents.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'sem-etiqueta';
}
function monthLabel(key) {
  const [y, m] = key.split('-');
  return `${MONTH_PT[parseInt(m,10)-1]}/${y.slice(2)}`;
}

// ---------------------------------------------------------------
// Chart builders (SVG strings). `link` (optional, per-datum) makes that bar clickable.
// ---------------------------------------------------------------
function hbarChart(data, colors, opts) {
  // data: [ [label, value, link|null], ... ] — link may be omitted (2-tuples ok too)
  opts = opts || {};
  const width = opts.width || 560, barH = opts.barH || 20, gap = opts.gap || 14;
  const maxV = Math.max(1, ...data.map(d => d[1]));
  const labelW = opts.labelW || 150, plotW = width - labelW - 46, rowH = barH + gap;
  const height = rowH * data.length + 8;
  let rows = '';
  data.forEach((d, i) => {
    const [label, v, link] = d;
    const y = i * rowH + 8;
    const w = Math.max(2, plotW * v / maxV);
    const color = Array.isArray(colors) ? colors[i] : colors;
    const inner = `
      <text x="${labelW - 10}" y="${y + barH / 2 + 4}" text-anchor="end" class="bar-label">${esc(label)}</text>
      <rect x="${labelW}" y="${y}" width="${plotW}" height="${barH}" class="bar-track"/>
      <rect x="${labelW}" y="${y}" width="${w.toFixed(1)}" height="${barH}" rx="4" class="bar-fill" style="fill:${color}"/>
      <text x="${(labelW + w + 8).toFixed(1)}" y="${y + barH / 2 + 4}" class="bar-value">${v}</text>`;
    rows += link ? `<a href="${esc(link)}" class="bar-link"><title>Ver ${esc(label)}</title>${inner}</a>` : inner;
  });
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="gráfico de barras">${rows}</svg>`;
}

function lineChart(points, opts) {
  opts = opts || {};
  const width = opts.width || 760, height = opts.height || 220, unit = opts.unit || 'dias';
  const padL = 36, padR = 16, padT = 20, padB = 28;
  const plotW = width - padL - padR, plotH = height - padT - padB;
  const vals = points.map(p => p[1]);
  const rawMax = Math.max(...vals) * 1.15;
  const stepUnit = rawMax <= 40 ? 5 : (rawMax <= 100 ? 10 : 25);
  const maxV = (Math.floor(rawMax / stepUnit) + 1) * stepUnit;
  const n = points.length;
  const step = n > 1 ? plotW / (n - 1) : 0;
  const xy = (i, v) => [padL + step * i, padT + plotH - (v / maxV) * plotH];
  const coords = points.map((p, i) => xy(i, p[1]));
  const pathD = 'M ' + coords.map(c => `${c[0].toFixed(1)} ${c[1].toFixed(1)}`).join(' L ');
  const areaD = pathD + ` L ${coords[n-1][0].toFixed(1)} ${(padT+plotH).toFixed(1)} L ${coords[0][0].toFixed(1)} ${(padT+plotH).toFixed(1)} Z`;
  let grid = '';
  for (let g = 0; g <= 4; g++) {
    const gy = padT + plotH - (g / 4) * plotH;
    const gval = Math.round(maxV * g / 4);
    grid += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" class="grid-line"/>`;
    grid += `<text x="${padL - 8}" y="${(gy+3).toFixed(1)}" text-anchor="end" class="axis-label">${gval}</text>`;
  }
  let xlabels = '';
  points.forEach((p, i) => {
    if (i % 2 === 0 || i === n - 1) {
      xlabels += `<text x="${coords[i][0].toFixed(1)}" y="${height - 8}" text-anchor="middle" class="axis-label">${esc(p[0])}</text>`;
    }
  });
  let dots = '';
  coords.forEach((c, i) => {
    const isLast = i === n - 1;
    const r = isLast ? 5 : 4;
    dots += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${r}" class="line-dot"><title>${esc(points[i][0])}: ${points[i][1]} ${unit}</title></circle>`;
  });
  const endLabel = `<text x="${coords[n-1][0].toFixed(1)}" y="${(coords[n-1][1]-12).toFixed(1)}" text-anchor="end" class="line-end-label">${points[n-1][1]} ${unit}</text>`;
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="tendência">
    ${grid}<path d="${areaD}" class="area-fill"/><path d="${pathD}" class="line-path"/>${dots}${endLabel}${xlabels}</svg>`;
}

// ---------------------------------------------------------------
// Table builders
// ---------------------------------------------------------------
function labelChip(l) {
  if (!l.name) return '';
  const hexc = LABEL_COLOR_MAP[l.color] || '#c3c2b7';
  return `<span class="chip" style="--chip:${hexc}">${esc(l.name)}</span>`;
}
function labelsEditableCell(card, boardLabels) {
  const chipsHtml = card.labels.map(labelChip).join('') || '<span class="chips-empty">—</span>';
  if (!boardLabels || !boardLabels.length || !card.trelloId) return chipsHtml;
  const items = boardLabels.map(l => {
    const hexc = LABEL_COLOR_MAP[l.color] || '#c3c2b7';
    const checked = card.labelIds.includes(l.id) ? 'checked' : '';
    return `<label class="labels-popover-item">
      <input type="checkbox" value="${esc(l.id)}" ${checked}>
      <span class="dot" style="--chip:${hexc}"></span>${esc(l.name || '(sem nome)')}
    </label>`;
  }).join('');
  return `
    <span class="chips-display">${chipsHtml}</span>
    <button type="button" class="labels-edit-btn" data-trello-id="${esc(card.trelloId)}" title="Editar etiquetas">+</button>
    <div class="labels-popover" hidden data-trello-id="${esc(card.trelloId)}">
      ${items}
      <div class="labels-popover-footer"><span class="due-status" data-status-for="lbl-${esc(card.trelloId)}"></span></div>
    </div>`;
}
function checklistBadge(card) {
  if (!card.checklistTotal) return '';
  const done = card.checklistDone === card.checklistTotal;
  return `<span class="checklist-badge${done ? ' done' : ''}" title="Checklist: ${card.checklistDone}/${card.checklistTotal} concluídos">${card.checklistDone}/${card.checklistTotal}</span>`;
}
function materialRequestChip(r) {
  const due = r.showDue && r.due ? ` · chega ${fmtDate(r.due)}` : '';
  return `<a href="${esc(r.url)}" target="_blank" rel="noopener" class="material-chip ${r.cls}" title="${esc(r.name)}">${esc(r.label)}${due}</a>`;
}
function materialRequestsLine(card) {
  if (!card.materialRequests || !card.materialRequests.length) return '';
  return `<div class="material-requests">${card.materialRequests.map(materialRequestChip).join('')}</div>`;
}
// Cartões com pelo menos um pedido de material já "Entregue" — usado na Reunião 17:00 para
// destacar, de imediato, quais os serviços que já podem continuar ("chegadas de material").
function cardsWithMaterialReady(cards) {
  return cards.filter(c => (c.materialRequests || []).some(r => r.cls === 'status-done'));
}
// Célula "Novidades" (showChanges) — ver secção "Novidades desde a última reunião" mais
// abaixo, onde `changesByCardId` é calculado (fetchCardChangeInfo) a partir do histórico
// de atividade de cada cartão. Antes desse cálculo terminar (ou se não houver key/token),
// mostra "A calcular…"; aqui só decide o HTML da célula, a partir do resultado já pronto.
function changesCell(card, changesByCardId) {
  const info = (changesByCardId || {})[card.trelloId];
  if (!info) return `<td class="changes-cell" data-trello-id="${esc(card.trelloId)}" data-sort="0">A calcular…</td>`;
  if (info.error || !info.flags.length) {
    return `<td class="changes-cell" data-trello-id="${esc(card.trelloId)}" data-sort="0"><span class="chips-empty">—</span></td>`;
  }
  const chips = info.flags.map(f => `<span class="change-chip ${f.cls}">${esc(f.label)}</span>`).join('');
  return `<td class="changes-cell" data-trello-id="${esc(card.trelloId)}" data-sort="${info.flags.length}">${chips}</td>`;
}
function runningDaysCell(card, now) {
  const { rd, real } = daysRunning(card, now);
  if (rd === null) return '<td data-sort="-1">—</td>';
  let cls = '';
  if (rd >= 60) cls = ' class="days-critical"';
  else if (rd >= 30) cls = ' class="days-warning"';
  const tag = real ? '' : '<span class="approx">*</span>';
  return `<td data-sort="${rd}"${cls}>${rd}d${tag}</td>`;
}
function tableHeader({ showStart, showCreated, showRunning, runningLabel, showLabelAge, showChanges } = {}) {
  let cols = [['Nº', 'num'], ['Cartão', 'text']];
  if (showChanges) cols.push(['Novidades', 'num']);
  if (showCreated) cols.push(['Criado em', 'text']);
  if (showStart) cols.push(['Início', 'text']);
  if (showRunning) cols.push([runningLabel || 'Dias a decorrer', 'num']);
  if (showLabelAge) cols.push(['Com esta etiqueta há', 'num']);
  cols.push(['Prazo', 'text'], ['Etiquetas', 'text']);
  return '<tr>' + cols.map(([c, t]) => `<th data-type="${t}">${c}</th>`).join('') + '</tr>';
}
function cardRows(cards, opts) {
  opts = opts || {};
  const now = opts.now;
  let items = cards.slice();
  if (opts.sortByRunning) {
    // "mais antigo primeiro": maior "dias a decorrer / dias por planear" primeiro
    items.sort((a, b) => {
      const da = daysRunning(a, now).rd, db = daysRunning(b, now).rd;
      const av = da === null ? -Infinity : da, bv = db === null ? -Infinity : db;
      return bv - av;
    });
  } else if (opts.sortByDue !== false) {
    items.sort((a, b) => {
      const av = a.due === null ? 1 : 0, bv = b.due === null ? 1 : 0;
      if (av !== bv) return av - bv;
      return (a.due || '').localeCompare(b.due || '');
    });
  }
  return items.map(c => {
    let overdue = false;
    if (c.due && !c.dueComplete) {
      const dleft = daysUntil(c.due, now);
      overdue = dleft !== null && dleft < 0;
    }
    let dueSort = NO_DATE_SORT, dueInputVal = '';
    if (c.due) { dueSort = c.due.substring(0, 10); dueInputVal = dueSort; }
    const overdueBadge = overdue ? '<span class="overdue-badge">atrasado</span>' : '';
    const completeBtn = c.trelloId ? `<button type="button" class="due-complete-btn${c.dueComplete ? ' active' : ''}" data-trello-id="${esc(c.trelloId)}" title="${c.dueComplete ? 'Reabrir (desmarcar concluído)' : 'Marcar prazo como concluído'}">${c.dueComplete ? '✓' : '○'}</button>` : '';
    const dueCellHtml = c.trelloId ? `
      <input type="date" class="due-input" data-trello-id="${esc(c.trelloId)}" value="${dueInputVal}">
      <button type="button" class="due-clear" data-trello-id="${esc(c.trelloId)}" title="Limpar prazo">×</button>
      ${completeBtn}
      <span class="due-status" data-status-for="${esc(c.trelloId)}"></span>
      ${overdueBadge}` : (c.due ? fmtDate(c.due) : '—');
    const startSort = c.start ? c.start.substring(0,10) : NO_DATE_SORT;
    const startInputVal = c.start ? c.start.substring(0,10) : '';
    const startCellHtml = c.trelloId ? `
      <input type="date" class="start-input" data-trello-id="${esc(c.trelloId)}" value="${startInputVal}">
      <button type="button" class="start-clear" data-trello-id="${esc(c.trelloId)}" title="Limpar início">×</button>
      <span class="due-status" data-status-for="start-${esc(c.trelloId)}"></span>` : fmtDate(c.start);
    const startCol = opts.showStart ? `<td class="start-cell" data-sort="${startSort}">${startCellHtml}</td>` : '';
    const createdCol = opts.showCreated ? `<td data-sort="${(c.created||'').substring(0,10) || NO_DATE_SORT}">${fmtDate(c.created)}</td>` : '';
    const runningCol = opts.showRunning ? runningDaysCell(c, now) : '';
    const labelAgeCol = opts.showLabelAge ? `<td class="label-age-cell" data-trello-id="${esc(c.trelloId)}" data-sort="-1">A calcular…</td>` : '';
    const labelsText = c.labels.map(l => l.name).join(', ');
    const labelsCellHtml = labelsEditableCell(c, opts.boardLabels);
    const editBtn = c.trelloId ? `<button type="button" class="card-edit-btn" data-trello-id="${esc(c.trelloId)}" title="Editar cartão (nome, descrição, checklist, lista, arquivar)">✎</button>` : '';
    const memberNames = (c.idMembers || []).map(id => {
      const m = (opts.boardMembers || []).find(x => x.id === id);
      return m ? m.fullName : null;
    }).filter(Boolean);
    const membersLine = memberNames.length ? `<div class="card-members">${esc(memberNames.join(', '))}</div>` : '';
    const changesCol = opts.showChanges ? changesCell(c, opts.changesByCardId) : '';
    return `<tr>
      <td class="col-id" data-sort="${c.id}">#${c.id}</td>
      <td data-sort="${esc(c.name.toLowerCase())}"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>${checklistBadge(c)}${editBtn}${membersLine}${materialRequestsLine(c)}</td>
      ${changesCol}${createdCol}${startCol}${runningCol}${labelAgeCol}
      <td data-sort="${dueSort}" class="due-cell">${dueCellHtml}</td>
      <td data-sort="${esc(labelsText.toLowerCase())}" class="labels-cell">${labelsCellHtml}</td>
    </tr>`;
  }).join('\n');
}
function cardTable(cards, opts) {
  if (!cards.length) return '<p class="info-note">Sem cartões nesta lista de momento.</p>';
  return `<table><thead>${tableHeader(opts)}</thead><tbody>${cardRows(cards, opts)}</tbody></table>`;
}

// ---------------------------------------------------------------
// Página "Pedidos de Peças" — pesquisa rápida, por nº de equipamento, de todos os pedidos
// de material ativos no quadro "Pedidos Peças" (P.pedidosList, ver processBoard). Não usa
// cardTable/cardRows porque as linhas aqui são pedidos de material, não cartões de OFICINA.
// ---------------------------------------------------------------
function pedidosSearchRows(list) {
  const items = list.slice().sort((a, b) => (parseInt(a.equipNum, 10) || 0) - (parseInt(b.equipNum, 10) || 0));
  return items.map(r => {
    const dueText = r.showDue && r.due ? fmtDate(r.due) : '—';
    const dueSort = r.showDue && r.due ? r.due.substring(0, 10) : NO_DATE_SORT;
    const oficinaHtml = r.oficinaCard
      ? `<a href="${esc(r.oficinaCard.url)}" target="_blank" rel="noopener">${esc(r.oficinaCard.name)}</a>`
      : '<span class="chips-empty">—</span>';
    return `<tr data-equip="${esc(r.equipNum)}">
      <td class="col-id" data-sort="${parseInt(r.equipNum, 10) || 0}">${esc(r.equipNum)}</td>
      <td data-sort="${esc(r.name.toLowerCase())}"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a></td>
      <td data-sort="${esc(r.label.toLowerCase())}"><span class="material-chip ${r.cls}">${esc(r.label)}</span></td>
      <td data-sort="${dueSort}">${dueText}</td>
      <td data-sort="${r.oficinaCard ? esc(r.oficinaCard.name.toLowerCase()) : ''}">${oficinaHtml}</td>
    </tr>`;
  }).join('\n');
}
function pedidosSearchTable(list) {
  if (!list.length) return '<p class="info-note">Sem pedidos de material encontrados no quadro "Pedidos Peças" (ou ainda sem acesso a esse quadro — ver "Configurar chave/token").</p>';
  return `<table id="pedidosSearchTable"><thead><tr>
      <th data-type="num">Nº Equipamento</th>
      <th data-type="text">Pedido</th>
      <th data-type="text">Estado</th>
      <th data-type="text">Chega / Prazo</th>
      <th data-type="text">Cartão OFICINA</th>
    </tr></thead><tbody>${pedidosSearchRows(list)}</tbody></table>`;
}
// Filtra as linhas já renderizadas à medida que se escreve na caixa de pesquisa (só dígitos
// contam para a pesquisa — corresponde parcialmente, "403" encontra "4039"). Chamada pela
// própria página depois de render(), tal como wireLabelAgeing em Falta de Peças.
function wirePedidosSearch(root) {
  const scope = root || document;
  const input = scope.querySelector('#pedidosSearchInput');
  const table = scope.querySelector('#pedidosSearchTable');
  const countEl = scope.querySelector('#pedidosSearchCount');
  if (!input || !table) return;
  const rows = Array.from(table.querySelectorAll('tbody tr'));
  function apply() {
    const q = input.value.trim().replace(/\D/g, '');
    let shown = 0;
    rows.forEach(row => {
      const match = !q || (row.dataset.equip || '').includes(q);
      row.style.display = match ? '' : 'none';
      if (match) shown++;
    });
    if (countEl) {
      countEl.textContent = q
        ? `${shown} pedido(s) encontrado(s) para "${input.value.trim()}"`
        : `${rows.length} pedido(s) no total`;
    }
  }
  input.addEventListener('input', apply);
  apply();
}

// ---------------------------------------------------------------
// Process raw Trello board JSON into the shape the renderers need.
// Lists are matched by NAME — a list not found on the board yields an empty array
// (never crashes), so a renamed/missing list just shows 0 cards instead of breaking.
// ---------------------------------------------------------------
function processBoard(data, now) {
  const idByName = {};
  (data.lists || []).forEach(l => { idByName[l.name] = l.id; });
  // Sentido inverso (id → nome) — usado para agrupar cartões pela lista onde estão, quando um
  // conjunto de cartões vem de VÁRIAS listas ao mesmo tempo (ex.: "Logistica" na Reunião 08:30,
  // ver mais abaixo), em vez de uma única lista nomeada como o resto do ficheiro.
  const listNameById = {};
  (data.lists || []).forEach(l => { listNameById[l.id] = l.name; });
  const cards = data.cards || [];

  // Checklists — pedidas à parte (data.checklists, ver fetchAndRender) porque o Trello não as
  // devolve dentro do fetch normal de cartões do board. Agrupadas aqui por idCard.
  const checklistsByCard = {};
  (data.checklists || []).forEach(cl => {
    const items = (cl.checkItems || []).slice().sort((a, b) => (a.pos || 0) - (b.pos || 0))
      .map(ci => ({ id: ci.id, name: ci.name, state: ci.state }));
    (checklistsByCard[cl.idCard] = checklistsByCard[cl.idCard] || []).push({ id: cl.id, name: cl.name, pos: cl.pos || 0, items });
  });
  Object.keys(checklistsByCard).forEach(id => checklistsByCard[id].sort((a, b) => a.pos - b.pos));

  // Nº de equipamento por cartão de OFICINA — vem do campo personalizado "Nº Equipamento"
  // (data.oficinaCustomFieldDefs + data.oficinaCardCustomFieldItems, ver fetchAndRender).
  // Cartões cujo campo ainda não foi preenchido (migração em curso) ficam sem número —
  // simplesmente não aparece nenhum pedido de material associado, sem erro.
  const equipField = (data.oficinaCustomFieldDefs || [])
    .find(f => (f.name || '').trim().toLowerCase() === EQUIPAMENTO_FIELD_NAME.toLowerCase());
  const equipNumByCardId = {};
  if (equipField) {
    (data.oficinaCardCustomFieldItems || []).forEach(c => {
      (c.customFieldItems || []).forEach(item => {
        if (item.idCustomField !== equipField.id) return;
        const raw = item.value && (item.value.text ?? item.value.number);
        const num = normalizeEquipNum(raw);
        if (num) equipNumByCardId[c.id] = num;
      });
    });
  }

  // Mecânico(s) atribuído(s) por cartão — 2 campos personalizados independentes
  // "Mecânico 1" / "Mecânico 2" (dropdown), cada um podendo estar vazio ou preenchido.
  // `mechanicFields` guarda, por campo encontrado no board (0, 1 ou 2 — degrada
  // graciosamente se só um dos dois existir), o id do campo e o mapa id-de-opção → nome.
  // `mechanics` (lista global usada nos pickers/linhas do Gantt) é a união dos nomes de
  // ambos os campos, pela ordem de aparição (1º campo primeiro), sem repetir.
  // Nota: no Trello os campos chamam-se "Mecânico 1:" / "Mecânico 2:" (com dois pontos no
  // fim) — a comparação abaixo ignora dois-pontos/espaços à volta do nome para não depender
  // de o João ter posto ou não esse ":" (se um dia o remover ou ajustar, continua a
  // encontrar o campo na mesma).
  const normalizeFieldName = s => (s || '').trim().toLowerCase().replace(/:+\s*$/, '');
  const mechanicFields = MECHANIC_FIELD_NAMES.map((fieldName, slot) => {
    const field = (data.oficinaCustomFieldDefs || [])
      .find(f => normalizeFieldName(f.name) === normalizeFieldName(fieldName));
    if (!field) return null;
    const optionNameById = {};
    const options = (field.options || []).slice().sort((a, b) => (a.pos || 0) - (b.pos || 0))
      .map(o => ({ id: o.id, name: (o.value && o.value.text) || '' })).filter(o => o.name);
    options.forEach(o => { optionNameById[o.id] = o.name; });
    return { slot, fieldName, id: field.id, options, optionNameById };
  }).filter(Boolean);

  const mechanics = [];
  const mechanicsSeen = {};
  mechanicFields.forEach(f => f.options.forEach(o => {
    if (mechanicsSeen[o.name]) return;
    mechanicsSeen[o.name] = true;
    mechanics.push({ id: o.id, name: o.name });
  }));

  // Por cartão: um valor por slot (null se esse campo estiver vazio nesse cartão), mais a
  // lista já sem vazios (`mechanics`) usada para agrupar no Gantt e decidir "por atribuir".
  const mechanicSlotsByCardId = {};
  mechanicFields.forEach(field => {
    (data.oficinaCardCustomFieldItems || []).forEach(c => {
      (c.customFieldItems || []).forEach(item => {
        if (item.idCustomField !== field.id) return;
        if (!item.idValue || !field.optionNameById[item.idValue]) return;
        const slots = mechanicSlotsByCardId[c.id] = mechanicSlotsByCardId[c.id] || [null, null];
        slots[field.slot] = field.optionNameById[item.idValue];
      });
    });
  });

  // Pedidos de material (quadro "Pedidos Peças") agrupados por nº de equipamento, extraído
  // do texto da descrição ("Nº Equipamento: 4039"). Só cartões ativos (não arquivados).
  // `pedidosList` é a mesma informação em lista plana (todos os pedidos, com o nº de
  // equipamento em cada item) — usada pela página de pesquisa "Pedidos de Peças".
  const pedidosByEquip = {};
  const pedidosList = [];
  const pedidosBoard = data.pedidosBoard;
  if (pedidosBoard) {
    const pedidosListNameById = {};
    (pedidosBoard.lists || []).forEach(l => { pedidosListNameById[l.id] = l.name; });
    (pedidosBoard.cards || []).forEach(c => {
      if (c.closed) return;
      const num = equipNumFromDesc(c.desc);
      if (!num) return;
      const listName = pedidosListNameById[c.idList] || '';
      const meta = PEDIDOS_STATUS_META[listName] || { label: listName || '(lista desconhecida)', cls: 'status-neutral' };
      const req = {
        equipNum: num, name: c.name, url: c.shortUrl, due: c.due, label: meta.label, cls: meta.cls, showDue: !!meta.showDue,
        trelloId: c.id,
      };
      (pedidosByEquip[num] = pedidosByEquip[num] || []).push(req);
      pedidosList.push(req);
    });
  }

  function cardBrief(c) {
    const labels = (c.labels || []).filter(l => l.name).map(l => ({ name: l.name, color: l.color }));
    const labelIds = (c.labels || []).map(l => l.id); // unfiltered — includes unnamed labels, for the editor's checked state
    const checklists = checklistsByCard[c.id] || [];
    const checklistTotal = checklists.reduce((s, cl) => s + cl.items.length, 0);
    const checklistDone = checklists.reduce((s, cl) => s + cl.items.filter(i => i.state === 'complete').length, 0);
    const equipNum = equipNumByCardId[c.id] || null;
    const materialRequests = equipNum ? (pedidosByEquip[equipNum] || []) : [];
    return {
      id: c.idShort, trelloId: c.id, name: c.name, desc: c.desc || '', due: c.due, dueComplete: c.dueComplete,
      start: c.start, created: createdFromId(c.id).toISOString(), idList: c.idList,
      listName: listNameById[c.idList] || '(lista desconhecida)', idMembers: c.idMembers || [],
      url: c.shortUrl, labels, labelIds, supplier: supplierOf(c.name), checklists, checklistTotal, checklistDone,
      equipNum, materialRequests,
    };
  }
  function openCardsInName(listName) {
    const id = idByName[listName];
    if (!id) return [];
    return cards.filter(c => c.idList === id && !c.closed && !isDivider(c.name)).map(cardBrief);
  }

  const decorrerExterno = openCardsInName(LIST_NAME.decorrerExterno);
  const metalomecanica = openCardsInName(LIST_NAME.metalomecanica);
  const planeamentoInterno = LIST_NAME.planeamentoInterno.flatMap(openCardsInName);
  // Reunião 08:30 — "planeamento externo" (ver PAGES / LOGISTICA_LABEL acima).
  const planeamentoExterno = openCardsInName(LIST_NAME.planeamentoExterno);

  const workshops = WORKSHOPS.map(w => ({
    ...w,
    decorrer: openCardsInName(w.decorrerList),
    planeamento: w.planeamentoList ? openCardsInName(w.planeamentoList) : [],
  }));

  const pedreiras = PEDREIRAS.map(p => ({ ...p, cards: openCardsInName(p.list) }));

  // Cartões elegíveis para o Gantt de mecânicos: a união dos cartões já seguidos nestas
  // páginas — A Decorrer Externo, A Decorrer Interno (a decorrer + a aguardar
  // planeamento, por oficina), Metalomecânica, Pedreiras, Planeamento Interno.
  // "Falta de Peças" fica de fora (confirmado pelo João, 14/07/2026) — não é lista própria,
  // é uma etiqueta que pode calhar em cartões de outras listas, e esses continuam incluídos
  // normalmente através da lista onde realmente estão.
  const ganttSourceCards = [
    ...decorrerExterno,
    ...workshops.flatMap(w => [...w.decorrer, ...w.planeamento]),
    ...metalomecanica,
    ...pedreiras.flatMap(p => p.cards),
    ...planeamentoInterno,
  ];
  const ganttCardsSeen = {};
  const ganttCards = [];
  ganttSourceCards.forEach(c => {
    if (ganttCardsSeen[c.trelloId]) return; // cada cartão só está numa lista, mas por segurança
    ganttCardsSeen[c.trelloId] = true;
    const mechanicSlots = mechanicSlotsByCardId[c.trelloId] || [null, null];
    ganttCards.push({
      trelloId: c.trelloId, id: c.id, name: c.name, url: c.url,
      start: c.start, due: c.due, created: c.created, equipNum: c.equipNum,
      mechanicSlots, mechanics: mechanicSlots.filter(Boolean),
    });
  });

  // Falta de Peças — cartões ativos com esta etiqueta em QUALQUER lista do board (não só nas
  // listas seguidas nominalmente acima), para a página dedicada "Falta de Peças". Excluídos os
  // cartões já na lista "Concluído" — já foram resolvidos, mesmo que a etiqueta tenha ficado lá.
  const concluidosId = idByName[LIST_NAME.concluidos];
  const faltaDePecas = cards
    .filter(c => !c.closed && !isDivider(c.name) && c.idList !== concluidosId
      && (c.labels || []).some(l => l.name === FALTA_DE_PECAS_LABEL))
    .map(cardBrief);

  // Reunião 08:30 — cartões com a etiqueta "Logistica", em QUALQUER lista do board (mesmo
  // princípio de "Falta de Peças" acima), excluindo os já em "Concluído".
  const logisticaCards = cards
    .filter(c => !c.closed && !isDivider(c.name) && c.idList !== concluidosId
      && (c.labels || []).some(l => l.name === LOGISTICA_LABEL))
    .map(cardBrief);
  // Pedido pelo João a 15/12/2026: na Reunião 08:30, a secção "Logística" deve separar os
  // cartões pela lista onde estão (em vez de uma tabela única com tudo misturado) — a
  // etiqueta "Logistica" calha em cartões espalhados por muitas listas diferentes do board
  // (Metalomecânica, Planeamento Externo, cada workshop, etc.), por isso agrupar por lista
  // ajuda a perceber de onde vem cada um. Ordenado pela lista com mais cartões primeiro.
  const logisticaByListMap = {};
  logisticaCards.forEach(c => { (logisticaByListMap[c.listName] = logisticaByListMap[c.listName] || []).push(c); });
  const logisticaByList = Object.keys(logisticaByListMap)
    .sort((a, b) => logisticaByListMap[b].length - logisticaByListMap[a].length || a.localeCompare(b))
    .map(listName => ({ listName, cards: logisticaByListMap[listName] }));

  // resolution stats — over ALL cards on the board with both start & dateCompleted
  const durations = [];
  const monthly = {};
  cards.forEach(c => {
    const s = parseDt(c.start), dc = parseDt(c.dateCompleted);
    if (s && dc && dc > s) {
      const d = (dc - s) / 86400000;
      durations.push(d);
      const key = `${dc.getUTCFullYear()}-${String(dc.getUTCMonth()+1).padStart(2,'0')}`;
      (monthly[key] = monthly[key] || []).push(d);
    }
  });
  durations.sort((a, b) => a - b);
  const mean = durations.reduce((a, b) => a + b, 0) / (durations.length || 1);
  const mid = Math.floor(durations.length / 2);
  const median = durations.length ? (durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2) : 0;
  const p90 = durations[Math.floor(durations.length * 0.9)] || 0;
  const monthlyAvgAll = Object.keys(monthly).sort().map(k => [k, monthly[k].reduce((a,b)=>a+b,0) / monthly[k].length]);
  const monthlyAvgLast14 = monthlyAvgAll.slice(-14);

  const boardLabels = (data.labels || []).map(l => ({ id: l.id, name: l.name, color: l.color }));
  const boardMembers = (data.members || []).map(m => ({ id: m.id, fullName: m.fullName || m.username || '(sem nome)' }));
  const allLists = (data.lists || []).filter(l => !l.closed).map(l => ({ id: l.id, name: l.name }));

  // flat index of every card object we produced, keyed by Trello id — used by the
  // "editar cartão" modal to look up full details (desc, idList, idMembers, …) from just an id.
  const cardsById = {};
  [decorrerExterno, metalomecanica, planeamentoInterno, faltaDePecas, planeamentoExterno, logisticaCards,
    ...workshops.flatMap(w => [w.decorrer, w.planeamento]),
    ...pedreiras.map(p => p.cards)]
    .flat()
    .forEach(c => { cardsById[c.trelloId] = c; });

  // Liga cada pedido de material de volta ao cartão de OFICINA correspondente (se existir e
  // já tiver o campo "Nº Equipamento" preenchido) — usado como link extra na página de
  // pesquisa "Pedidos de Peças". Um nº de equipamento sem cartão de OFICINA correspondente
  // (por exemplo, ainda por preencher, ou um equipamento sem trabalho em curso) fica sem
  // este link, sem problema.
  const oficinaCardByEquip = {};
  Object.values(cardsById).forEach(c => {
    if (c.equipNum && !oficinaCardByEquip[c.equipNum]) {
      oficinaCardByEquip[c.equipNum] = { name: c.name, url: c.url, trelloId: c.trelloId };
    }
  });
  pedidosList.forEach(r => { r.oficinaCard = oficinaCardByEquip[r.equipNum] || null; });

  return {
    boardName: data.name,
    decorrerExterno, metalomecanica, planeamentoInterno, workshops, pedreiras, faltaDePecas, boardLabels,
    boardMembers, allLists, cardsById, pedidosList, planeamentoExterno, logisticaCards, logisticaByList,
    ganttCards, mechanics, mechanicFields,
    resolution: { count: durations.length, mean, median, p90, monthlyAvgLast14 },
    totals: {
      totalOpen: cards.filter(c => !c.closed).length,
      totalClosed: cards.filter(c => c.closed).length,
      totalAll: cards.length,
    },
  };
}

// ---------------------------------------------------------------
// Shared page chrome: header, toolbar, nav
// ---------------------------------------------------------------
function pageChrome(activeKey) {
  const nav = PAGES.map(p => `<a href="${p.file}" class="${p.key === activeKey ? 'active' : ''}">${esc(p.label)}</a>`).join('');
  return `
    <header class="top">
      <h1><a href="index.html">Dashboard Oficina — Trello</a></h1>
      <p>Liga-se diretamente à API do Trello a partir deste browser · atualiza sempre que abrires a página ou clicares em "Atualizar agora"</p>
    </header>
    <div class="toolbar">
      <span class="status" id="status"><span class="dot-live" id="statusDot"></span><span id="statusText">Por configurar</span></span>
      <button id="btnUpdate">Atualizar agora</button>
      <button id="btnCreds">Configurar chave/token</button>
    </div>
    <nav class="pages">${nav}</nav>
    <div id="content"></div>
    <div id="modalRoot"></div>
  `;
}

function wireSorting(root) {
  (root || document).querySelectorAll('table').forEach(table => {
    const thead = table.querySelector('thead'), tbody = table.querySelector('tbody');
    if (!thead || !tbody) return;
    const ths = Array.from(thead.querySelectorAll('th'));
    ths.forEach((th, idx) => {
      th.addEventListener('click', () => {
        const dir = th.classList.contains('sort-asc') ? 'desc' : 'asc';
        ths.forEach(h => h.classList.remove('sort-asc','sort-desc'));
        th.classList.add(dir === 'asc' ? 'sort-asc' : 'sort-desc');
        const type = th.dataset.type || 'text';
        const rows = Array.from(tbody.querySelectorAll('tr'));
        rows.sort((a,b) => {
          const ca=a.children[idx], cb=b.children[idx];
          const av = ca ? (ca.dataset.sort ?? ca.textContent.trim().toLowerCase()) : '';
          const bv = cb ? (cb.dataset.sort ?? cb.textContent.trim().toLowerCase()) : '';
          let cmp;
          if (type === 'num') cmp = (parseFloat(av)||0) - (parseFloat(bv)||0);
          else cmp = av < bv ? -1 : (av > bv ? 1 : 0);
          return dir === 'asc' ? cmp : -cmp;
        });
        rows.forEach(r => tbody.appendChild(r));
      });
    });
  });
}

// ---------------------------------------------------------------
// Core write path — every editable field (Prazo, Início, Etiquetas, Concluir,
// Nome, Descrição, Lista, Membros, Arquivar) goes through this same pair of
// functions: one PUT to the real Trello card endpoint, then (on success) a
// patch of the locally-cached board JSON followed by a full in-place re-render
// from that cache — no extra network round-trip, and it means every derived
// view (which section a card sits in, sort order, label groupings, "dias a
// decorrer") recomputes correctly instead of drifting out of sync.
// Requires a token with write scope (see openCredsModal). Untested against the
// live Trello API from the environment that built this (no network access there) —
// if a save fails, the error shows inline; the card's own Trello link still works
// as a fallback way to make the same change by hand.
// ---------------------------------------------------------------
async function patchTrelloCard(trelloId, fields, statusEl) {
  const { key, token } = getCreds();
  if (!key || !token) { openCredsModal(); return false; }
  if (statusEl) { statusEl.textContent = 'A gravar…'; statusEl.className = 'due-status saving'; }
  try {
    const params = new URLSearchParams({ key, token });
    Object.keys(fields).forEach(k => {
      let v = fields[k];
      if (v === null || v === undefined) v = 'null';
      else if (Array.isArray(v)) v = v.join(',');
      else if (typeof v === 'boolean') v = v ? 'true' : 'false';
      params.set(k, v);
    });
    const url = `https://api.trello.com/1/cards/${trelloId}?${params.toString()}`;
    const resp = await fetch(url, { method: 'PUT' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    return true;
  } catch (err) {
    console.error(err);
    if (statusEl) { statusEl.textContent = 'Falha ao gravar'; statusEl.className = 'due-status err'; }
    return false;
  }
}
function patchCachedCard(trelloId, fields) {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    const card = (obj.data.cards || []).find(c => c.id === trelloId);
    if (card) Object.assign(card, fields);
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(obj));
  } catch (e) { /* ignore — worst case the next full refresh catches up */ }
}
function rerenderFromCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw || !renderCallback) return;
    const cached = JSON.parse(raw).data;
    const now = new Date();
    renderCallback(processBoard(cached, now), now);
  } catch (e) { /* ignore */ }
}
// putFields: exact query params sent to Trello's PUT /1/cards/{id}.
// cachePatch (optional): how to patch the locally-cached raw card object, when it
// differs in shape from putFields (only "Etiquetas" needs this — Trello's write
// param is idLabels, an id list, but the cached card stores full label objects).
async function saveCardField(trelloId, putFields, statusEl, cachePatch) {
  const ok = await patchTrelloCard(trelloId, putFields, statusEl);
  if (ok) { patchCachedCard(trelloId, cachePatch || putFields); rerenderFromCache(); }
  return ok;
}

// ---------------------------------------------------------------
// Escrita dos campos personalizados "Mecânico 1" / "Mecânico 2", usada só pelo Gantt de
// mecânicos (genérica por campo — o mesmo par de funções serve para qualquer um dos 2,
// bastando passar o customFieldId certo). Campos personalizados NÃO vivem em data.cards
// (tal como os checklists) — por isso têm o seu próprio par patch-de-cache + gravação, à
// parte de saveCardField. Endpoint próprio do Trello para valores de campo personalizado
// (dropdown):
//   PUT  /1/card/{id}/customField/{fieldId}/item   body {"idValue": "<id da opção>"}
//   DELETE /1/card/{id}/customField/{fieldId}/item  (para remover a atribuição)
// Nunca toca em mais nenhum campo do cartão.
// ---------------------------------------------------------------
async function patchTrelloCardCustomField(trelloId, customFieldId, idValue, statusEl) {
  const { key, token } = getCreds();
  if (!key || !token) { openCredsModal(); return false; }
  if (statusEl) { statusEl.textContent = 'A gravar…'; statusEl.className = 'due-status saving'; }
  try {
    const params = new URLSearchParams({ key, token });
    const url = `https://api.trello.com/1/card/${trelloId}/customField/${customFieldId}/item?${params.toString()}`;
    const resp = idValue
      ? await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idValue }) })
      : await fetch(url, { method: 'DELETE' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    return true;
  } catch (err) {
    console.error(err);
    if (statusEl) { statusEl.textContent = 'Falha ao gravar'; statusEl.className = 'due-status err'; }
    return false;
  }
}
function patchCachedCardCustomField(trelloId, customFieldId, idValue) {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    const items = obj.data.oficinaCardCustomFieldItems = obj.data.oficinaCardCustomFieldItems || [];
    let entry = items.find(c => c.id === trelloId);
    if (!entry) { entry = { id: trelloId, customFieldItems: [] }; items.push(entry); }
    entry.customFieldItems = entry.customFieldItems || [];
    const idx = entry.customFieldItems.findIndex(it => it.idCustomField === customFieldId);
    if (idValue) {
      const item = { idCustomField: customFieldId, idValue, idModel: trelloId, modelType: 'card' };
      if (idx >= 0) entry.customFieldItems[idx] = item; else entry.customFieldItems.push(item);
    } else if (idx >= 0) {
      entry.customFieldItems.splice(idx, 1);
    }
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(obj));
  } catch (e) { /* ignore — worst case o próximo refresh completo corrige */ }
}
async function saveCardMechanic(trelloId, customFieldId, idValue, statusEl) {
  const ok = await patchTrelloCardCustomField(trelloId, customFieldId, idValue, statusEl);
  if (ok) { patchCachedCardCustomField(trelloId, customFieldId, idValue); rerenderFromCache(); }
  return ok;
}

// ---------------------------------------------------------------
// Editable "Prazo" (due date) + "Concluir" toggle
// ---------------------------------------------------------------
function wireDueEditing(root) {
  const scope = root || document;
  scope.querySelectorAll('input.due-input').forEach(input => {
    input.addEventListener('change', () => {
      const trelloId = input.dataset.trelloId;
      const cell = input.closest('td.due-cell');
      const statusEl = cell ? cell.querySelector('.due-status') : null;
      const iso = input.value ? new Date(input.value + 'T12:00:00Z').toISOString() : null;
      saveCardField(trelloId, { due: iso }, statusEl);
    });
  });
  scope.querySelectorAll('button.due-clear').forEach(btn => {
    btn.addEventListener('click', () => {
      const trelloId = btn.dataset.trelloId;
      const cell = btn.closest('td.due-cell');
      const statusEl = cell ? cell.querySelector('.due-status') : null;
      saveCardField(trelloId, { due: null }, statusEl);
    });
  });
  scope.querySelectorAll('button.due-complete-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const trelloId = btn.dataset.trelloId;
      const cell = btn.closest('td.due-cell');
      const statusEl = cell ? cell.querySelector('.due-status') : null;
      const newVal = !btn.classList.contains('active');
      saveCardField(trelloId, { dueComplete: newVal }, statusEl);
    });
  });
}

// ---------------------------------------------------------------
// Editable "Início" (start date) — same shape as Prazo, own field on the card.
// ---------------------------------------------------------------
function wireStartEditing(root) {
  const scope = root || document;
  scope.querySelectorAll('input.start-input').forEach(input => {
    input.addEventListener('change', () => {
      const trelloId = input.dataset.trelloId;
      const cell = input.closest('td.start-cell');
      const statusEl = cell ? cell.querySelector('.due-status') : null;
      const iso = input.value ? new Date(input.value + 'T12:00:00Z').toISOString() : null;
      saveCardField(trelloId, { start: iso }, statusEl);
    });
  });
  scope.querySelectorAll('button.start-clear').forEach(btn => {
    btn.addEventListener('click', () => {
      const trelloId = btn.dataset.trelloId;
      const cell = btn.closest('td.start-cell');
      const statusEl = cell ? cell.querySelector('.due-status') : null;
      saveCardField(trelloId, { start: null }, statusEl);
    });
  });
}

// ---------------------------------------------------------------
// Editable "Etiquetas" (labels) — a popover with every board label as a checkbox;
// each toggle replaces the card's full label set via a single PUT.
// ---------------------------------------------------------------
function wireLabelEditing(root, boardLabels) {
  const scope = root || document;
  scope.querySelectorAll('button.labels-edit-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cell = btn.closest('td.labels-cell');
      const popover = cell ? cell.querySelector('.labels-popover') : null;
      const isHidden = popover.hidden;
      scope.querySelectorAll('.labels-popover').forEach(p => { p.hidden = true; });
      if (popover) popover.hidden = !isHidden;
    });
  });
  scope.querySelectorAll('.labels-popover input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', () => {
      const popover = cb.closest('.labels-popover');
      const trelloId = popover.dataset.trelloId;
      const statusEl = popover.querySelector('.due-status');
      const idLabelsArray = Array.from(popover.querySelectorAll('input[type="checkbox"]:checked')).map(i => i.value);
      const chosenLabelObjs = boardLabels.filter(l => idLabelsArray.includes(l.id));
      saveCardField(trelloId, { idLabels: idLabelsArray }, statusEl, { labels: chosenLabelObjs });
    });
  });
  // close any open popover on an outside click
  if (!wireLabelEditing._outsideBound) {
    document.addEventListener('click', (e) => {
      if (e.target.closest('.labels-popover') || e.target.closest('.labels-edit-btn')) return;
      document.querySelectorAll('.labels-popover').forEach(p => { p.hidden = true; });
    });
    wireLabelEditing._outsideBound = true;
  }
}

// ---------------------------------------------------------------
// Toggle de um item de checklist ("avaria resolvida?") — grava direto no Trello via
// PUT /1/cards/{idCard}/checkItem/{idCheckItem}, com o mesmo padrão de patch da cache
// local + re-render usado em todo o resto (mas com uma forma de patch própria, porque
// os itens de checklist não vivem em data.cards — vivem em data.checklists).
// ---------------------------------------------------------------
async function toggleCheckItem(trelloId, checkItemId, complete, statusEl) {
  const { key, token } = getCreds();
  if (!key || !token) { openCredsModal(); return false; }
  if (statusEl) { statusEl.textContent = 'A gravar…'; statusEl.className = 'due-status saving'; }
  try {
    const params = new URLSearchParams({ key, token, state: complete ? 'complete' : 'incomplete' });
    const resp = await fetch(`https://api.trello.com/1/cards/${trelloId}/checkItem/${checkItemId}?${params.toString()}`, { method: 'PUT' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    if (statusEl) statusEl.textContent = '';
    return true;
  } catch (err) {
    console.error(err);
    if (statusEl) { statusEl.textContent = 'Falha ao gravar'; statusEl.className = 'due-status err'; }
    return false;
  }
}
function patchCachedCheckItem(checkItemId, state) {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    (obj.data.checklists || []).forEach(cl => {
      (cl.checkItems || []).forEach(ci => { if (ci.id === checkItemId) ci.state = state; });
    });
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(obj));
  } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------
// "Editar cartão" modal — Nome, Descrição, Lista (mover cartão), Início, Checklist, e
// Arquivar. Opened from the "✎" button next to the card name. Nome/Descrição/Lista/
// Início gravam juntos num só PUT ao clicar "Guardar alterações"; cada item de
// checklist grava de imediato ao ser marcado/desmarcado (sem esperar por "Guardar").
// ---------------------------------------------------------------
function openCardEditModal(trelloId, P) {
  const card = (P.cardsById || {})[trelloId];
  if (!card) return;
  const lists = P.allLists || [];
  const listOptions = lists.map(l => `<option value="${esc(l.id)}" ${l.id === card.idList ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
  const checklistsHtml = (card.checklists && card.checklists.length) ? card.checklists.map(cl => {
    const done = cl.items.filter(i => i.state === 'complete').length;
    const itemsHtml = cl.items.length ? cl.items.map(it => `
      <label>
        <input type="checkbox" class="checkitem-cb" data-checklist-id="${esc(cl.id)}" data-checkitem-id="${esc(it.id)}" ${it.state === 'complete' ? 'checked' : ''}>
        ${esc(it.name)}
      </label>`).join('') : '<p class="info-note">Sem itens.</p>';
    return `
      <div class="modal-checklist-group">
        <div class="modal-checklist-group-title">${esc(cl.name)} <span class="count">(${done}/${cl.items.length})</span></div>
        <div class="modal-checklist">${itemsHtml}</div>
      </div>`;
  }).join('') : '<p class="info-note">Este cartão não tem checklists.</p>';

  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" id="cardBackdrop">
      <div class="modal modal-wide">
        <h3>Editar cartão</h3>
        <p><a href="${esc(card.url)}" target="_blank" rel="noopener">Abrir no Trello ↗</a></p>
        <label>Nome</label>
        <input id="editName" type="text" value="${esc(card.name)}">
        <label>Descrição</label>
        <textarea id="editDesc">${esc(card.desc || '')}</textarea>
        <label>Lista (mover cartão)</label>
        <select id="editList">${listOptions}</select>
        <label>Início</label>
        <input id="editStart" type="date" value="${card.start ? card.start.substring(0,10) : ''}">
        <label>Checklist</label>
        ${checklistsHtml}
        <span class="due-status" id="cardEditStatus"></span>
        <div class="row">
          <button class="primary" id="btnSaveCard">Guardar alterações</button>
          <button id="btnCancelCard">Cancelar</button>
        </div>
        <div class="archive-row">
          <button id="btnArchiveCard" class="btn-danger">Arquivar cartão</button>
          <p class="info-note">Deixa de aparecer no dashboard e nas listas ativas do Trello, mas não é apagado — continua acessível e pode ser restaurado a partir do Trello.</p>
        </div>
      </div>
    </div>`;

  const close = () => { document.getElementById('modalRoot').innerHTML = ''; };
  document.getElementById('btnCancelCard').onclick = close;
  document.getElementById('cardBackdrop').addEventListener('click', e => { if (e.target.id === 'cardBackdrop') close(); });

  document.getElementById('btnSaveCard').onclick = async () => {
    const statusEl = document.getElementById('cardEditStatus');
    const name = document.getElementById('editName').value.trim();
    if (!name) { statusEl.textContent = 'O nome não pode ficar vazio.'; statusEl.className = 'due-status err'; return; }
    const desc = document.getElementById('editDesc').value;
    const idList = document.getElementById('editList').value;
    const startVal = document.getElementById('editStart').value;
    const start = startVal ? new Date(startVal + 'T12:00:00Z').toISOString() : null;
    const ok = await saveCardField(trelloId, { name, desc, idList, start }, statusEl);
    if (ok) close();
  };
  document.getElementById('btnArchiveCard').onclick = async () => {
    if (!confirm('Arquivar este cartão? Deixa de aparecer nas listas ativas (não é apagado — dá para restaurar no Trello).')) return;
    const statusEl = document.getElementById('cardEditStatus');
    const ok = await saveCardField(trelloId, { closed: true }, statusEl);
    if (ok) close();
  };
  document.querySelectorAll('#modalRoot input.checkitem-cb').forEach(cb => {
    cb.addEventListener('change', async () => {
      const checkItemId = cb.dataset.checkitemId;
      const complete = cb.checked;
      const statusEl = document.getElementById('cardEditStatus');
      const ok = await toggleCheckItem(trelloId, checkItemId, complete, statusEl);
      if (!ok) { cb.checked = !complete; return; }
      patchCachedCheckItem(checkItemId, complete ? 'complete' : 'incomplete');
      rerenderFromCache(); // atualiza o badge X/Y na tabela por baixo, sem fechar este modal
      const group = cb.closest('.modal-checklist-group');
      if (group) {
        const boxes = group.querySelectorAll('input.checkitem-cb');
        const done = Array.from(boxes).filter(b => b.checked).length;
        const countEl = group.querySelector('.count');
        if (countEl) countEl.textContent = `(${done}/${boxes.length})`;
      }
    });
  });
}

function wireCardEditing(root, P) {
  const scope = root || document;
  scope.querySelectorAll('button.card-edit-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openCardEditModal(btn.dataset.trelloId, P);
    });
  });
}

// ---------------------------------------------------------------
// Mapa de Gantt por mecânico — página "Gantt Mecânicos" (P.ganttCards / P.mechanics /
// P.mechanicFields, ver processBoard). Um mecânico por linha (com sub-linhas se tiver
// vários serviços em simultâneo); cada barra é um cartão do Trello, posicionado pelo
// Início/Prazo reais. Um serviço pode ter até 2 mecânicos ao mesmo tempo (pedido pelo
// João a 14/07/2026) — nesse caso a MESMA barra aparece na linha de cada um dos 2. A
// ÚNICA escrita que este ecrã faz num cartão é nos campos personalizados "Mecânico 1" /
// "Mecânico 2" (saveCardMechanic, definido acima) — nunca em Início, Prazo, lista,
// etiquetas, nome ou descrição. Estado de navegação (semanas visíveis / semana âncora)
// fica guardado a nível de módulo para não se perder sempre que os dados são
// atualizados (ex.: depois de atribuir um cartão, que força um re-render completo desta
// página a partir da cache — ver rerenderFromCache).
// ---------------------------------------------------------------
let ganttWeeksToShow = null;
let ganttAnchorMonday = null;

function ganttStartOfWeek(date) {
  const dd = new Date(date);
  const day = dd.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  dd.setDate(dd.getDate() + diff);
  dd.setHours(0, 0, 0, 0);
  return dd;
}
function ganttAddDays(date, n) { const dd = new Date(date); dd.setDate(dd.getDate() + n); return dd; }
function ganttFmtKey(date) { const p = n => String(n).padStart(2, '0'); return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`; }
function ganttFmtShort(date) { const p = n => String(n).padStart(2, '0'); return `${p(date.getDate())}/${p(date.getMonth() + 1)}`; }
function ganttIsSameDay(a, b) { return ganttFmtKey(a) === ganttFmtKey(b); }

// Cor da barra = hash determinístico a partir do nº de equipamento (campo "Nº Equipamento"
// já lido em processBoard se estiver preenchido; senão o primeiro nº de 3 a 6 dígitos
// encontrado no nome do cartão, tal como o resto do dashboard também assume) — mesmo
// equipamento fica sempre com a mesma cor, sem precisar de lista de categorias/legenda
// (confirmado pelo João, 14/07/2026).
function ganttHashString(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
function ganttEquipKey(card) {
  if (card.equipNum) return 'eq:' + card.equipNum;
  const m = String(card.name).match(/(\d{3,6})/);
  if (m) return 'eq:' + String(parseInt(m[1], 10));
  return 'name:' + String(card.name).trim().toLowerCase();
}
function ganttColorForCard(card) {
  const hue = ganttHashString(ganttEquipKey(card)) % 360;
  const isYellowish = hue > 35 && hue < 75; // amarelo lê mal a branco — escurece um pouco mais
  const lightness = isYellowish ? 30 : 42;
  return `hsl(${hue}, 62%, ${lightness}%)`;
}

// Datas efetivas de cada barra: Início real, ou senão a data de criação (assinalado com
// "*", tal como "Dias a decorrer" no resto do dashboard); Prazo real, ou senão a mesma
// data do Início (fica uma barra de um dia só) — assunção só para o caso raro de um
// cartão sem Prazo nenhum.
function ganttCardSpan(card, now) {
  const startIso = card.start || card.created || now.toISOString();
  const start = startIso.substring(0, 10);
  const due = card.due ? card.due.substring(0, 10) : start;
  return { start, due: due < start ? start : due, approxStart: !card.start };
}

// packing em "lanes": cartões do mesmo mecânico que se sobrepõem no tempo ficam em
// sub-linhas diferentes, para nunca desenhar duas barras em cima uma da outra.
function ganttPackLanes(spans) {
  const sorted = spans.slice().sort((a, b) => a.start.localeCompare(b.start));
  const lanes = [];
  sorted.forEach(s => {
    let lane = lanes.find(l => l.lastDue < s.start);
    if (!lane) { lane = { lastDue: '', items: [] }; lanes.push(lane); }
    lane.items.push(s);
    lane.lastDue = s.due;
  });
  return lanes.map(l => l.items);
}

function ganttOptionIdForField(field, name) {
  const o = (field.options || []).find(x => x.name === name);
  return o ? o.id : null;
}

function ganttCloseModal() { document.getElementById('modalRoot').innerHTML = ''; }

// Editor único "Mecânicos deste serviço" — mostra uma linha por campo real existente no
// board (1 ou 2, tal como P.mechanicFields), cada uma independentemente vazia ou
// preenchida. Serve tanto para atribuir pela 1ª vez (a partir do painel "Por atribuir")
// como para reatribuir/remover a partir de um clique numa barra — é o mesmo modal,
// porque agora "atribuir" e "reatribuir" são só "mudar um dos 2 campos".
function ganttOpenCardMechanicsModal(cardId, P) {
  const card = (P.ganttCards || []).find(c => c.trelloId === cardId);
  if (!card) return;
  const fields = P.mechanicFields || [];

  function draw() {
    const rowsHtml = fields.map(field => {
      const current = card.mechanicSlots[field.slot];
      return `
        <div class="mechanic-slot-row" data-slot="${field.slot}">
          <span class="mechanic-slot-label">${esc(field.fieldName)}</span>
          <span class="mechanic-slot-value">${current ? esc(current) : '<span class="unassigned-empty">— vazio —</span>'}</span>
          <button type="button" class="link-btn" data-action="pick" data-slot="${field.slot}">${current ? 'Mudar' : 'Escolher'}</button>
          ${current ? `<button type="button" class="link-btn" data-action="clear" data-slot="${field.slot}">Remover</button>` : ''}
        </div>`;
    }).join('');
    document.getElementById('modalRoot').innerHTML = `
      <div class="modal-backdrop" id="ganttBackdrop">
        <div class="modal">
          <h3>Mecânicos deste serviço</h3>
          <p><a href="${esc(card.url)}" target="_blank" rel="noopener">${esc(card.name)} ↗</a></p>
          <div class="mechanic-slots">${rowsHtml}</div>
          <div id="ganttSlotPicker"></div>
          <span class="due-status" id="ganttPickerStatus"></span>
          <div class="row"><button id="ganttPickerCancel">Fechar</button></div>
          <p class="info-note">Cada linha acima grava só no respetivo campo personalizado (${fields.map(f => `"${esc(f.fieldName)}"`).join(' / ')}) do cartão no Trello — visível para todos, não só neste browser. Não altera Início, Prazo, lista, etiquetas, nome ou descrição.</p>
        </div>
      </div>`;
    document.getElementById('ganttPickerCancel').addEventListener('click', ganttCloseModal);
    document.getElementById('ganttBackdrop').addEventListener('click', e => { if (e.target.id === 'ganttBackdrop') ganttCloseModal(); });
    document.querySelectorAll('.mechanic-slot-row [data-action="pick"]').forEach(btn => {
      btn.addEventListener('click', () => openSlotPicker(parseInt(btn.dataset.slot, 10)));
    });
    document.querySelectorAll('.mechanic-slot-row [data-action="clear"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const slot = parseInt(btn.dataset.slot, 10);
        const field = fields.find(f => f.slot === slot);
        const statusEl = document.getElementById('ganttPickerStatus');
        const ok = await saveCardMechanic(cardId, field.id, null, statusEl);
        if (ok) { card.mechanicSlots[slot] = null; card.mechanics = card.mechanicSlots.filter(Boolean); draw(); }
      });
    });
  }

  // Uma pessoa não conta como "2 mecânicos" no mesmo serviço — por isso o nome já
  // escolhido noutro campo não aparece na lista de opções deste.
  function openSlotPicker(slot) {
    const field = fields.find(f => f.slot === slot);
    if (!field) return;
    const otherSlotNames = fields.filter(f => f.slot !== slot).map(f => card.mechanicSlots[f.slot]).filter(Boolean);
    const pickerEl = document.getElementById('ganttSlotPicker');
    pickerEl.innerHTML = `
      <input type="text" id="ganttPickerSearch" placeholder="Pesquisar mecânico para ${esc(field.fieldName)}…" autofocus>
      <div class="gantt-picker-list" id="ganttPickerList"></div>`;
    const listEl = document.getElementById('ganttPickerList');
    function drawList(filter) {
      const f = (filter || '').toLowerCase();
      const items = field.options.filter(o => o.name.toLowerCase().includes(f) && !otherSlotNames.includes(o.name));
      listEl.innerHTML = items.length ? items.map(o => `
        <div class="gantt-picker-item" data-name="${esc(o.name)}">
          <span class="name">${esc(o.name)}${o.name === card.mechanicSlots[slot] ? ' (atual)' : ''}</span>
        </div>`).join('') : '<div class="gantt-picker-empty">Sem mecânicos com esse nome.</div>';
      listEl.querySelectorAll('.gantt-picker-item').forEach(it => it.addEventListener('click', async () => {
        const idValue = ganttOptionIdForField(field, it.dataset.name);
        if (!idValue) return;
        const statusEl = document.getElementById('ganttPickerStatus');
        const ok = await saveCardMechanic(cardId, field.id, idValue, statusEl);
        if (ok) { card.mechanicSlots[slot] = it.dataset.name; card.mechanics = card.mechanicSlots.filter(Boolean); draw(); }
      }));
    }
    drawList('');
    document.getElementById('ganttPickerSearch').addEventListener('input', e => drawList(e.target.value));
  }

  draw();
}

function ganttOpenUnassignedPopover(P) {
  const total = (P.ganttCards || []).filter(c => !c.mechanics || !c.mechanics.length).length;
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" id="ganttBackdrop">
      <div class="modal">
        <h3>Cartões por atribuir</h3>
        <p>${total} cartõe${total === 1 ? '' : 's'} sem mecânico atribuído</p>
        <input type="text" id="ganttPickerSearch" placeholder="Pesquisar cartão…" autofocus>
        <div class="gantt-picker-list" id="ganttPickerList"></div>
        <div class="row"><button id="ganttPickerCancel">Fechar</button></div>
      </div>
    </div>`;
  function draw(filter) {
    const f = (filter || '').toLowerCase();
    const items = (P.ganttCards || []).filter(c => (!c.mechanics || !c.mechanics.length) && c.name.toLowerCase().includes(f));
    const listEl = document.getElementById('ganttPickerList');
    listEl.innerHTML = items.length ? items.map(c => `
      <div class="gantt-picker-item" data-id="${esc(c.trelloId)}">
        <span class="swatch" style="background:${ganttColorForCard(c)}"></span>
        <span class="name">${esc(c.name)}</span>
      </div>`).join('') : '<div class="gantt-picker-empty">Sem cartões com esse nome.</div>';
    listEl.querySelectorAll('.gantt-picker-item').forEach(it => it.addEventListener('click', () => {
      const cardId = it.dataset.id;
      ganttCloseModal();
      ganttOpenCardMechanicsModal(cardId, P);
    }));
  }
  draw('');
  document.getElementById('ganttPickerSearch').addEventListener('input', e => draw(e.target.value));
  document.getElementById('ganttPickerCancel').addEventListener('click', ganttCloseModal);
  document.getElementById('ganttBackdrop').addEventListener('click', e => { if (e.target.id === 'ganttBackdrop') ganttCloseModal(); });
}

function ganttTableHtml(P, now) {
  const weeksToShow = ganttWeeksToShow;
  const allDays = [];
  for (let w = 0; w < weeksToShow; w++) for (let i = 0; i < 6; i++) allDays.push(ganttAddDays(ganttAnchorMonday, w * 7 + i));
  const dayKeys = allDays.map(ganttFmtKey);

  let weekRow = '<tr class="week-row"><th class="mech-col"></th>';
  for (let w = 0; w < weeksToShow; w++) {
    const wStart = ganttAddDays(ganttAnchorMonday, w * 7), wEnd = ganttAddDays(ganttAnchorMonday, w * 7 + 5);
    weekRow += `<th class="week-span" colspan="6">Semana ${ganttFmtShort(wStart)} – ${ganttFmtShort(wEnd)}</th>`;
  }
  weekRow += '</tr>';

  let dayRow = '<tr><th class="mech-col">Mecânico</th>';
  allDays.forEach(dt => {
    const isToday = ganttIsSameDay(dt, now);
    dayRow += `<th class="day-head${isToday ? ' today-col' : ''}">${GANTT_DAY_LABELS[(dt.getDay() + 6) % 7]}<br>${ganttFmtShort(dt)}</th>`;
  });
  dayRow += '</tr>';

  // Um cartão com 2 mecânicos entra no bucket de CADA UM — a mesma barra acaba por
  // aparecer nas 2 linhas, uma vez em cada mecânico, com as mesmas datas e cor.
  const cardsByMechanic = {};
  (P.ganttCards || []).forEach(c => {
    (c.mechanics || []).forEach(name => { (cardsByMechanic[name] = cardsByMechanic[name] || []).push(c); });
  });

  let body = '';
  (P.mechanics || []).forEach(mech => {
    const cards = cardsByMechanic[mech.name] || [];
    const spans = cards.map(c => ({ ...ganttCardSpan(c, now), card: c }));
    const lanes = ganttPackLanes(spans);
    const laneCount = Math.max(1, lanes.length);
    for (let laneIdx = 0; laneIdx < laneCount; laneIdx++) {
      const isFirst = laneIdx === 0;
      const laneItems = lanes[laneIdx] || [];
      body += `<tr class="${isFirst ? 'mech-group-first' : ''}">`;
      if (isFirst) {
        body += `<td class="mech-col" rowspan="${laneCount}">
          <div class="mech-name">${esc(mech.name)}</div>
          <div class="lane-count">${cards.length} serviço${cards.length === 1 ? '' : 's'}${laneCount > 1 ? ` · ${laneCount} em simultâneo` : ''}</div>
        </td>`;
      }
      // pré-calcula, para cada dia visível, se está coberto por um cartão desta lane
      const cellItem = dayKeys.map(k => laneItems.find(s => k >= s.start && k <= s.due) || null);
      dayKeys.forEach((key, idx) => {
        const dt = allDays[idx];
        const isToday = ganttIsSameDay(dt, now);
        const isWeekend = dt.getDay() === 6;
        let cls = 'day-cell';
        if (isToday) cls += ' today-col';
        if (isWeekend) cls += ' weekend-col';
        const item = cellItem[idx];
        let inner = '';
        if (item) {
          const sameAsPrev = idx > 0 && cellItem[idx - 1] === item && (idx % 6 !== 0);
          const sameAsNext = idx < cellItem.length - 1 && cellItem[idx + 1] === item && (idx % 6 !== 5);
          let barCls = 'task-bar';
          if (sameAsPrev) barCls += ' merge-left';
          if (sameAsNext) barCls += ' merge-right';
          if (item.approxStart) barCls += ' approx';
          const others = (item.card.mechanics || []).filter(n => n !== mech.name);
          const title = `${item.card.name} (${item.start}${item.approxStart ? '*' : ''} → ${item.due})${others.length ? ' · com ' + others.join(', ') : ''}`;
          const twoUp = others.length ? ' <span class="task-bar-shared" title="Também com ' + esc(others.join(', ')) + '">👥</span>' : '';
          inner = `<span class="${barCls}" style="background:${ganttColorForCard(item.card)}" data-id="${esc(item.card.trelloId)}" title="${esc(title)}">${sameAsPrev ? '' : esc(item.card.name) + twoUp}</span>`;
        }
        body += `<td class="${cls}">${inner}</td>`;
      });
      body += '</tr>';
    }
  });

  return `<thead>${weekRow}${dayRow}</thead><tbody>${body}</tbody>`;
}

// Página "Gantt Mecânicos" — chamada diretamente pelo render(P, now) dessa página (não faz
// parte do pipeline genérico de initPage(), tal como wirePedidosSearch/wireLabelAgeing).
function renderGanttContent(P, now) {
  document.body.classList.add('gantt-page');
  if (ganttWeeksToShow === null) ganttWeeksToShow = 4;
  if (ganttAnchorMonday === null) ganttAnchorMonday = ganttStartOfWeek(now);

  const contentEl = document.getElementById('content');
  if (!P.mechanicFields || !P.mechanicFields.length) {
    contentEl.innerHTML = `<div class="empty-state">Não encontrei nenhum dos campos personalizados "Mecânico 1" / "Mecânico 2" neste board (ou ainda não foi possível ir buscá-los). Confirma que os nomes no Trello começam por "Mecânico 1" e "Mecânico 2" (o ":" no fim, se existir, não é problema) — sem isso, este mapa não consegue ler nem gravar a atribuição por mecânico.</div>`;
    return;
  }

  const unassignedCount = (P.ganttCards || []).filter(c => !c.mechanics || !c.mechanics.length).length;
  const unassignedHtml = unassignedCount
    ? `<span class="unassigned-count">${unassignedCount}</span> cartõe${unassignedCount === 1 ? '' : 's'} sem mecânico atribuído <button class="link-btn" id="btnOpenUnassigned">Ver lista</button>`
    : `<span class="unassigned-empty">Sem cartões por atribuir de momento.</span>`;

  contentEl.innerHTML = `
    <section class="card">
      <h2>Mapa de Gantt — Mecânicos</h2>
      <p class="desc">Um mecânico por linha (com sub-linhas se tiver vários serviços em simultâneo); cada barra é um cartão do Trello, posicionado pelo Início/Prazo reais · cartões de A Decorrer Externo/Interno, Metalomecânica, Pedreiras e Planeamento Interno (Falta de Peças fica fora) · cor da barra = por nº de equipamento · um serviço pode ter até 2 mecânicos ao mesmo tempo (a mesma barra aparece nas 2 linhas, com o ícone 👥) · clicar numa barra abre "Mecânicos deste serviço", grava só nos campos "Mecânico 1"/"Mecânico 2", nada mais no cartão muda</p>
      <div class="gantt-controls">
        <label style="font-size:12px; color:var(--text-secondary);">Semanas visíveis:
          <select id="ganttWeeksSelect">
            <option value="3" ${ganttWeeksToShow === 3 ? 'selected' : ''}>3 semanas</option>
            <option value="4" ${ganttWeeksToShow === 4 ? 'selected' : ''}>4 semanas</option>
          </select>
        </label>
        <button id="ganttBtnToday">Ir para hoje</button>
        <button id="ganttBtnPrev">← Semana anterior</button>
        <button id="ganttBtnNext">Semana seguinte →</button>
      </div>
      <div class="unassigned-panel">
        <span class="title">Por atribuir</span>
        <span class="unassigned-summary">${unassignedHtml}</span>
      </div>
      <div class="gantt-scroll">
        <table class="gantt" id="ganttTable">${ganttTableHtml(P, now)}</table>
      </div>
      <p class="info-note" style="margin-top:14px;">As barras vêm do Início/Prazo reais de cada cartão (padrão listrado = falta data de Início real, tal como o "*" usado no resto do dashboard; um cartão sem Prazo aparece como um único dia, no Início). Mudar os mecânicos de um serviço muda só os campos "Mecânico 1"/"Mecânico 2" — datas, lista, etiquetas e tudo o resto do cartão ficam exatamente como estavam.</p>
    </section>`;

  document.getElementById('ganttWeeksSelect').addEventListener('change', e => { ganttWeeksToShow = parseInt(e.target.value, 10); renderGanttContent(P, now); });
  document.getElementById('ganttBtnToday').addEventListener('click', () => { ganttAnchorMonday = ganttStartOfWeek(now); renderGanttContent(P, now); });
  document.getElementById('ganttBtnPrev').addEventListener('click', () => { ganttAnchorMonday = ganttAddDays(ganttAnchorMonday, -7); renderGanttContent(P, now); });
  document.getElementById('ganttBtnNext').addEventListener('click', () => { ganttAnchorMonday = ganttAddDays(ganttAnchorMonday, 7); renderGanttContent(P, now); });
  const btnUnassigned = document.getElementById('btnOpenUnassigned');
  if (btnUnassigned) btnUnassigned.addEventListener('click', () => ganttOpenUnassignedPopover(P));
  document.getElementById('ganttTable').querySelectorAll('.task-bar').forEach(bar => {
    bar.addEventListener('click', () => ganttOpenCardMechanicsModal(bar.dataset.id, P));
  });
}

// ---------------------------------------------------------------
// "Com esta etiqueta há" (label ageing) — só usado na página Falta de Peças.
// O Trello não devolve "desde quando um cartão tem uma etiqueta" no fetch normal do
// board; para isso é preciso ir ao histórico de atividade de CADA cartão
// (GET /1/cards/{id}/actions?filter=addLabelToCard,removeLabelToCard), um pedido por
// cartão. Como esta página só lista cartões com a etiqueta "Falta de Peças" (um
// subconjunto pequeno do board, não todos os milhares de cartões), isto é viável — os
// pedidos correm com um limite de concorrência para não sobrecarregar a API do Trello.
// Resultado: para cada cartão, a data do "addLabelToCard" mais recente para essa
// etiqueta específica. Se o histórico não tiver esse evento (por exemplo, fora da
// janela de retenção de atividade do Trello), usa a data de criação do cartão como
// limite inferior aproximado, assinalado com "*" — o mesmo padrão já usado em "Dias a
// decorrer" quando falta a data de início real.
// ---------------------------------------------------------------
function labelAgeingCacheKey(labelId) { return `trello_label_age_v1_${labelId}`; }
function readLabelAgeingCache(labelId) {
  try {
    const raw = sessionStorage.getItem(labelAgeingCacheKey(labelId));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (Date.now() - obj.ts > CACHE_TTL_MS) return null;
    return obj.data;
  } catch (e) { return null; }
}
function writeLabelAgeingCache(labelId, data) {
  try { sessionStorage.setItem(labelAgeingCacheKey(labelId), JSON.stringify({ ts: Date.now(), data })); }
  catch (e) { /* ignore */ }
}
async function fetchLabelAgeing(cards, labelId, key, token) {
  const results = {};
  const CONCURRENCY = 4;
  let idx = 0;
  async function worker() {
    while (idx < cards.length) {
      const card = cards[idx++];
      try {
        const params = new URLSearchParams({ key, token, filter: 'addLabelToCard,removeLabelToCard', limit: '30' });
        const resp = await fetch(`https://api.trello.com/1/cards/${card.trelloId}/actions?${params.toString()}`);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const actions = await resp.json();
        // Trello devolve as ações mais recentes primeiro — a primeira que bate certo com
        // esta etiqueta é o estado mais recente (adicionada ou removida).
        const latest = actions.find(a => a.data && a.data.label && a.data.label.id === labelId);
        if (latest && latest.type === 'addLabelToCard') {
          results[card.trelloId] = { since: latest.date, approx: false };
        } else {
          results[card.trelloId] = { since: card.created, approx: true };
        }
      } catch (err) {
        console.error('falha ao ir buscar o histórico da etiqueta para', card.trelloId, err);
        results[card.trelloId] = { since: card.created, approx: true };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, cards.length) }, worker));
  return results;
}
function applyLabelAgeing(cells, results, now) {
  cells.forEach(td => {
    const r = results[td.dataset.trelloId];
    if (!r || !r.since) { td.textContent = '—'; td.dataset.sort = -1; return; }
    const days = Math.floor((now - new Date(r.since)) / 86400000);
    let cls = 'label-age-cell';
    if (days >= 60) cls += ' days-critical'; else if (days >= 30) cls += ' days-warning';
    td.className = cls;
    td.dataset.sort = days;
    td.innerHTML = `${days}d${r.approx ? '<span class="approx">*</span>' : ''}`;
  });
}
// Chamado pela própria página falta-de-pecas.html depois de render(). Não faz parte do
// pipeline genérico de initPage() porque só esta página tem a coluna "Com esta etiqueta há".
async function wireLabelAgeing(P, now) {
  const cells = document.querySelectorAll('td.label-age-cell');
  if (!cells.length) return;
  const statusEl = document.getElementById('ageingStatus');
  const { key, token } = getCreds();
  if (!key || !token) {
    if (statusEl) statusEl.textContent = 'Sem key/token configurados — não é possível calcular há quanto tempo cada cartão tem a etiqueta (os restantes dados vieram do JSON carregado manualmente).';
    return;
  }
  const targetLabel = (P.boardLabels || []).find(l => l.name === FALTA_DE_PECAS_LABEL);
  if (!targetLabel) { if (statusEl) statusEl.remove(); return; }

  const cached = readLabelAgeingCache(targetLabel.id);
  if (cached) {
    applyLabelAgeing(cells, cached, now);
    if (statusEl) statusEl.remove();
    return;
  }
  try {
    const results = await fetchLabelAgeing(P.faltaDePecas || [], targetLabel.id, key, token);
    writeLabelAgeingCache(targetLabel.id, results);
    applyLabelAgeing(document.querySelectorAll('td.label-age-cell'), results, now);
    if (statusEl) statusEl.remove();
    // ordena por "há mais tempo com a etiqueta" por omissão, assim que os dados chegam
    const table = document.querySelector('td.label-age-cell') ? document.querySelector('td.label-age-cell').closest('table') : null;
    const th = table ? Array.from(table.querySelectorAll('thead th')).find(h => h.textContent.trim().startsWith('Com esta etiqueta')) : null;
    if (th) { th.click(); th.click(); }
  } catch (err) {
    console.error(err);
    if (statusEl) { statusEl.textContent = 'Não foi possível calcular há quanto tempo cada cartão tem a etiqueta (falha ao consultar o histórico do Trello).'; }
  }
}

// ---------------------------------------------------------------
// "Novidades desde a última reunião" — usado nas páginas Reunião 17:00 (Oficina) e
// Reunião 08:30 (Logística/Externos/Planeamento Externo). Mesmo princípio do "Com esta
// etiqueta há" acima (histórico de atividade por cartão, GET /1/cards/{id}/actions), mas
// aqui o "desde quando" é um CORTE — por omissão, a hora da reunião anterior (17:00 ou
// 08:30, todos os dias, calculado só a partir do relógio, sem guardar estado nenhum), que
// o João pode ajustar manualmente em cada página (por exemplo, se saltar uma reunião).
// Sinais detetados por cartão, a partir das ações mais recentes de cada tipo:
//   - "Novo": entrou na lista atual desde o corte (createCard, ou updateCard que mude
//     idList), ou foi criado depois do corte, se checkListEntry estiver ligado para esse
//     grupo de cartões.
//   - "Prazo alterado": o campo Prazo (due) mudou desde o corte, se watchDue estiver
//     ligado.
//   - etiqueta observada (ex.: "Novas Avarias", "Logistica") foi ADICIONADA desde o
//     corte, se watchLabelId estiver definido para esse grupo.
// Cada grupo de cartões (ex.: cada oficina, ou cada secção da Reunião 08:30) pode ligar
// critérios diferentes — ver `opts` em cada chamada de wireMeetingChanges() nas páginas.
// Não tenta detetar "chegada de material" via histórico (precisaria de mais um pedido por
// cartão ao quadro Pedidos Peças) — em vez disso a Reunião 17:00 destaca, a partir dos
// dados já carregados, os cartões com material atualmente "Entregue".
// ---------------------------------------------------------------
function lastMeetingBefore(hour, minute, now) {
  const d = new Date(now);
  d.setHours(hour, minute, 0, 0);
  if (d.getTime() > now.getTime()) d.setDate(d.getDate() - 1);
  return d;
}
function toDatetimeLocalValue(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function meetingChangesCacheKey(pageKey, sinceIso) { return `trello_meeting_changes_v1_${pageKey}_${sinceIso}`; }
function readMeetingChangesCache(pageKey, sinceIso) {
  try {
    const raw = sessionStorage.getItem(meetingChangesCacheKey(pageKey, sinceIso));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (Date.now() - obj.ts > CACHE_TTL_MS) return null;
    return obj.data;
  } catch (e) { return null; }
}
function writeMeetingChangesCache(pageKey, sinceIso, data) {
  try { sessionStorage.setItem(meetingChangesCacheKey(pageKey, sinceIso), JSON.stringify({ ts: Date.now(), data })); }
  catch (e) { /* ignore */ }
}
function deriveChangeFlags(card, actions, sinceDate, opts) {
  opts = opts || {};
  const flags = [];
  const since = sinceDate.getTime();
  if (opts.checkListEntry) {
    const enterAction = actions.find(a => a.type === 'createCard'
      || (a.type === 'updateCard' && a.data && a.data.old && Object.prototype.hasOwnProperty.call(a.data.old, 'idList')));
    const enteredAt = enterAction ? enterAction.date : card.created;
    if (enteredAt && new Date(enteredAt).getTime() >= since) flags.push({ cls: 'change-new', label: 'Novo' });
  }
  if (opts.watchLabelId) {
    const labelAction = actions.find(a => (a.type === 'addLabelToCard' || a.type === 'removeLabelToCard')
      && a.data && a.data.label && a.data.label.id === opts.watchLabelId);
    if (labelAction && labelAction.type === 'addLabelToCard' && new Date(labelAction.date).getTime() >= since) {
      flags.push({ cls: 'change-label', label: opts.watchLabelText || 'Etiqueta nova' });
    }
  }
  if (opts.watchDue) {
    const dueAction = actions.find(a => a.type === 'updateCard' && a.data && a.data.old && Object.prototype.hasOwnProperty.call(a.data.old, 'due'));
    if (dueAction && new Date(dueAction.date).getTime() >= since) flags.push({ cls: 'change-due', label: 'Prazo alterado' });
  }
  return flags;
}
// `items`: [{ card, opts }] — um pedido de histórico por cartão (concorrência limitada,
// tal como fetchLabelAgeing), cada um usando os seus próprios critérios (opts).
async function fetchCardChangeInfo(items, sinceDate, key, token) {
  const results = {};
  const CONCURRENCY = 4;
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const { card, opts } = items[idx++];
      try {
        const params = new URLSearchParams({ key, token, filter: 'createCard,updateCard,addLabelToCard,removeLabelToCard', limit: '50' });
        const resp = await fetch(`https://api.trello.com/1/cards/${card.trelloId}/actions?${params.toString()}`);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const actions = await resp.json();
        results[card.trelloId] = { flags: deriveChangeFlags(card, actions, sinceDate, opts), error: false };
      } catch (err) {
        console.error('falha ao ir buscar novidades do cartão', card.trelloId, err);
        results[card.trelloId] = { flags: [], error: true };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return results;
}
function applyMeetingChanges(cells, changesByCardId) {
  cells.forEach(td => {
    const info = changesByCardId[td.dataset.trelloId];
    if (!info) return;
    if (info.error || !info.flags.length) { td.innerHTML = '<span class="chips-empty">—</span>'; td.dataset.sort = 0; return; }
    td.innerHTML = info.flags.map(f => `<span class="change-chip ${f.cls}">${esc(f.label)}</span>`).join('');
    td.dataset.sort = info.flags.length;
  });
}
// Corte manual escolhido pelo João em cada página de reunião, se o tiver mudado — sobrevive
// a re-renders (tal como ganttWeeksToShow/ganttAnchorMonday), mas não a um refresh da
// página (volta então ao cálculo automático pela hora).
const meetingCutoffOverride = {};
// HTML do seletor de corte (input datetime-local + botões) — cada página de reunião inclui
// isto no seu render(), com um id único (#changesStatus) para a mensagem de estado.
function meetingCutoffControl(pageKey, hour, minute, now) {
  const defaultCutoff = lastMeetingBefore(hour, minute, now);
  const current = meetingCutoffOverride[pageKey] || defaultCutoff;
  const overridden = !!meetingCutoffOverride[pageKey];
  return `<div class="meeting-cutoff">
    <label for="meetingCutoffInput-${pageKey}">A mostrar novidades desde</label>
    <input type="datetime-local" id="meetingCutoffInput-${pageKey}" value="${toDatetimeLocalValue(current)}">
    <button type="button" class="secondary" id="meetingCutoffApply-${pageKey}">Aplicar</button>
    ${overridden ? `<button type="button" class="secondary" id="meetingCutoffReset-${pageKey}">Repor automático (${esc(fmtDateTime(defaultCutoff))})</button>` : ''}
  </div>
  <p class="info-note" id="changesStatus" style="margin-top:4px;">A calcular novidades desde ${esc(fmtDateTime(current))}…</p>`;
}
// Liga os botões do seletor de corte — `rerender` é chamado para redesenhar a página depois
// de o corte mudar (a própria página volta a chamar wireMeetingChanges ao re-renderizar).
function wireMeetingCutoffControl(pageKey, rerender) {
  const input = document.getElementById(`meetingCutoffInput-${pageKey}`);
  const applyBtn = document.getElementById(`meetingCutoffApply-${pageKey}`);
  const resetBtn = document.getElementById(`meetingCutoffReset-${pageKey}`);
  if (applyBtn) applyBtn.addEventListener('click', () => {
    if (!input || !input.value) return;
    const d = new Date(input.value);
    if (isNaN(d.getTime())) return;
    meetingCutoffOverride[pageKey] = d;
    rerender();
  });
  if (resetBtn) resetBtn.addEventListener('click', () => {
    delete meetingCutoffOverride[pageKey];
    rerender();
  });
}
// Chamado pela própria página de reunião depois de render(). `sections`: array de
// { cards, opts } — ver deriveChangeFlags para as chaves possíveis de opts.
async function wireMeetingChanges(pageKey, hour, minute, sections, now) {
  const cells = document.querySelectorAll('td.changes-cell');
  const statusEl = document.getElementById('changesStatus');
  if (!cells.length) { if (statusEl) statusEl.remove(); return; }
  const { key, token } = getCreds();
  if (!key || !token) {
    if (statusEl) statusEl.textContent = 'Sem key/token configurados — não é possível calcular as novidades desde a última reunião.';
    return;
  }
  const sinceDate = meetingCutoffOverride[pageKey] || lastMeetingBefore(hour, minute, now);
  const sinceIso = sinceDate.toISOString();
  const items = sections.flatMap(sec => sec.cards.map(card => ({ card, opts: sec.opts })));
  if (!items.length) { if (statusEl) statusEl.remove(); return; }

  const cached = readMeetingChangesCache(pageKey, sinceIso);
  if (cached) {
    applyMeetingChanges(cells, cached);
    if (statusEl) statusEl.remove();
    return;
  }
  try {
    const results = await fetchCardChangeInfo(items, sinceDate, key, token);
    writeMeetingChangesCache(pageKey, sinceIso, results);
    applyMeetingChanges(document.querySelectorAll('td.changes-cell'), results);
    if (statusEl) statusEl.remove();
  } catch (err) {
    console.error(err);
    if (statusEl) statusEl.textContent = 'Não foi possível calcular as novidades (falha ao consultar o histórico do Trello).';
  }
}

// ---------------------------------------------------------------
// Fetch / cache / credentials / bootstrap — shared by every page
// ---------------------------------------------------------------
function setStatus(state, text) {
  const dot = document.getElementById('statusDot'), txt = document.getElementById('statusText');
  if (dot) dot.className = 'dot-live ' + (state || '');
  if (txt) txt.textContent = text;
}
function showEmptyState(msg) {
  const el = document.getElementById('content');
  if (el) el.innerHTML = `<div class="empty-state">${esc(msg)}</div>`;
}
function readCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (Date.now() - obj.ts > CACHE_TTL_MS) return null;
    return obj.data;
  } catch (e) { return null; }
}
function writeCache(data) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); }
  catch (e) { /* quota or private mode — ignore, just skip caching */ }
}

let renderCallback = null; // set by each page via initPage()

async function fetchAndRender(force) {
  const { key, token } = getCreds();
  if (!key || !token) { openCredsModal(); return; }
  if (!force) {
    const cached = readCache();
    if (cached) {
      const now = new Date();
      renderCallback(processBoard(cached, now), now);
      setStatus('ok', 'Dados em cache (< 3 min) — clica "Atualizar agora" para forçar');
      return;
    }
  }
  setStatus('', 'A atualizar…');
  try {
    const url = `https://api.trello.com/1/boards/${BOARD_ID}?fields=name,url&lists=all&list_fields=${LIST_FIELDS}&cards=all&card_fields=${CARD_FIELDS}&labels=all&label_fields=${BOARD_LABEL_FIELDS}&members=all&member_fields=${BOARD_MEMBER_FIELDS}&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
    // checklists vêm de um pedido à parte (endpoint dedicado do board, devolve TODOS os
    // checklists + itens de uma vez, com o idCard de cada um) — mais eficiente do que pedir
    // por cartão, e corre em paralelo com o pedido principal do board.
    const checklistsUrl = `https://api.trello.com/1/boards/${BOARD_ID}/checklists?fields=name,idCard,pos&checkItems=all&checkItem_fields=name,state,pos&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
    // Cruzamento com "Pedidos Peças" (ver constantes no topo do ficheiro): 3 pedidos extra,
    // todos em paralelo com os dois de cima. Cada um falha de forma isolada (try/catch
    // próprio) — se algum destes falhar (ex.: token sem acesso ao quadro Pedidos Peças, ou
    // o campo personalizado ainda não existir), o resto do dashboard continua a funcionar
    // normalmente, só sem a informação de estado de material.
    const customFieldDefsUrl = `https://api.trello.com/1/boards/${BOARD_ID}/customFields?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
    const cardCustomFieldItemsUrl = `https://api.trello.com/1/boards/${BOARD_ID}/cards?filter=all&fields=id&customFieldItems=true&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
    const pedidosBoardUrl = `https://api.trello.com/1/boards/${PEDIDOS_BOARD_ID}?fields=name,url&lists=all&list_fields=name,closed&cards=open&card_fields=${PEDIDOS_CARD_FIELDS}&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
    const [resp, checklistsResp, customFieldDefsResp, cardCustomFieldItemsResp, pedidosBoardResp] = await Promise.all([
      fetch(url), fetch(checklistsUrl), fetch(customFieldDefsUrl), fetch(cardCustomFieldItemsUrl), fetch(pedidosBoardUrl),
    ]);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    if (checklistsResp.ok) {
      data.checklists = await checklistsResp.json();
    } else {
      console.error('falha ao ir buscar checklists, HTTP', checklistsResp.status);
      data.checklists = [];
    }
    try {
      data.oficinaCustomFieldDefs = customFieldDefsResp.ok ? await customFieldDefsResp.json() : [];
    } catch (e) { console.error('falha ao ir buscar campos personalizados de OFICINA', e); data.oficinaCustomFieldDefs = []; }
    try {
      data.oficinaCardCustomFieldItems = cardCustomFieldItemsResp.ok ? await cardCustomFieldItemsResp.json() : [];
    } catch (e) { console.error('falha ao ir buscar valores dos campos personalizados de OFICINA', e); data.oficinaCardCustomFieldItems = []; }
    try {
      data.pedidosBoard = pedidosBoardResp.ok ? await pedidosBoardResp.json() : null;
    } catch (e) { console.error('falha ao ir buscar o quadro Pedidos Peças', e); data.pedidosBoard = null; }
    writeCache(data);
    const now = new Date();
    renderCallback(processBoard(data, now), now);
    setStatus('ok', 'Atualizado às ' + now.toLocaleString('pt-PT'));
  } catch (err) {
    console.error(err);
    setStatus('err', 'Falha ao ligar à API do Trello (' + err.message + ')');
    showEmptyState('Não foi possível ir buscar os dados diretamente (pode ser um bloqueio de CORS do browser, ou a key/token estarem inválidos). Podes tentar "Configurar chave/token" para verificar as credenciais, ou usar a alternativa de colar o JSON exportado manualmente nesse mesmo painel.');
  }
}

function openCredsModal() {
  const { key, token } = getCreds();
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <h3>Ligar ao Trello</h3>
        <p>A key e o token ficam guardados só neste browser (localStorage), partilhados entre todas as páginas deste site, nunca enviados para mais lado nenhum além da API do Trello. Obtém a key em <a href="https://trello.com/power-ups/admin/api-key" target="_blank" rel="noopener">trello.com/power-ups/admin/api-key</a>.</p>
        <p>Desde que o dashboard cruza informação com o quadro "Pedidos Peças", a mesma conta Trello à qual pertence este key/token precisa de ter acesso de leitura a esse quadro também (não só ao OFICINA) — caso contrário, essa parte fica simplesmente sem dados, sem afetar o resto.</p>
        <p><strong>Para poder editar cartões</strong> (Prazo, Início, Concluir, Etiquetas, Nome, Descrição, Checklist, mover de lista, Arquivar), o token precisa de permissão de escrita — gera-o com este link (substitui SUA_API_KEY pela key acima): <br>
        <code style="font-size:10px; word-break:break-all;">https://trello.com/1/authorize?expiration=30days&scope=read,write&response_type=token&key=SUA_API_KEY</code><br>
        Um token só de leitura (scope=read) continua a mostrar os dados, mas qualquer alteração falha.</p>
        <label>API Key</label>
        <input id="inpKey" type="text" value="${esc(key)}" placeholder="a tua API key">
        <label>Token</label>
        <input id="inpToken" type="text" value="${esc(token)}" placeholder="o teu token (com permissão de escrita)">
        <div class="row">
          <button class="primary" id="btnSaveCreds">Guardar e atualizar</button>
          <button id="btnCancelCreds">Cancelar</button>
        </div>
        <div class="hint">
          Se a ligação direta falhar (bloqueio de CORS do browser), cola aqui o JSON exportado manualmente:
          <textarea id="inpJson" placeholder="cola aqui o JSON do export, se necessário"></textarea>
          <div class="row"><button id="btnLoadJson">Carregar deste JSON</button></div>
        </div>
      </div>
    </div>`;
  document.getElementById('btnCancelCreds').onclick = () => { document.getElementById('modalRoot').innerHTML = ''; };
  document.getElementById('backdrop').addEventListener('click', e => { if (e.target.id === 'backdrop') document.getElementById('modalRoot').innerHTML = ''; });
  document.getElementById('btnSaveCreds').onclick = () => {
    const k = document.getElementById('inpKey').value.trim();
    const t = document.getElementById('inpToken').value.trim();
    setCreds(k, t);
    document.getElementById('modalRoot').innerHTML = '';
    fetchAndRender(true);
  };
  document.getElementById('btnLoadJson').onclick = () => {
    const txt = document.getElementById('inpJson').value.trim();
    if (!txt) return;
    try {
      const data = JSON.parse(txt);
      writeCache(data);
      const now = new Date();
      renderCallback(processBoard(data, now), now);
      setStatus('ok', 'Carregado manualmente às ' + now.toLocaleString('pt-PT'));
      document.getElementById('modalRoot').innerHTML = '';
    } catch (err) {
      alert('JSON inválido: ' + err.message);
    }
  };
}

// Every page calls this once, passing its own render(P, now) function.
function initPage(activeKey, render) {
  document.getElementById('app').innerHTML = pageChrome(activeKey);
  renderCallback = (P, now) => {
    render(P, now);
    const contentEl = document.getElementById('content');
    wireSorting(contentEl);
    wireDueEditing(contentEl);
    wireStartEditing(contentEl);
    wireLabelEditing(contentEl, P.boardLabels || []);
    wireCardEditing(contentEl, P);
  };
  document.getElementById('btnUpdate').addEventListener('click', () => fetchAndRender(true));
  document.getElementById('btnCreds').addEventListener('click', openCredsModal);

  const initial = getCreds();
  if (initial.key && initial.token) {
    fetchAndRender(false);
  } else {
    setStatus('', 'Por configurar');
    showEmptyState('Ainda sem dados. Clica em "Configurar chave/token" para ligar ao teu board do Trello.');
  }
}
