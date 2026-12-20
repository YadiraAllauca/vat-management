import "./style.css";
import {
  categories,
  categoryLabel,
  amountToCents,
  keyFor,
  monthTotals,
  overrideKey,
  type Overrides,
  parseReport,
  parseBackupData,
  pendingRecurring,
  type RecurringExpense,
  totals,
  uniqueRecords,
  yearOf,
  type Invoice,
} from "./domain.ts";
import {
  allInvoices,
  saveInvoices,
  deleteInvoice,
  deleteMonth,
  allRecurring,
  readOverrides,
  readSetting,
  saveOverrides,
  writeSetting,
} from "./db.ts";
import {
  renderRecurringPage,
  applyRecurring,
  type RecurringUI,
} from "./recurring.ts";
import { renderSummaryPage, currentYear } from "./summary.ts";
import { asProfile, type TaxProfile } from "./deadlines.ts";
import {
  alertsDialog,
  deadlinesPanel,
  dueAlerts,
  extensionSection,
  extensionSteps,
  taxControls,
} from "./reminders.ts";

const paths: Record<string, string> = {
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  dots: '<path d="M12 5h.01M12 12h.01M12 19h.01"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 7h6M9 11h6M9 15h3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  shield:
    '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/><path d="m8 12 3 3 5-6"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14z"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  heart:
    '<path d="M20 5c-3-3-7-1-8 2-1-3-5-5-8-2-4 4 1 10 8 15 7-5 12-11 8-15z"/>',
  chart: '<path d="M4 3v18h17M8 16v-5M13 16V6M18 16v-8"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  home: '<path d="m3.5 11 8.5-7.5 8.5 7.5"/><path d="M6 9.5V20h12V9.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  settings:
    '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.3"/><circle cx="10" cy="17" r="2.3"/>',
};
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.receipt}</svg>`;
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
const nowMonth = () =>
  `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
