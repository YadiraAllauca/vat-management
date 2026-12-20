import {
  alertsFor,
  daysBetween,
  deadlines,
  longDate,
  noticeChoices,
  type Deadline,
  type TaxProfile,
} from "./deadlines.ts";

type Html = { icon: (name: string) => string; escape: (value: string) => string };

const SHORT_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Today in the user's own time zone, as YYYY-MM-DD.
export function todayISO(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Deadlines from last month on, so one missed last week is still listed.
export function upcoming(profile: TaxProfile, cedula: string, today = todayISO(), months = 14) {
  const [y, m] = today.split("-").map(Number);
  const from = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  return deadlines(profile, cedula, from, months);
}

export const dueAlerts = (profile: TaxProfile, cedula: string, filed: string[], today = todayISO()) =>
  alertsFor(upcoming(profile, cedula, today), today, filed, profile.notice);

function when(left: number) {
  if (left < 0) return `venció hace ${-left} ${left === -1 ? "día" : "días"}`;
  if (left === 0) return "vence hoy";
  if (left === 1) return "vence mañana";
  return `vence en ${left} días`;
}
const tone = (left: number) => (left < 0 ? "late" : left <= 2 ? "near" : "soon");

function leaf(date: string, size = "") {
  const [, m, d] = date.split("-").map(Number);
  return `<span class="date-leaf ${size}"><b>${d}</b><small>${SHORT_MONTHS[m - 1]}</small></span>`;
}

// The popup shown on opening Lila when something is due soon.
export function alertsDialog({ icon, escape }: Html, due: Deadline[], today = todayISO()) {
  return `<span class="dialog-icon">${icon("calendar")}</span><h2>${due.length === 1 ? "Tienes un plazo del SRI cerca" : `Tienes ${due.length} plazos del SRI cerca`}</h2><ul class="alert-list">${due
    .map((d) => {
      const left = daysBetween(today, d.due);
      return `<li class="tone-${tone(left)}">${leaf(d.due, "small")}<span class="alert-text"><strong>${escape(d.title)}</strong><span>${when(left)} · ${longDate(d.due)}</span></span><button class="deadline-done" data-filed="${escape(d.key)}">${icon("check")} Ya lo declaré</button></li>`;
    })
    .join("")}</ul><div class="dialog-actions"><button class="button primary" id="alerts-ok">Entendido</button></div>`;
}

// How the user files: two rows of the profile list.
export function taxControls(profile: TaxProfile) {
  return `<form id="tax-profile" class="row-group"><div class="setting-row"><span class="row-label"><strong id="iva-label">Declaración de IVA</strong></span><div class="segmented" role="radiogroup" aria-labelledby="iva-label">${(["mensual", "semestral"] as const)
    .map(
      (v) =>
        `<label><input type="radio" name="iva" value="${v}" ${profile.iva === v ? "checked" : ""}><span>${v === "mensual" ? "Mensual" : "Semestral"}</span></label>`,
    )
    .join("")}</div></div><label class="setting-row switch-row"><span class="row-label"><strong>RIMPE Emprendedor</strong><small>La renta se declara en mayo</small></span><input type="checkbox" name="rimpe" role="switch" ${profile.rimpe ? "checked" : ""}><span class="switch" aria-hidden="true"></span></label><div class="setting-row"><label class="row-label" for="notice"><strong>Avisarme</strong><small>Al abrir Lila, antes de cada plazo</small></label><select id="notice" name="notice" class="row-select">${noticeChoices
    .map((n) => `<option value="${n}" ${profile.notice === n ? "selected" : ""}>${n} días antes</option>`)
    .join("")}</select></div></form>`;
}

// The next deadline first, with its date leaf, then the three after it.
export function deadlinesPanel(
  { icon, escape }: Html,
  profile: TaxProfile,
  cedula: string | undefined,
  filed: string[],
  today = todayISO(),
) {
  const head = `<h2 class="block-title">Plazos del SRI</h2>`;
  if (!cedula)
    return `<section class="settings-block">${head}<div class="settings-list"><div class="setting-row row-empty">Guarda tu cédula para ver tus plazos.</div></div></section>`;
  // Coming deadlines, filed or not, plus any missed this past week and still
  // pending. The first pending one leads, with its date leaf.
  const list = upcoming(profile, cedula, today)
    .filter((d) => {
      const left = daysBetween(today, d.due);
      return left >= 0 || (left >= -7 && !filed.includes(d.key));
    })
    .slice(0, 4);
  const lead = list.find((d) => !filed.includes(d.key))?.key;
  const toggle = (d: Deadline, done: boolean) =>
    done
      ? `<button class="filed-on" data-toggle-filed="${escape(d.key)}" title="Marcar como pendiente" aria-label="${escape(d.title)}: declarado. Marcar como pendiente">${icon("check")} Declarado</button>`
      : `<button class="deadline-done" data-toggle-filed="${escape(d.key)}" aria-label="Marcar ${escape(d.title)} como declarado">${icon("check")} Ya lo declaré</button>`;
  return `<section class="settings-block">${head}<ol class="settings-list deadline-list">${list
    .map((d) => {
      const left = daysBetween(today, d.due);
      const done = filed.includes(d.key);
      const [, m, day] = d.due.split("-").map(Number);
      return d.key === lead
        ? `<li class="setting-row deadline-next tone-${tone(left)}">${leaf(d.due)}<span class="row-label"><strong>${escape(d.title)}</strong><small>${longDate(d.due)}</small></span><span class="due-pill">${when(left)}</span>${toggle(d, done)}</li>`
        : `<li class="setting-row ${done ? "is-filed" : ""}"><span class="deadline-date">${day} ${SHORT_MONTHS[m - 1]}</span><span class="row-label"><strong>${escape(d.title)}</strong></span>${done ? "" : `<span class="deadline-left">${left < 0 ? when(left) : `en ${left} días`}</span>`}${toggle(d, done)}</li>`;
    })
    .join("")}</ol></section>`;
}

// Browser notifications, through the extension: they arrive without opening Lila.
export function extensionSection({ icon }: Html, installed: boolean) {
  return `<section class="settings-block"><h2 class="block-title">Notificaciones del navegador</h2><div class="settings-list"><div class="setting-row"><span class="row-label"><strong>Extensión de Lila</strong><small>${installed ? "Te avisa al abrir Chrome, aunque no entres a Lila" : "Para Chrome, Edge o Brave"}</small></span>${
    installed
      ? `<span class="status-on">${icon("check")} Activa</span>`
      : `<a class="button secondary" id="get-extension" href="/lila-extension.zip" download>${icon("download")} Descargar</a>`
  }</div></div></section>`;
}

export function extensionSteps({ icon }: Html) {
  return `<span class="dialog-icon">${icon("download")}</span><h2>Instala la extensión</h2><ol class="install-steps"><li>Descomprime <b>lila-extension.zip</b>.</li><li>Abre <code>chrome://extensions</code> <button type="button" class="link-button" id="copy-extensions-url">copiar</button>, activa <b>Modo de desarrollador</b> y pulsa <b>Cargar descomprimida</b>.</li><li>Elige la carpeta <b>lila-extension</b> y recarga esta página.</li></ol><div class="dialog-actions"><button class="button primary" id="steps-ok">Listo</button></div>`;
}
