import {
  amountToCents,
  categories,
  categoryLabel,
  keyFor,
  pendingRecurring,
  recurringNumber,
  type Invoice,
  type RecurringExpense,
} from "./domain.ts";
import {
  allInvoices,
  allRecurring,
  saveRecurring,
  deleteRecurring,
  saveInvoices,
} from "./db.ts";

export interface RecurringUI {
  content: HTMLElement;
  modal: HTMLDialogElement;
  showModal: (html: string) => void;
  icon: (name: string) => string;
  escape: (value: string) => string;
  money: (cents: number) => string;
  toast: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
  setBusy: (value: boolean) => void;
  isBusy: () => boolean;
}
function errorMessage(error: unknown) {
  return error instanceof DOMException && error.name === "ConstraintError"
    ? "Una factura o recurrente ya está registrado en este mes. Cierra esta ventana y vuelve a revisar."
    : error instanceof Error
      ? error.message
      : "No se pudo completar la operación.";
}
export function renderRecurringPage(
  ui: RecurringUI,
  templates: RecurringExpense[],
  identity: { cedula: string; ruc: string } | null = null,
) {
  const { icon, escape, money, content } = ui;
  const sameAsName = (t: RecurringExpense) =>
    !t.detail || t.detail.trim().toLowerCase() === t.name.trim().toLowerCase();
  content.innerHTML = `<div class="page-heading"><div><h1>Configuración<span class="heading-dot">.</span></h1><p>Tus datos y los gastos que se repiten cada mes.</p></div></div><section class="settings-section"><div class="settings-head"><h2 class="section-title">Tu identificación</h2><p class="section-lead">Con ella Lila sabe qué facturas están a tu nombre: a tu cédula entran como gastos personales; a tu RUC, como aplicable IVA.</p></div><div class="setting-card"><form class="id-form" id="identity"><label class="id-field"><span>Cédula</span><input id="cedula" inputmode="numeric" maxlength="10" placeholder="0912345678" value="${escape(identity?.cedula ?? "")}"></label><button class="button secondary" type="submit">${icon("check")} Guardar</button><p class="field-hint" id="identity-note" aria-live="polite">${identity?.ruc ? `Tu RUC: ${escape(identity.ruc)}` : "Tu RUC se deduce de ella."}</p></form></div></section><section class="settings-section"><div class="settings-head"><h2 class="section-title">Gastos recurrentes</h2><p class="section-lead">Lo que pagas cada mes, como internet o una suscripción. Lo guardas aquí una vez y luego, en Mis facturas, lo añades a cada mes con «Añadir al mes».</p><button class="button primary" id="new-recurring">${icon("plus")} Agregar recurrente</button></div><div class="recurring-list">${templates.length ? templates.map((t) => `<article class="recurring-row"><div class="recurring-info"><h3>${escape(t.name)}</h3>${sameAsName(t) ? "" : `<p>${escape(t.detail)}</p>`}<span class="badge badge-${categories.indexOf(t.category)}"><i></i>${categoryLabel(t.category)}</span></div><div class="recurring-price"><strong>${money(t.cents)}</strong><small>al mes</small></div><div class="recurring-actions"><button class="button small secondary" data-edit-recurring="${escape(t.id)}" aria-label="Editar ${escape(t.name)}">${icon("edit")} Editar</button><button class="icon-button delete" data-delete-recurring="${escape(t.id)}" aria-label="Quitar ${escape(t.name)}" title="Quitar">${icon("trash")}</button></div></article>`).join("") : `<div class="empty"><span class="empty-icon">${icon("receipt")}</span><h3>Todavía no tienes gastos recurrentes</h3><p>Agrega internet, arriendo o una suscripción<br>y tendrás sus datos listos cada mes.</p></div>`}</div></section>`;
  content
    .querySelector("#new-recurring")!
    .addEventListener("click", () => editRecurring(ui));
  content.querySelectorAll<HTMLElement>("[data-edit-recurring]").forEach(
    (b) =>
      (b.onclick = () =>
        editRecurring(
          ui,
          templates.find((t) => t.id === b.dataset.editRecurring),
        )),
  );
  content.querySelectorAll<HTMLElement>("[data-delete-recurring]").forEach(
    (b) =>
      (b.onclick = () =>
        removeRecurring(
          ui,
          templates.find((t) => t.id === b.dataset.deleteRecurring)!,
        )),
  );
}
function editRecurring(ui: RecurringUI, template?: RecurringExpense) {
  const { modal, icon, escape } = ui;
  const chosen = template?.category ?? categories[0];
  const amountHints = [
    "Ingresa el valor sin impuestos",
    "Ingresa el total de la factura",
    "Ingresa el total de la factura",
  ];
  ui.showModal(
    `<span class="dialog-icon">${icon(template ? "edit" : "plus")}</span><h2>${template ? `Editar «${escape(template.name)}»` : "Nuevo gasto recurrente"}</h2><p class="dialog-description">${template ? "Los cambios se usan la próxima vez que lo añadas a un mes. Lo que ya registraste no cambia." : "Guárdalo una vez y añádelo a cada mes desde Mis facturas."}</p><form id="recurring-form" class="recurring-form"><div class="form-row"><label>Nombre<input name="name" required maxlength="100" placeholder="Ej. Internet de casa" value="${escape(template?.name ?? "")}"></label><label>Importe mensual<span class="money-input"><span aria-hidden="true">$</span><input name="amount" inputmode="decimal" required placeholder="0.00" aria-label="Importe mensual en dólares" value="${template ? (template.cents / 100).toFixed(2) : ""}"></span></label></div><fieldset class="choice-group"><legend>Categoría</legend>${categories.map((c, i) => `<label class="choice"><input type="radio" name="category" value="${c}" ${c === chosen ? "checked" : ""}><span class="choice-body"><span class="choice-title"><i class="choice-dot choice-dot-${i}"></i>${categoryLabel(c)}</span><small>${amountHints[i]}</small></span></label>`).join("")}</fieldset><label><span>Detalle <span class="optional">(opcional)</span></span><textarea name="detail" maxlength="2000" rows="2" placeholder="Proveedor o descripción">${escape(template?.detail ?? "")}</textarea></label><p class="field-hint">Al añadirlo a un mes podrás ajustar el importe y escribir el número de factura.</p><p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" type="button" id="cancel-recurring">Cancelar</button><button class="button primary" type="submit">${icon("check")} ${template ? "Guardar cambios" : "Crear recurrente"}</button></div></form>`,
  );
  modal.querySelector("#cancel-recurring")!.addEventListener("click", () => {
    if (!ui.isBusy()) modal.close();
  });
  modal.querySelector<HTMLFormElement>("#recurring-form")!.onsubmit = async (
    e,
  ) => {
    e.preventDefault();
    if (ui.isBusy()) return;
    const form = new FormData(e.currentTarget as HTMLFormElement);
    try {
      ui.setBusy(true);
      await saveRecurring({
        id: template?.id ?? crypto.randomUUID(),
        name: String(form.get("name")).trim(),
        detail: String(form.get("detail")).trim(),
        category: String(form.get("category")) as RecurringExpense["category"],
        cents: amountToCents(String(form.get("amount"))),
        createdAt: template?.createdAt ?? new Date().toISOString(),
      });
      await ui.refresh();
      modal.close();
      ui.toast(template ? "Cambios guardados." : "Gasto recurrente creado.");
    } catch (e) {
      modal.querySelector(".form-error")!.textContent = errorMessage(e);
    } finally {
      ui.setBusy(false);
    }
  };
}
function removeRecurring(ui: RecurringUI, template: RecurringExpense) {
  ui.showModal(
    `<span class="dialog-icon">${ui.icon("trash")}</span><h2>¿Quitar este recurrente?</h2><p class="dialog-description">«${ui.escape(template.name)}» dejará de aparecer al añadir recurrentes. Las facturas que ya registraste se conservarán.</p><p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" id="keep-recurring">Conservar</button><button class="button danger" id="remove-recurring">Quitar recurrente</button></div>`,
  );
  ui.modal.querySelector("#keep-recurring")!.addEventListener("click", () => {
    if (!ui.isBusy()) ui.modal.close();
  });
  ui.modal
    .querySelector("#remove-recurring")!
    .addEventListener("click", async () => {
      if (ui.isBusy()) return;
      ui.setBusy(true);
      try {
        await deleteRecurring(template.id);
        await ui.refresh();
        ui.modal.close();
        ui.toast("Recurrente eliminado de la configuración.");
      } catch (e) {
        ui.modal.querySelector(".form-error")!.textContent = errorMessage(e);
      } finally {
        ui.setBusy(false);
      }
    });
}
export async function applyRecurring(
  ui: RecurringUI,
  month: string,
  monthLabel: string,
) {
  try {
    const [templates, records] = await Promise.all([
      allRecurring(),
      allInvoices(),
    ]);
    const available = pendingRecurring(templates, records, month);
    const { icon, escape, money, modal } = ui;
    // Propose a number per entry and keep it clear of the month's own numbers.
    const taken = new Set(
      records.filter((r) => r.month === month).map((r) => keyFor(r.number)),
    );
    const proposed = available.map((t) => {
      const base = recurringNumber(t.name, month);
      let candidate = base;
      for (let n = 2; taken.has(keyFor(candidate)); n++)
        candidate = `${base}-${n}`;
      taken.add(keyFor(candidate));
      return candidate;
    });
    if (!available.length) {
      ui.toast("Todos los recurrentes ya están añadidos a este mes.");
      await ui.refresh();
      return;
    }
    ui.showModal(
      `<span class="dialog-icon">${icon("receipt")}</span><h2>Recurrentes de ${escape(monthLabel)}</h2><p class="dialog-description">Selecciona tus gastos, completa los números de factura y ajusta los importes si hace falta. ${templates.length - available.length} ya registrados se omiten.</p><form id="apply-recurring-form"><div class="recurring-entries">${available.map((t, i) => `<fieldset class="recurring-entry"><legend><label class="recurring-check"><input type="checkbox" name="include-${i}" checked><span>${escape(t.name)}</span></label></legend><span class="badge badge-${categories.indexOf(t.category)}">${categoryLabel(t.category)}</span><p class="field-hint">${escape(t.detail || "Sin detalle")}</p><div class="form-row"><label>Número de factura<input name="number-${i}" required maxlength="100" placeholder="001-001-000000001" value="${escape(proposed[i])}"></label><label>Importe (USD)<input name="amount-${i}" inputmode="decimal" required value="${(t.cents / 100).toFixed(2)}"></label></div><span class="field-hint">Importe configurado: ${money(t.cents)}</span></fieldset>`).join("")}</div><p class="form-error" role="alert"></p><div class="dialog-actions"><button type="button" class="button secondary" id="cancel-apply">Cancelar</button><button type="submit" class="button primary">${icon("check")} Añadir al mes</button></div></form>`,
    );
    modal.querySelector("#cancel-apply")!.addEventListener("click", () => {
      if (!ui.isBusy()) modal.close();
    });
    modal.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach(
      (box) =>
        (box.onchange = () => {
          box
            .closest("fieldset")!
            .querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])')
            .forEach((input) => (input.disabled = !box.checked));
        }),
    );
    modal.querySelector<HTMLFormElement>("#apply-recurring-form")!.onsubmit =
      async (e) => {
        e.preventDefault();
        if (ui.isBusy()) return;
        try {
          ui.setBusy(true);
          const form = new FormData(e.currentTarget as HTMLFormElement);
          const fresh = await allInvoices();
          const eligible = new Set(
            pendingRecurring(available, fresh, month).map((t) => t.id),
          );
          const numbers = new Set(
            fresh.filter((r) => r.month === month).map((r) => keyFor(r.number)),
          );
          const entries: Invoice[] = [];
          available.forEach((t, i) => {
            if (!form.has(`include-${i}`)) return;
            if (!eligible.has(t.id))
              throw new Error(
                `«${t.name}» ya se añadió a este mes. Cierra y vuelve a revisar.`,
              );
            const number = String(form.get(`number-${i}`)).trim();
            if (!keyFor(number))
              throw new Error(`Completa el número de factura de «${t.name}».`);
            if (numbers.has(keyFor(number)))
              throw new Error(
                `La factura ${number} ya está registrada en este mes o se repite en la selección.`,
              );
            numbers.add(keyFor(number));
            entries.push({
              id: crypto.randomUUID(),
              number,
              month,
              category: t.category,
              detail: t.detail || t.name,
              cents: amountToCents(String(form.get(`amount-${i}`))),
              createdAt: new Date().toISOString(),
              recurringId: t.id,
            });
          });
          if (!entries.length)
            throw new Error("Selecciona al menos un recurrente.");
          await saveInvoices(entries);
          await ui.refresh();
          modal.close();
          ui.toast(`${entries.length} recurrentes añadidos al mes.`);
        } catch (e) {
          modal.querySelector(".form-error")!.textContent = errorMessage(e);
        } finally {
          ui.setBusy(false);
        }
      };
  } catch (e) {
    ui.toast(errorMessage(e), true);
  }
}