const monthName = (month: string) =>
  new Intl.DateTimeFormat("es", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T12:00:00Z`));
const shiftMonth = (value: string, delta: number) => {
  const [y, m] = value.split("-").map(Number);
  const moved = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${moved.getUTCFullYear()}-${String(moved.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthAlone = (month: string) =>
  new Intl.DateTimeFormat("es", { month: "long", timeZone: "UTC" }).format(
    new Date(`${month}-01T12:00:00Z`),
  );
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const statLabels = [
  "Aplicable IVA",
  "Actividades sin IVA",
  "Gastos personales",
];
const statIcons = ["receipt", "chart", "heart"];
const statHints = ["Base sin impuestos", "Total registrado", "Importe total"];
const registros = (n: number) => `${n} ${n === 1 ? "registro" : "registros"}`;
let records: Invoice[] = [];
let templates: RecurringExpense[] = [];
// Totals written by hand, by month and category. They stand in for the
// sum of the records, so a month without any can still carry a total.
let overrides: Overrides = {};
let month = nowMonth();
// Year folders stay as the user leaves them; opening a month opens its year.
const openYears = new Set<string>([yearOf(nowMonth())]);
function selectMonth(value: string) {
  month = value;
  openYears.add(yearOf(value));
}
let category = "all";
let query = "";
let page = 1;
// How many invoices one page of the records table shows.
const PAGE_SIZE = 20;
let view: "records" | "backup" | "recurring" | "summary" = "records";
let year = currentYear();
let pending: Invoice[] = [];
let pendingOverrides: Overrides = {};
let busy = false;
const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `<div class="shell"><aside class="sidebar"><a class="brand" href="/" aria-label="Lila, inicio"><span class="brand-mark">l<span>•</span></span><span>lila<span class="brand-sub">TUS CUENTAS, EN CALMA</span></span></a><button class="nav-item" id="home-nav">${icon("home")} Inicio</button><button class="nav-item" id="summary-nav">${icon("chart")} Resumen anual</button><div class="months-heading"><span>CARPETAS MENSUALES</span></div><nav id="months" aria-label="Carpetas mensuales"></nav><button class="nav-item add-month" id="add-month">${icon("plus")} Abrir un mes</button><div class="nav-bottom"><button class="nav-item" id="recurring-nav">${icon("settings")} Configuración</button><button class="nav-item" id="backup-nav">${icon("shield")} Copias de seguridad</button></div></aside><main><header class="topbar"><div class="breadcrumb">Mi espacio <span>/</span> <strong id="crumb">Mis facturas</strong></div><span class="device-status"><i></i> Guardado en este dispositivo</span></header><div id="setup-banner" class="setup-banner" hidden>${icon("info")}<p><strong>Falta tu cédula.</strong> Sin ella, Lila no puede saber qué facturas van como gasto personal y cuáles aplican IVA.</p><button class="button secondary" id="setup-go">Configurarla ahora</button></div><div id="content"></div><footer class="main-footer"><span>Hecho para que tus cuentas sean más simples.</span><span>Lila <span class="footer-dot">✦</span> Tu espacio de claridad</span></footer></main></div><div id="dropzone" class="dropzone" aria-hidden="true"><div class="dropzone-card">${icon("upload")}<strong>Suelta tu archivo aquí</strong><span>.txt informe del SRI · .json copia de seguridad</span></div></div><div id="month-menu" role="menu" hidden></div><dialog id="modal"></dialog><div id="toast" role="status" aria-live="polite"></div><input type="file" id="report-file" accept=".txt,text/plain" hidden><input type="file" id="backup-file" accept=".json,application/json" hidden>`;
const content = document.querySelector<HTMLDivElement>("#content")!;
const modal = document.querySelector<HTMLDialogElement>("#modal")!;
function toast(message: string, error = false) {
  const node = document.querySelector<HTMLDivElement>("#toast")!;
  node.textContent = message;
  node.className = `visible ${error ? "error" : ""}`;
  setTimeout(() => (node.className = ""), 6000);
}
function showModal(html: string) {
  modal.innerHTML = `<button class="modal-close icon-button" aria-label="Cerrar">${icon("x")}</button>${html}`;
  modal.querySelector("button")!.addEventListener("click", () => {
    if (!busy) modal.close();
  });
  const heading = modal.querySelector("h2");
  if (heading) {
    heading.id = "dialog-title";
    modal.setAttribute("aria-labelledby", "dialog-title");
  }
  modal.showModal();
  modal.querySelector<HTMLInputElement>("input")?.focus();
}
function recurringUI(): RecurringUI {
  return {
    content,
    modal,
    showModal,
    icon,
    escape,
    money,
    toast,
    isBusy: () => busy,
    setBusy: (value) => {
      busy = value;
    },
    refresh: async () => {
      [records, templates] = await Promise.all([allInvoices(), allRecurring()]);
      render();
    },
  };
}
function summaryUI() {
  return {
    content,
    icon,
    money,
    titleCase,
    onYear: (value: string) => {
      year = value;
      render();
    },
  };
}
function render() {
  closeMonthMenu();
  const banner = document.querySelector<HTMLElement>("#setup-banner")!;
  banner.hidden = Boolean(identity?.cedula) || view === "recurring";
  const months = [
    ...new Set([
      ...records.map((r) => r.month),
      ...Object.keys(overrides).map((key) => key.split("|")[0]),
    ]),
  ]
    .sort()
    .reverse();
  const years = [...new Set(months.map(yearOf))];
  document.querySelector("#months")!.innerHTML = years
    .map((y) => {
      const open = openYears.has(y);
      return `<div class="year-group"><button class="year-item ${y === yearOf(month) && view === "records" ? "current" : ""}" data-year="${y}" aria-expanded="${open}">${icon("chevron")}<span>${y}</span><span class="count">${records.filter((r) => yearOf(r.month) === y).length}</span></button><div class="year-months" ${open ? "" : "hidden"}>${months
        .filter((m) => yearOf(m) === y)
        .sort()
        .map(
          (m) =>
            `<div class="month-row ${m === month && view === "records" ? "selected" : ""}"><button class="month-item" data-month="${m}">${icon("folder")}<span>${titleCase(monthAlone(m))}</span></button><span class="count">${records.filter((r) => r.month === m).length}</span><button class="icon-button month-dots" data-menu="${m}" aria-haspopup="true" aria-expanded="false" aria-label="Opciones de ${escape(titleCase(monthName(m)))}">${icon("dots")}</button></div>`,
        )
        .join("")}</div></div>`;
    })
    .join("");
  document
    .querySelector("#home-nav")!
    .classList.toggle("active", view === "records" && month === nowMonth());
  document
    .querySelector("#backup-nav")!
    .classList.toggle("active", view === "backup");
  document
    .querySelector("#summary-nav")!
    .classList.toggle("active", view === "summary");
  document
    .querySelector("#recurring-nav")!
    .classList.toggle("active", view === "recurring");
  document.querySelector("#crumb")!.textContent = {
    records: "Mis facturas",
    backup: "Copias de seguridad",
    recurring: "Configuración",
    summary: "Resumen anual",
  }[view];
  if (view === "summary")
    return renderSummaryPage(summaryUI(), records, year, overrides);
  if (view === "recurring") {
    return renderRecurringPage(recurringUI(), templates, identity, {
      profile: taxControls(taxProfile),
      deadlines:
        deadlinesPanel({ icon, escape }, taxProfile, identity?.cedula, filed) +
        extensionSection(
          { icon, escape },
          document.documentElement.dataset.lilaExtension === "on",
        ),
    });
  }
  if (view === "backup") return renderBackup();
  const current = records.filter((r) => r.month === month);
  const period = monthTotals(records, month, overrides);
  const monthTotal = current.reduce((sum, r) => sum + r.cents, 0);
  const pendingTemplates = pendingRecurring(templates, records, month);
  content.innerHTML = `<section class="month-banner month-header"><div class="month-title"><button class="calendar-icon" id="change-month" title="Elegir un mes" aria-label="Elegir un mes">${icon("calendar")}</button><h1>${titleCase(monthName(month))}</h1></div><nav class="month-steps" aria-label="Navegar entre meses"><button class="button secondary" id="month-prev" aria-label="Ir a ${escape(monthName(shiftMonth(month, -1)))}"><span class="step-arrow">${icon("chevron")}</span>${titleCase(monthAlone(shiftMonth(month, -1)))}</button><button class="button secondary" id="month-next" aria-label="Ir a ${escape(monthName(shiftMonth(month, 1)))}">${titleCase(monthAlone(shiftMonth(month, 1)))}${icon("chevron")}</button></nav><div class="heading-actions"><button class="button secondary" id="import">${icon("upload")} Importar informe</button><button class="button primary" id="new">${icon("plus")} Nuevo registro</button></div></section><section class="stats" aria-label="Totales del mes">${categories.map((c, i) => `<article class="stat stat-${i} ${period.edited.includes(c) ? "stat-edited" : ""}"><div class="stat-top"><span class="stat-title"><strong>${statLabels[i]}</strong><small>${statHints[i]}</small></span><span class="stat-tools"><button type="button" class="icon-button stat-edit" data-edit-total="${c}" title="Editar total" aria-label="Editar el total de ${statLabels[i]} en ${escape(monthName(month))}">${icon("edit")}</button><span class="stat-icon">${icon(statIcons[i])}</span></span></div><strong>${money(period.totals[c])}</strong><div class="stat-bottom"><span>${period.edited.includes(c) ? `Total editado${current.filter((r) => r.category === c).length ? ` · ${registros(current.filter((r) => r.category === c).length)}` : ""}` : `${registros(current.filter((r) => r.category === c).length)}`}</span></div></article>`).join("")}</section><section class="records-panel" data-drop="report"><div class="panel-heading"><div><h2>Registros del mes <span class="pill">${current.length}</span></h2></div><div class="month-total"><span>Total registrado</span><strong>${money(monthTotal)}</strong></div></div>${pendingTemplates.length ? `<div class="pending-recurring"><span class="pending-icon">${icon("receipt")}</span><strong>${pendingTemplates.length === 1 ? "1 recurrente por añadir" : `${pendingTemplates.length} recurrentes por añadir`}</strong><span class="pending-list">${pendingTemplates.map((t) => `<span class="pending-chip"><i class="chip-dot chip-dot-${categories.indexOf(t.category)}"></i>${escape(t.name)} <b>${money(t.cents)}</b></span>`).join("")}</span><button class="pending-add" id="apply-recurring">${icon("plus")} Añadir al mes</button></div>` : ""}<div class="table-toolbar"><div class="tabs" role="group" aria-label="Filtrar por categoría">${["all", ...categories].map((c, i) => `<button class="tab ${category === c ? "chosen" : ""}" data-category="${c}">${["Todos", "Aplicable IVA", "Sin IVA", "Personales"][i]}</button>`).join("")}</div><label class="search">${icon("search")}<input id="search" placeholder="Buscar factura o detalle…" aria-label="Buscar factura o detalle" value="${escape(query)}"></label></div><div id="table-content"></div></section>`;
  renderTable();
  document.querySelector("#apply-recurring")?.addEventListener("click", () => {
    void applyRecurring(recurringUI(), month, monthName(month));
  });
  document.querySelector("#new")!.addEventListener("click", () => editRecord());
  document
    .querySelector("#import")!
    .addEventListener("click", () =>
      document.querySelector<HTMLInputElement>("#report-file")!.click(),
    );
  document
    .querySelector("#change-month")!
    .addEventListener("click", openMonthDialog);
  for (const [id, delta] of [
    ["#month-prev", -1],
    ["#month-next", 1],
  ] as const)
    document.querySelector(id)!.addEventListener("click", () => {
      selectMonth(shiftMonth(month, delta));
      page = 1;
      render();
      document.querySelector<HTMLElement>(id)?.focus();
    });
  document.querySelector("#search")!.addEventListener("input", (e) => {
    query = (e.target as HTMLInputElement).value;
    page = 1;
    renderTable();
  });
  document.querySelectorAll<HTMLElement>("[data-category]").forEach((b) =>
    b.addEventListener("click", () => {
      category = b.dataset.category!;
      page = 1;
      render();
    }),
  );
  document.querySelectorAll<HTMLElement>("[data-edit-total]").forEach((b) =>
    b.addEventListener("click", () =>
      editTotal(b.dataset.editTotal as Invoice["category"]),
    ),
  );
}
async function storeOverrides(next: Overrides, message: string) {
  if (busy) return;
  busy = true;
  try {
    await saveOverrides(next);
    overrides = next;
    modal.close();
    render();
    toast(message);
  } catch (e) {
    modal.querySelector(".form-error")!.textContent = readableError(e);
  } finally {
    busy = false;
  }
}
// Writing a total by hand replaces the sum of that month's records for one
// category. It works the same whether the month has records or not.
function editTotal(target: Invoice["category"]) {
  const index = categories.indexOf(target);
  const key = overrideKey(month, target);
  const recorded = totals(records.filter((r) => r.month === month))[target];
  const manual = overrides[key];
  showModal(
    `<span class="dialog-icon">${icon(statIcons[index])}</span><h2>Editar total de ${statLabels[index]}</h2><p class="dialog-description">${escape(titleCase(monthName(month)))}</p><form id="total-form"><label>Total (USD)<input name="amount" type="text" inputmode="decimal" required placeholder="0.00" value="${((manual ?? recorded) / 100).toFixed(2)}"></label><div class="field-hint">${recordedHint(recorded)} Este total la reemplaza.</div><p class="form-error" role="alert"></p><div class="dialog-actions">${manual === undefined ? "" : `<button type="button" class="button secondary" id="clear-total">Volver al calculado</button>`}<button type="button" class="button secondary" id="cancel">Cancelar</button><button class="button primary" type="submit">${icon("check")} Guardar total</button></div></form>`,
  );
  document
    .querySelector("#cancel")!
    .addEventListener("click", () => modal.close());
  document.querySelector("#clear-total")?.addEventListener("click", () => {
    const { [key]: _removed, ...rest } = overrides;
    void storeOverrides(
      rest,
      "Total restaurado. Vuelve a sumar tus registros.",
    );
  });
  document.querySelector<HTMLFormElement>("#total-form")!.onsubmit = (e) => {
    e.preventDefault();
    try {
      const cents = amountToCents(
        String(new FormData(e.currentTarget as HTMLFormElement).get("amount")),
      );
      void storeOverrides(
        { ...overrides, [key]: cents },
        `Total de ${statLabels[index]} guardado para ${monthName(month)}.`,
      );
    } catch (err) {
      modal.querySelector(".form-error")!.textContent = readableError(err);
    }
  };
}
const recordedHint = (recorded: number) =>
  recorded
    ? `Los registros de este mes suman ${money(recorded)}.`
    : "Este mes no tiene registros en esta categoría.";
function renderTable() {
  const filtered = records
    .filter(
      (r) =>
        r.month === month &&
        (category === "all" || r.category === category) &&
        `${r.number} ${r.detail}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  page = Math.min(page, pages);
  document.querySelector("#table-content")!.innerHTML = filtered.length
    ? `<div class="table-scroll records-scroll"><table class="records-table"><thead><tr><th>N.º DE FACTURA</th><th>DETALLE</th><th>CATEGORÍA</th><th class="amount">TOTAL</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody>${filtered
        .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
        .map(
          (r) =>
            `<tr><td><div class="invoice-number"><span class="row-icon">${icon("receipt")}</span><span>${escape(r.number)}<small>${titleCase(monthName(r.month))}</small></span></div></td><td class="detail-cell">${escape(r.detail || "Sin detalle")}</td><td><span class="badge badge-${categories.indexOf(r.category)}"><i></i>${categoryLabel(r.category)}</span></td><td class="amount row-amount">${money(r.cents)}</td><td><div class="row-actions"><button class="icon-button" data-edit="${escape(r.id)}" aria-label="Editar factura ${escape(r.number)}">${icon("edit")}</button><button class="icon-button delete" data-delete="${escape(r.id)}" aria-label="Eliminar factura ${escape(r.number)}">${icon("trash")}</button></div></td></tr>`,
        )
        .join(
          "",
        )}</tbody></table></div><div class="pagination"><span>Mostrando ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)} de ${filtered.length} registros</span><div><button class="button small secondary" id="prev" ${page === 1 ? "disabled" : ""}>Anterior</button><span>${page} / ${pages}</span><button class="button small secondary" id="next" ${page === pages ? "disabled" : ""}>Siguiente</button></div></div>`
    : `<div class="empty"><span class="empty-icon">${icon(query || category !== "all" ? "search" : "receipt")}</span><h3>${query || category !== "all" ? "Sin resultados por aquí" : "Un mes listo para organizar"}</h3>${query || category !== "all" ? "<p>Prueba otra búsqueda o cambia la categoría.</p>" : ""}</div>`;
  document.querySelector("#prev")?.addEventListener("click", () => {
    page--;
    renderTable();
  });
  document.querySelector("#next")?.addEventListener("click", () => {
    page++;
    renderTable();
  });
  document
    .querySelectorAll<HTMLElement>("[data-edit]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          editRecord(records.find((r) => r.id === b.dataset.edit))),
    );
  document
    .querySelectorAll<HTMLElement>("[data-delete]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          confirmDelete(records.find((r) => r.id === b.dataset.delete)!)),
    );
}
function editRecord(record?: Invoice) {
  showModal(
    `<span class="dialog-icon">${icon("receipt")}</span><h2>${record ? "Editar registro" : "Un nuevo registro"}</h2><form id="record-form"><label>Número de factura<input name="number" required maxlength="100" placeholder="001-001-000000001" value="${escape(record?.number ?? "")}"></label><div class="form-row"><label>Mes de emisión<input type="month" name="month" required value="${record?.month ?? month}"></label><label>Total (USD)<input name="amount" type="text" inputmode="decimal" required placeholder="0.00" value="${record ? (record.cents / 100).toFixed(2) : ""}"></label></div><label>Categoría<select name="category">${categories.map((c) => `<option value="${c}" ${record?.category === c ? "selected" : ""}>${categoryLabel(c)}</option>`).join("")}</select></label><div class="field-hint">En Aplicable IVA, ingresa el valor sin impuestos.</div><label>Detalle<textarea name="detail" rows="3" maxlength="2000" placeholder="Proveedor o descripción del gasto">${escape(record?.detail ?? "")}</textarea></label><p class="form-error" role="alert"></p><div class="dialog-actions"><button type="button" class="button secondary" id="cancel">Cancelar</button><button class="button primary" type="submit">${icon("check")} Guardar registro</button></div></form>`,
  );
  document
    .querySelector("#cancel")!
    .addEventListener("click", () => modal.close());
  document.querySelector<HTMLFormElement>("#record-form")!.onsubmit = async (
    e,
  ) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget as HTMLFormElement);
    try {
      const number = String(form.get("number")).trim();
      if (!keyFor(number))
        throw new Error("Ingresa un número de factura válido.");
      const emission = String(form.get("month"));
      if (
        records.some(
          (r) =>
            r.id !== record?.id &&
            r.month === emission &&
            keyFor(r.number) === keyFor(number),
        )
      )
        throw new Error(
          "Este número de factura ya está registrado en ese mes.",
        );
      const entry: Invoice = {
        id: record?.id ?? crypto.randomUUID(),
        number,
        month: emission,
        category: String(form.get("category")) as Invoice["category"],
        detail: String(form.get("detail")).trim(),
        cents: amountToCents(String(form.get("amount"))),
        createdAt: record?.createdAt ?? new Date().toISOString(),
        ...(record?.recurringId ? { recurringId: record.recurringId } : {}),
        ...(record?.recipient ? { recipient: record.recipient } : {}),
      };
      busy = true;
      await saveInvoices([entry]);
      records = await allInvoices();
      selectMonth(entry.month);
      modal.close();
      render();
      toast("Registro guardado. Tus totales están actualizados.");
    } catch (err) {
      modal.querySelector(".form-error")!.textContent = readableError(err);
    } finally {
      busy = false;
    }
  };
}
function openMonthDialog() {
  let shown = Number(yearOf(month));
  const openFolder = (value: string) => {
    selectMonth(value);
    view = "records";
    page = 1;
    modal.close();
    render();
  };
  showModal(
    `<span class="dialog-icon">${icon("calendar")}</span><h2>Abrir un mes</h2><div class="picker-head"><button type="button" class="icon-button flip" id="prev-year" aria-label="Año anterior">${icon("chevron")}</button><strong id="picker-year" aria-live="polite">${shown}</strong><button type="button" class="icon-button" id="next-year" aria-label="Año siguiente">${icon("chevron")}</button></div><div class="month-grid" id="month-grid"></div><button type="button" class="button secondary" id="this-month">${icon("calendar")} Ir al mes actual</button>`,
  );
  const grid = modal.querySelector<HTMLDivElement>("#month-grid")!;
  const draw = () => {
    modal.querySelector("#picker-year")!.textContent = String(shown);
    grid.innerHTML = Array.from({ length: 12 }, (_, i) => {
      const value = `${shown}-${String(i + 1).padStart(2, "0")}`;
      const count = records.filter((r) => r.month === value).length;
      return `<button type="button" class="month-option ${value === month ? "chosen" : ""}" data-jump="${value}" ${value === month ? 'aria-current="true"' : ""}>${titleCase(monthAlone(value))}<small>${count ? `${count} ${count === 1 ? "factura" : "facturas"}` : "Vacío"}</small></button>`;
    }).join("");
  };
  const step = (delta: number) => {
    shown = Math.min(9999, Math.max(1970, shown + delta));
    draw();
  };
  grid.addEventListener("click", (e) => {
    const option = (e.target as HTMLElement).closest<HTMLElement>("[data-jump]");
    if (option) openFolder(option.dataset.jump!);
  });
  modal.querySelector("#prev-year")!.addEventListener("click", () => step(-1));
  modal.querySelector("#next-year")!.addEventListener("click", () => step(1));
  modal
    .querySelector("#this-month")!
    .addEventListener("click", () => openFolder(nowMonth()));
  draw();
}
function readableError(err: unknown) {
  return err instanceof DOMException && err.name === "ConstraintError"
    ? "La factura o el recurrente ya existe en ese mes. Actualiza la página para ver los últimos datos."
    : err instanceof Error
      ? err.message
      : "No se pudo completar la operación.";
}
function confirmDelete(r: Invoice) {
  showModal(
    `<span class="dialog-icon">${icon("trash")}</span><h2>¿Eliminar esta factura?</h2><p class="dialog-description">Se eliminará ${escape(r.number)} por ${money(r.cents)} y se actualizarán los totales del mes.</p><p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" id="cancel">Conservar</button><button class="button danger" id="confirm-delete">Eliminar factura</button></div>`,
  );
  document
    .querySelector("#cancel")!
    .addEventListener("click", () => modal.close());
  document
    .querySelector("#confirm-delete")!
    .addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      try {
        await deleteInvoice(r.id);
        records = await allInvoices();
        modal.close();
        render();
        toast("Factura eliminada.");
      } catch (e) {
        modal.querySelector(".form-error")!.textContent = readableError(e);
      } finally {
        busy = false;
      }
    });
}
function confirmDeleteMonth(targetMonth: string) {
  const entries = records.filter((r) => r.month === targetMonth);
  const edited = Object.keys(overrides).filter(
    (key) => key.split("|")[0] === targetMonth,
  );
  showModal(
    `<span class="dialog-icon">${icon("trash")}</span><h2>¿Eliminar ${escape(monthName(targetMonth))}?</h2><p class="dialog-description">Se borrarán todos los registros de este mes, de las tres categorías.</p><div class="month-delete-summary"><strong>${entries.length} registros</strong><span>Total registrado: ${money(entries.reduce((sum, r) => sum + r.cents, 0))}</span></div>${edited.length ? `<p class="field-hint">También se borrarán ${edited.length} ${edited.length === 1 ? "total editado a mano" : "totales editados a mano"} de este mes.</p>` : ""}<p class="field-hint">No se puede deshacer.</p><p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" id="cancel-month-delete">Conservar mes</button><button class="button danger" id="confirm-month-delete">Eliminar mes y registros</button></div>`,
  );
  const cancel = modal.querySelector<HTMLButtonElement>(
    "#cancel-month-delete",
  )!;
  const confirm = modal.querySelector<HTMLButtonElement>(
    "#confirm-month-delete",
  )!;
  cancel.focus();
  cancel.addEventListener("click", () => {
    if (!busy) modal.close();
  });
  confirm.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    confirm.disabled = true;
    cancel.disabled = true;
    try {
      await deleteMonth(targetMonth);
      const kept = Object.fromEntries(
        Object.entries(overrides).filter(
          ([key]) => key.split("|")[0] !== targetMonth,
        ),
      );
      if (Object.keys(kept).length !== Object.keys(overrides).length) {
        await saveOverrides(kept);
        overrides = kept;
      }
      records = await allInvoices();
      if (targetMonth === month) {
        selectMonth(
          [
            ...records.map((r) => r.month),
            ...Object.keys(overrides).map((key) => key.split("|")[0]),
          ]
            .sort()
            .at(-1) ?? nowMonth(),
        );
        query = "";
        category = "all";
        page = 1;
      }
      modal.close();
      render();
      toast(
        `${titleCase(monthName(targetMonth))} y sus registros se eliminaron.`,
      );
    } catch (e) {
      modal.querySelector(".form-error")!.textContent = readableError(e);
    } finally {
      busy = false;
      confirm.disabled = false;
      cancel.disabled = false;
    }
  });
}
async function readFile(file: File) {
  if (file.size > 20 * 1024 * 1024)
    throw new Error("El archivo supera el límite de 20 MB.");
  const buffer = await file.arrayBuffer();
  const text = new TextDecoder("utf-8").decode(buffer);
  return text.includes("\uFFFD")
    ? new TextDecoder("windows-1252").decode(buffer)
    : text;
}
async function previewImport(file: File, backup: boolean) {
  try {
    const text = await readFile(file);
    const parsed = backup
      ? { ...parseBackupData(text), errors: [] as string[] }
      : {
          ...parseReport(text),
          recurring: [] as RecurringExpense[],
          cedula: null,
          overrides: {} as Overrides,
        };
    if (parsed.cedula && !identity?.cedula)
      rememberIdentity({ cedula: parsed.cedula, ruc: `${parsed.cedula}001` });
    [records, templates] = await Promise.all([allInvoices(), allRecurring()]);
    const existingTemplates = new Set(templates.map((t) => t.id));
    const newTemplates = parsed.recurring.filter((t) => {
      if (existingTemplates.has(t.id)) return false;
      existingTemplates.add(t.id);
      return true;
    });
    const unique = uniqueRecords(parsed.records, records);
    pendingOverrides = Object.fromEntries(
      Object.entries(parsed.overrides).filter(([key]) => !(key in overrides)),
    );
    pending = unique.records;
    const sums = totals(pending);
    showModal(
      `<span class="dialog-icon">${icon(backup ? "shield" : "upload")}</span><h2>${backup ? "Restaurar copia de seguridad" : "Tu informe, listo para revisar"}</h2><p class="dialog-description filename">${escape(file.name)}</p><div class="import-summary"><div><strong>${pending.length}</strong><span>Nuevos registros</span></div><div><strong>${unique.duplicates}</strong><span>Duplicados omitidos</span></div><div><strong>${parsed.errors.length}</strong><span>Filas no válidas</span></div></div><div class="import-totals">${categories.map((c, i) => `<div><span class="badge badge-${i}">${categoryLabel(c)}</span><strong>${money(sums[c])}</strong></div>`).join("")}</div><p class="field-hint">${backup ? "Los registros nuevos se añadirán a tus datos actuales. Las facturas existentes se conservarán." : "10 dígitos: gastos personales con importe total. 13 dígitos: aplicable IVA con valor sin impuestos."}</p>${
        pending.length
          ? `<p class="field-hint">Meses: ${[
              ...new Set(pending.map((r) => r.month)),
            ]
              .sort()
              .map((m) => escape(monthName(m)))
              .join(", ")}.</p>`
          : ""
      }${backup ? `<p class="field-hint">${newTemplates.length} plantillas recurrentes nuevas y ${Object.keys(pendingOverrides).length} totales editados nuevos. Lo que ya tienes se conservará.</p>` : ""}${parsed.errors.length ? `<details><summary>Revisar filas omitidas</summary><ul class="import-errors">${parsed.errors.map((e) => `<li>${escape(e)}</li>`).join("")}</ul></details>` : ""}<p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" id="cancel">Cancelar</button><button class="button primary" id="confirm-import" ${pending.length || newTemplates.length || Object.keys(pendingOverrides).length ? "" : "disabled"}>${icon("check")} ${backup ? "Restaurar selección" : `Importar ${pending.length} registros`}</button></div>`,
    );
    document
      .querySelector("#cancel")!
      .addEventListener("click", () => modal.close());
    document
      .querySelector("#confirm-import")!
      .addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        const button =
          document.querySelector<HTMLButtonElement>("#confirm-import")!;
        button.disabled = true;
        try {
          if (Object.keys(pendingOverrides).length) {
            overrides = { ...pendingOverrides, ...overrides };
            await saveOverrides(overrides);
          }
          const fresh = await allInvoices();
          const toSave = uniqueRecords(pending, fresh).records.map((r) => ({
            ...r,
            id: crypto.randomUUID(),
          }));
          await saveInvoices(toSave, newTemplates);
          [records, templates] = await Promise.all([
            allInvoices(),
            allRecurring(),
          ]);
          if (toSave.length)
            selectMonth(
              toSave
                .map((r) => r.month)
                .sort()
                .at(-1)!,
            );
          view =
            backup && !toSave.length && newTemplates.length
              ? "recurring"
              : "records";
          query = "";
          category = "all";
          page = 1;
          modal.close();
          render();
          toast(
            `${toSave.length} registros${backup ? ` y ${newTemplates.length} plantillas` : ""} guardados correctamente.`,
          );
        } catch (e) {
          modal.querySelector(".form-error")!.textContent = readableError(e);
          button.disabled = false;
        } finally {
          busy = false;
        }
      });
  } catch (e) {
    toast(readableError(e), true);
  }
}
async function exportBackup() {
  try {
    const [fresh, recurring] = await Promise.all([
      allInvoices(),
      allRecurring(),
    ]);
    const blob = new Blob(
      [
        JSON.stringify(
          {
            app: "lila",
            version: 4,
            exportedAt: new Date().toISOString(),
            records: fresh,
            recurring,
            cedula: identity?.cedula ?? null,
            overrides,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lila-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(
      `Copia descargada con ${fresh.length} registros, ${recurring.length} plantillas y ${Object.keys(overrides).length} totales editados.`,
    );
  } catch (e) {
    toast(readableError(e), true);
  }
}
const asIdentity = (cedula: unknown) =>
  typeof cedula === "string" && /^\d{10}$/.test(cedula)
    ? { cedula, ruc: `${cedula}001` }
    : null;

function rememberIdentity(next: { cedula: string; ruc: string }) {
  identity = next;
  void writeSetting("identity", { cedula: next.cedula });
  syncExtension();
}

let identity: { cedula: string; ruc: string } | null = null;
let taxProfile: TaxProfile = asProfile(undefined);
// Deadlines the user marked as filed, by key (e.g. "iva-2026-11").
let filed: string[] = [];

content.addEventListener("change", (event) => {
  const form = (event.target as HTMLElement).closest<HTMLFormElement>("#tax-profile");
  if (!form) return;
  const data = new FormData(form);
  taxProfile = asProfile({
    iva: data.get("iva"),
    rimpe: data.get("rimpe") === "on",
    notice: data.get("notice"),
  });
  void writeSetting("taxProfile", taxProfile);
  syncExtension();
  render();
  toast("Recordatorios actualizados.");
});
// The Lila extension, if installed, reads these to notify deadlines with
// Lila closed. Only the ninth digit leaves the page, never the cédula.
function syncExtension() {
  const data = identity?.cedula
    ? { digit: Number(identity.cedula[8]), ...taxProfile, filed }
    : null;
  if (data) localStorage.setItem("lila-sri", JSON.stringify(data));
  else localStorage.removeItem("lila-sri");
  window.postMessage({ source: "lila", type: "sri-settings", data }, location.origin);
}

// On opening Lila: a popup with the SRI deadlines that are close.
function showDueAlerts() {
  if (!identity?.cedula) return;
  const due = dueAlerts(taxProfile, identity.cedula, filed);
  if (!due.length) return;
  showModal(alertsDialog({ icon, escape }, due));
  modal.querySelector<HTMLButtonElement>("#alerts-ok")!.focus();
}
content.addEventListener("click", (event) => {
  const toggle = (event.target as HTMLElement).closest<HTMLElement>("[data-toggle-filed]");
  if (!toggle) return;
  const key = toggle.dataset.toggleFiled!;
  const done = filed.includes(key);
  filed = done ? filed.filter((k) => k !== key) : [...filed, key].slice(-60);
  void writeSetting("filedDeadlines", filed);
  syncExtension();
  render();
  toast(done ? "Marcado como pendiente." : "Marcado como declarado.");
});
content.addEventListener("click", (event) => {
  if (!(event.target as HTMLElement).closest("#get-extension")) return;
  // The link downloads the ZIP; the dialog explains what to do with it.
  showModal(extensionSteps({ icon, escape }));
});
document.addEventListener("lila-extension", () => {
  if (view === "recurring") render();
});
modal.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  if (target.closest("#alerts-ok, #steps-ok")) return modal.close();
  if (target.closest("#copy-extensions-url"))
    return void navigator.clipboard.writeText("chrome://extensions").then(
      () => toast("Copiado. Pégalo en la barra de direcciones."),
      () => toast("No se pudo copiar.", true),
    );
  const done = target.closest<HTMLElement>("[data-filed]");
  if (!done) return;
  filed = [...filed, done.dataset.filed!].slice(-60);
  void writeSetting("filedDeadlines", filed);
  syncExtension();
  done.closest("li")!.remove();
  if (!modal.querySelector(".alert-list li")) modal.close();
  if (view === "recurring") render();
  toast("Marcado como declarado.");
});

function knownIdentity() {
  const seen = new Map<string, number>();
  for (const record of records) {
    const id = record.recipient ?? "";
    if (!/^\d{10}(\d{3})?$/.test(id)) continue;
    const cedula = id.slice(0, 10);
    seen.set(cedula, (seen.get(cedula) ?? 0) + 1);
  }
  const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? { cedula: best[0], ruc: `${best[0]}001` } : null;
}

function syncIdentity() {
  if (identity?.cedula) return;
  const known = knownIdentity();
  if (known) rememberIdentity(known);
}

content.addEventListener("submit", (event) => {
  if (!(event.target as HTMLElement).closest("#identity")) return;
  event.preventDefault();
  const cedula = document
    .querySelector<HTMLInputElement>("#cedula")!
    .value.trim();
  const note = document.querySelector("#identity-note")!;
  if (!/^\d{10}$/.test(cedula))
    return void (note.textContent = "La cédula tiene diez dígitos.");
  rememberIdentity({ cedula, ruc: `${cedula}001` });
  render();
  toast("Listo. Lila ya sabe qué facturas están a tu nombre.");
});
function renderBackup() {
  content.innerHTML = `<div class="page-heading"><div><h1>Copias de seguridad<span class="heading-dot">.</span></h1></div></div><div class="backup-grid"><article class="backup-card"><span class="dialog-icon">${icon("download")}</span><h2>Descargar mis datos</h2><p>Todas tus facturas y recurrentes en un archivo.</p><div class="backup-meta">${records.length} registros · ${new Set(records.map((r) => r.month)).size} meses · ${templates.length} recurrentes</div><button class="button primary" id="download-backup">${icon("download")} Descargar copia</button></article><article class="backup-card" data-drop="backup"><span class="dialog-icon">${icon("upload")}</span><h2>Recuperar una copia</h2><p>Añade los registros de una copia. Las repetidas se omiten.</p><div class="backup-meta">Archivo .json · Vista previa antes de guardar</div><button class="button secondary" id="restore-backup">${icon("upload")} Seleccionar copia</button></article></div><div class="storage-explainer">${icon("shield")}<div><h3>Tus datos se guardan en este navegador</h3><p>Si cambias de navegador o borras sus datos, necesitarás una copia para recuperarlos.</p></div></div>`;
  document
    .querySelector("#download-backup")!
    .addEventListener("click", exportBackup);
  document
    .querySelector("#restore-backup")!
    .addEventListener("click", () =>
      document.querySelector<HTMLInputElement>("#backup-file")!.click(),
    );
}
const monthMenu = document.querySelector<HTMLDivElement>("#month-menu")!;
function closeMonthMenu() {
  if (monthMenu.hidden) return;
  document
    .querySelector("[data-menu][aria-expanded='true']")
    ?.setAttribute("aria-expanded", "false");
  monthMenu.hidden = true;
  monthMenu.innerHTML = "";
}
function openMonthMenu(opener: HTMLElement) {
  const target = opener.dataset.menu!;
  closeMonthMenu();
  opener.setAttribute("aria-expanded", "true");
  monthMenu.innerHTML = `<p class="menu-title">${escape(titleCase(monthName(target)))}</p><button class="menu-item" data-delete-month="${target}" role="menuitem">${icon("trash")} Eliminar mes</button>`;
  monthMenu.hidden = false;
  const anchor = opener.getBoundingClientRect();
  monthMenu.style.left = `${Math.max(8, Math.min(anchor.right - monthMenu.offsetWidth, innerWidth - monthMenu.offsetWidth - 8))}px`;
  monthMenu.style.top = `${Math.min(anchor.bottom + 6, innerHeight - monthMenu.offsetHeight - 8)}px`;
  monthMenu.querySelector("button")!.focus();
}
monthMenu.addEventListener("click", (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>(
    "[data-delete-month]",
  );
  if (!action) return;
  const target = action.dataset.deleteMonth!;
  closeMonthMenu();
  confirmDeleteMonth(target);
});
document.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement).closest("#month-menu, [data-menu]"))
    closeMonthMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMonthMenu();
});
addEventListener("resize", closeMonthMenu);
document.querySelector("#months")!.addEventListener("scroll", closeMonthMenu);
document.querySelector("#months")!.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const dots = target.closest<HTMLElement>("[data-menu]");
  if (dots) {
    if (dots.getAttribute("aria-expanded") === "true") closeMonthMenu();
    else openMonthMenu(dots);
    return;
  }
  const button = target.closest<HTMLElement>("[data-month]");
  if (button) {
    selectMonth(button.dataset.month!);
    view = "records";
    page = 1;
    render();
    return;
  }
  const folder = target.closest<HTMLElement>("[data-year]");
  if (folder) {
    const year = folder.dataset.year!;
    if (!openYears.delete(year)) openYears.add(year);
    render();
  }
});
document.querySelector("#setup-go")!.addEventListener("click", () => {
  view = "recurring";
  render();
  document.querySelector<HTMLInputElement>("#cedula")?.focus();
});
document.querySelector("#home-nav")!.addEventListener("click", () => {
  view = "records";
  category = "all";
  query = "";
  page = 1;
  selectMonth(nowMonth());
  render();
});
document.querySelector("#recurring-nav")!.addEventListener("click", () => {
  view = "recurring";
  render();
});
document.querySelector("#backup-nav")!.addEventListener("click", () => {
  view = "backup";
  render();
});
document.querySelector("#summary-nav")!.addEventListener("click", () => {
  view = "summary";
  render();
});
document
  .querySelector("#add-month")!
  .addEventListener("click", openMonthDialog);
