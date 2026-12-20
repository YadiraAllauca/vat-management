// SRI deadlines for a natural person with a RUC and no employer.
// Every date falls on a day set by the ninth digit of the cédula (1 → 10th,
// 2 → 12th … 9 → 26th, 0 → 28th) and moves to Monday when it lands on a
// weekend. National holidays move too, but they are set by decree each
// year, so they are not modelled here: the screen says to check them.

export type IvaFrequency = "mensual" | "semestral";
export interface TaxProfile {
  iva: IvaFrequency;
  // RIMPE Emprendedor files income tax in May instead of March.
  rimpe: boolean;
  // How many days before a deadline Lila starts warning.
  notice: number;
}
export const noticeChoices = [3, 5, 7, 10, 15];
export const defaultProfile: TaxProfile = { iva: "mensual", rimpe: false, notice: 10 };

export function asProfile(value: unknown): TaxProfile {
  const v = value as Partial<TaxProfile> | undefined;
  return {
    iva: v?.iva === "semestral" ? "semestral" : "mensual",
    rimpe: v?.rimpe === true,
    notice: noticeChoices.includes(Number(v?.notice)) ? Number(v?.notice) : defaultProfile.notice,
  };
}

export interface Deadline {
  key: string;
  kind: "iva" | "anexo" | "renta";
  title: string;
  detail: string;
  due: string; // YYYY-MM-DD
}

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

// Ninth digit 1 → day 10, 2 → 12 … 9 → 26, 0 → 28.
export const dayForDigit = (digit: number) => (digit === 0 ? 28 : 8 + 2 * digit);

export function dueDay(cedula: string) {
  if (!/^\d{10}/.test(cedula)) throw new Error("La cédula tiene diez dígitos.");
  return dayForDigit(Number(cedula[8]));
}

// The day itself, or the Monday after when it is a Saturday or Sunday.
export function workday(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  if (weekday === 6) date.setUTCDate(day + 2);
  if (weekday === 0) date.setUTCDate(day + 1);
  return iso(date);
}

// What falls due in a given month (1–12) of a given year.
function dueIn(year: number, month: number, profile: TaxProfile) {
  const items: Omit<Deadline, "due">[] = [];
  if (profile.iva === "mensual") {
    const py = month === 1 ? year - 1 : year;
    const pm = month === 1 ? 12 : month - 1;
    items.push({
      key: `iva-${py}-${pad(pm)}`,
      kind: "iva",
      title: `IVA de ${MONTHS[pm - 1]} ${py}`,
      detail: `Declaración mensual de IVA (formulario 104) de ${MONTHS[pm - 1]} ${py}.`,
    });
  } else if (month === 7 || month === 1) {
    const first = month === 7;
    const py = first ? year : year - 1;
    items.push({
      key: `iva-${py}-S${first ? 1 : 2}`,
      kind: "iva",
      title: `IVA de ${first ? "enero a junio" : "julio a diciembre"} ${py}`,
      detail: `Declaración semestral de IVA (formulario 104) del ${first ? "primer" : "segundo"} semestre de ${py}.`,
    });
  }
  if (month === 2)
    items.push({
      key: `anexo-${year - 1}`,
      kind: "anexo",
      title: `Anexo de gastos personales ${year - 1}`,
      detail: `Gastos personales de ${year - 1}, necesarios para la rebaja del impuesto a la renta.`,
    });
  if (month === (profile.rimpe ? 5 : 3))
    items.push({
      key: `renta-${year - 1}`,
      kind: "renta",
      title: `Impuesto a la renta ${year - 1}`,
      detail: `Declaración anual del impuesto a la renta de ${year - 1}${profile.rimpe ? " (RIMPE Emprendedor)" : ""}.`,
    });
  return items;
}

// Every deadline from `fromMonth` (YYYY-MM) on, for `months` months.
export function deadlines(
  profile: TaxProfile,
  cedula: string,
  fromMonth: string,
  months = 12,
): Deadline[] {
  return deadlinesOnDay(profile, dueDay(cedula), fromMonth, months);
}

export function deadlinesOnDay(
  profile: TaxProfile,
  day: number,
  fromMonth: string,
  months = 12,
): Deadline[] {
  const [fy, fm] = fromMonth.split("-").map(Number);
  const out: Deadline[] = [];
  for (let i = 0; i < months; i++) {
    const year = fy + Math.floor((fm - 1 + i) / 12);
    const month = ((fm - 1 + i) % 12) + 1;
    for (const item of dueIn(year, month, profile))
      out.push({ ...item, due: workday(year, month, day) });
  }
  return out;
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

// Deadlines worth a banner: not yet filed, due within `ahead` days or
// missed in the last `behind` days.
export function alertsFor(list: Deadline[], today: string, done: string[], ahead = 10, behind = 7) {
  return list.filter((d) => {
    const left = daysBetween(today, d.due);
    return !done.includes(d.key) && left <= ahead && left >= -behind;
  });
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
// "lunes 22 de diciembre"
export function longDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} de ${MONTHS[m - 1]}`;
}

// ---- Browser extension ----

// What Lila hands to the extension: the ninth digit only, never the cédula.
export interface SyncedSettings extends TaxProfile {
  digit: number;
  filed: string[];
}

export function asSynced(value: unknown): SyncedSettings | null {
  const v = value as Record<string, unknown> | null | undefined;
  const digit = Number(v?.digit);
  if (!v || v.digit === null || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
  const filed = Array.isArray(v.filed)
    ? v.filed.filter((k): k is string => typeof k === "string").slice(-60)
    : [];
  return { ...asProfile(v), digit, filed };
}

// The deadlines to notify today, with the days left.
export function alertsForDigit(settings: SyncedSettings, today: string) {
  const [y, m] = today.split("-").map(Number);
  const from = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  return alertsFor(
    deadlinesOnDay(settings, dayForDigit(settings.digit), from, 3),
    today,
    settings.filed,
    settings.notice,
  ).map((d) => ({ ...d, left: daysBetween(today, d.due) }));
}
