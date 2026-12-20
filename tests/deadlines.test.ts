import assert from "node:assert/strict";
import test from "node:test";
import {
  alertsFor,
  alertsForDigit,
  asSynced,
  asProfile,
  deadlines,
  dueDay,
  longDate,
  workday,
} from "../src/deadlines.ts";

// Fictional cédulas: only the ninth digit matters here.
const digit = (d: number) => `09123456${d}5`;

test("the ninth digit sets the day: 1 → 10 … 9 → 26, 0 → 28", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => dueDay(digit(d))),
    [10, 12, 14, 16, 18, 20, 22, 24, 26, 28],
  );
  assert.throws(() => dueDay("123"));
});

test("a weekend due date moves to the next Monday", () => {
  assert.equal(workday(2027, 1, 22), "2027-01-22"); // Friday
  assert.equal(workday(2027, 1, 23), "2027-01-25"); // Saturday
  assert.equal(workday(2027, 1, 24), "2027-01-25"); // Sunday
});

test("monthly VAT: each month files the one before, plus annex and income tax", () => {
  const list = deadlines(asProfile({ iva: "mensual" }), digit(7), "2027-01", 4);
  assert.deepEqual(
    list.map((d) => [d.key, d.due]),
    [
      ["iva-2026-12", "2027-01-22"],
      ["iva-2027-01", "2027-02-22"],
      ["anexo-2026", "2027-02-22"],
      ["iva-2027-02", "2027-03-22"],
      ["renta-2026", "2027-03-22"],
      ["iva-2027-03", "2027-04-22"],
    ],
  );
});

test("semiannual VAT falls in July and January; RIMPE moves income tax to May", () => {
  const rimpe = deadlines({ iva: "semestral", rimpe: true }, digit(1), "2027-01", 12);
  assert.deepEqual(
    rimpe.map((d) => d.key),
    ["iva-2026-S2", "anexo-2026", "renta-2026", "iva-2027-S1"],
  );
  assert.equal(rimpe[2].due, "2027-05-10");
  assert.equal(rimpe[3].title, "IVA de enero a junio 2027");
  const general = deadlines({ iva: "semestral", rimpe: false }, digit(1), "2027-01", 12);
  assert.equal(general.find((d) => d.kind === "renta")!.due, "2027-03-10");
});

test("alerts: due within ten days or missed this past week, and not yet filed", () => {
  const list = deadlines(defaultish(), digit(7), "2026-11", 3); // due Dec 22, Jan 22
  assert.deepEqual(alertsFor(list, "2026-12-20", []).map((d) => d.key), ["iva-2026-11"]);
  assert.deepEqual(alertsFor(list, "2026-12-20", ["iva-2026-11"]), []);
  // November missed five days ago is still shown; a month later it is not.
  assert.deepEqual(alertsFor(list, "2026-12-27", []).map((d) => d.key), ["iva-2026-11"]);
  assert.deepEqual(alertsFor(list, "2027-01-15", []).map((d) => d.key), ["iva-2026-12"]);
  assert.deepEqual(alertsFor(list, "2026-12-05", []), []);
});
const defaultish = () => asProfile(undefined);

test("long dates read as weekday, day and month", () => {
  assert.equal(longDate("2027-01-22"), "viernes 22 de enero");
});

test("the warning window is the user's choice, 10 days by default", () => {
  assert.equal(asProfile(undefined).notice, 10);
  assert.equal(asProfile({ notice: "3" }).notice, 3);
  assert.equal(asProfile({ notice: 4 }).notice, 10); // not one of the choices
  assert.equal(asProfile({ notice: 30 }).notice, 10); // no longer offered
  const list = deadlines(asProfile({}), digit(7), "2026-11", 2); // Nov VAT due Dec 22
  assert.deepEqual(alertsFor(list, "2026-12-12", [], 10).map((d) => d.key), ["iva-2026-11"]);
  assert.deepEqual(alertsFor(list, "2026-12-12", [], 5), []);
});

test("extension: settings synced from Lila, alerts by digit", () => {
  assert.equal(asSynced(null), null);
  assert.equal(asSynced({ digit: 12 }), null);
  const s = asSynced({ digit: 7, iva: "mensual", notice: 5, filed: ["x", 3] })!;
  assert.deepEqual(s.filed, ["x"]);
  assert.deepEqual(alertsForDigit(s, "2026-12-16"), []); // 6 days before
  const [due] = alertsForDigit(s, "2026-12-17");
  assert.equal(due.key, "iva-2026-11");
  assert.equal(due.left, 5);
  assert.deepEqual(alertsForDigit({ ...s, filed: ["iva-2026-11"] }, "2026-12-20"), []);
});