for (const [id, backup] of [
  ["report-file", false],
  ["backup-file", true],
] as const)
  document.querySelector<HTMLInputElement>(`#${id}`)!.onchange = (e) => {
    const input = e.target as HTMLInputElement;
    if (input.files?.[0]) void previewImport(input.files[0], backup);
    input.value = "";
  };
const dropKinds: Record<string, "report" | "backup"> = {
  txt: "report",
  json: "backup",
};
const dropzone = document.querySelector<HTMLDivElement>("#dropzone")!;
let dropTarget: HTMLElement | null = null;
const draggingFiles = (e: DragEvent) =>
  Array.from(e.dataTransfer?.types ?? []).includes("Files");
const zoneOf = (e: DragEvent) =>
  e.target instanceof Element
    ? e.target.closest<HTMLElement>("[data-drop]")
    : null;
function clearDrop() {
  dropzone.classList.remove("visible");
  dropTarget?.classList.remove("drop-target");
  dropTarget = null;
}
function openDropped(files: FileList | null, expected?: string) {
  if (!files?.length) return;
  if (busy) {
    toast("Espera a que termine la operación en curso.", true);
    return;
  }
  if (files.length > 1) {
    toast("Suelta un solo archivo a la vez.", true);
    return;
  }
  const file = files[0];
  const kind = dropKinds[file.name.split(".").pop()?.toLowerCase() ?? ""];
  if (!kind) {
    toast(
      "Solo se admiten informes .txt del SRI y copias de seguridad .json.",
      true,
    );
    return;
  }
  if (expected && expected !== kind) {
    toast(
      expected === "backup"
        ? "Esta zona espera una copia de seguridad .json."
        : "Esta zona espera un informe .txt del SRI.",
      true,
    );
    return;
  }
  void previewImport(file, kind === "backup");
}
window.addEventListener("dragover", (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  dropzone.classList.add("visible");
  const zone = zoneOf(e);
  if (zone !== dropTarget) {
    dropTarget?.classList.remove("drop-target");
    zone?.classList.add("drop-target");
    dropTarget = zone;
  }
});
window.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) clearDrop();
});
window.addEventListener("dragend", clearDrop);
window.addEventListener("drop", (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  const expected = zoneOf(e)?.dataset.drop;
  clearDrop();
  openDropped(e.dataTransfer?.files ?? null, expected);
});
modal.addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
});
try {
  const saved = await Promise.all([
    allInvoices(),
    allRecurring(),
    readSetting("identity"),
    readOverrides(),
    readSetting("taxProfile"),
    readSetting("filedDeadlines"),
  ]);
  taxProfile = asProfile(saved[4]);
  filed = Array.isArray(saved[5]) ? saved[5].filter((k) => typeof k === "string") : [];
  [records, templates, overrides] = [saved[0], saved[1], saved[3]];
  identity = asIdentity((saved[2] as { cedula?: unknown } | undefined)?.cedula);
  render();
  syncExtension();
  showDueAlerts();
} catch (e) {
  content.innerHTML = `<div class="empty"><h1>No pudimos abrir tus datos</h1><p>Verifica que este navegador permita el almacenamiento local y vuelve a cargar la página.</p><p>${escape(readableError(e))}</p><button class="button primary" id="reload">Reintentar</button></div>`;
  document
    .querySelector("#reload")!
    .addEventListener("click", () => location.reload());
}
