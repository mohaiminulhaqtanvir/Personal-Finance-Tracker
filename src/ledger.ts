import { copy, type Language } from "./language";

export const accounts = ["cash", "bank", "mobile"] as const;
export type Account = typeof accounts[number];
export type Kind = "income" | "expense" | "transfer";
export type Period = "day" | "week" | "month";

export interface Entry {
  id: string;
  date: string;
  kind: Kind;
  account: Account;
  toAccount?: Account;
  amount: number;
  note: string;
  category?: string;
}

export const kinds: Kind[] = ["expense", "income", "transfer"];
export const categories: Record<Kind, string[]> = {
  expense: ["খাবার ও বাজার", "যাতায়াত", "বাসা ও বিল", "কেনাকাটা", "স্বাস্থ্য", "শিক্ষা", "অন্যান্য"],
  income: ["বেতন", "ব্যবসা", "ফ্রিল্যান্স", "উপহার", "অন্যান্য"],
  transfer: [],
};
const englishCategories = new Map([
  ["খাবার ও বাজার", "Food and groceries"],
  ["যাতায়াত", "Transport"],
  ["বাসা ও বিল", "Housing and bills"],
  ["কেনাকাটা", "Shopping"],
  ["স্বাস্থ্য", "Health"],
  ["শিক্ষা", "Education"],
  ["অন্যান্য", "Other"],
  ["বেতন", "Salary"],
  ["ব্যবসা", "Business"],
  ["ফ্রিল্যান্স", "Freelance"],
  ["উপহার", "Gifts"],
]);

export function transferDestination(entry: Entry): Account | undefined {
  if (entry.kind !== "transfer") return undefined;
  if (entry.toAccount) return entry.toAccount;
  // Older transfers were always between cash and bank.
  if (entry.account === "cash") return "bank";
  if (entry.account === "bank") return "cash";
}

const pad = (value: number) => String(value).padStart(2, "0");
export const dateKey = (date: Date) =>
  `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
function parseDate(key: string) {
  return new Date(key + "T00:00:00");
}

export function hasDate(key: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && dateKey(parseDate(key)) === key;
}

export function periodKey(key: string, period: Period) {
  if (!hasDate(key)) return "";
  if (period === "month") return key.slice(0, 7);
  if (period === "day") return key;
  const date = parseDate(key);
  date.setDate(date.getDate() - ((date.getDay() + 1) % 7));
  return dateKey(date);
}

function makeLocale(language: Language) {
  const labels = copy[language];
  const locale = language === "bn" ? "bn-BD" : "en-GB";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const fullDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  const monthDate = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const shortMonth = new Intl.DateTimeFormat(locale, { month: "short" });
  const displayDate = (key: string) => hasDate(key) ? fullDate.format(parseDate(key)) : labels.noDate;

  return {
    language,
    labels,
    number,
    displayDate,
    shortMonth,
    taka: (value: number) => `৳${number.format(value)}`,
    describeAccount(entry: Entry, format: "symbol" | "words" = "symbol") {
      const from = labels.accounts[entry.account];
      const destination = transferDestination(entry);
      if (!destination) return from;
      const to = labels.accounts[destination];
      return format === "words" ? labels.transferRoute(from, to) : `${from} → ${to}`;
    },
    categoryLabel: (category = "") => language === "en" ? englishCategories.get(category) ?? category : category,
    periodLabel(key: string, period: Period) {
      if (!key) return labels.noDate;
      if (period === "month") return monthDate.format(parseDate(key + "-01"));
      if (period === "day") return displayDate(key);
      const start = parseDate(key);
      const end = parseDate(key);
      end.setDate(end.getDate() + 6);
      return `${shortDate.format(start)} – ${fullDate.format(end)}`;
    },
  };
}

export const ledgerLocale = { bn: makeLocale("bn"), en: makeLocale("en") };

export function summarize(entries: Entry[]) {
  const amounts = { cash: 0, bank: 0, mobile: 0, income: 0, expense: 0, transfer: 0 };
  for (const entry of entries) {
    const scaled = entry.amount * 100;
    const rounded = Math.round(scaled);
    const cents = Math.abs(scaled - rounded) < 1e-9 ? rounded : scaled;
    amounts[entry.kind] += cents;
    if (entry.kind === "transfer") {
      const destination = transferDestination(entry);
      if (destination) {
        amounts[entry.account] -= cents;
        amounts[destination] += cents;
      }
    } else {
      amounts[entry.account] += entry.kind === "income" ? cents : -cents;
    }
  }
  return {
    cash: amounts.cash / 100,
    bank: amounts.bank / 100,
    mobile: amounts.mobile / 100,
    income: amounts.income / 100,
    expense: amounts.expense / 100,
    transfer: amounts.transfer / 100,
    net: (amounts.cash + amounts.bank + amounts.mobile) / 100,
  };
}

export function groupEntries(entries: Entry[], period: Period) {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = periodKey(entry.date, period);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups].sort(([first], [second]) => second.localeCompare(first));
}

function csvCell(value: string | number) {
  let cell = String(value);
  if (typeof value === "string" && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(cell)) cell = "'" + cell;
  return '"' + cell.replace(/"/g, '""') + '"';
}

export function createReportCsv(entries: Entry[], period: Period, from = "", to = "", language: Language = "bn") {
  const { labels, periodLabel, describeAccount, categoryLabel } = ledgerLocale[language];
  const totals = summarize(entries);
  const rows: (string | number)[][] = [
    [`${labels.brand} · ${labels.reports} (BDT)`],
    [labels.period, labels.periods[period]],
    [labels.startDate, from || labels.dateStart, labels.endDate, to || labels.dateEnd],
    [labels.totalIncome, labels.totalExpense, labels.netChange, labels.kinds.transfer, labels.transactions],
    [totals.income, totals.expense, totals.net, totals.transfer, entries.length],
    [],
    [labels.period, labels.kinds.income, labels.kinds.expense, labels.netChange, labels.kinds.transfer, labels.transactions],
    ...groupEntries(entries, period).map(([key, group]) => {
      const summary = summarize(group);
      return [periodLabel(key, period), summary.income, summary.expense, summary.net, summary.transfer, group.length];
    }),
    [],
    [labels.date, labels.kind, labels.account, labels.category, labels.note, `${labels.amount} (BDT)`],
    ...entries.map(entry => [
      entry.date, labels.kinds[entry.kind], describeAccount(entry), categoryLabel(entry.category), entry.note || "", entry.amount,
    ]),
  ];
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function downloadReport(entries: Entry[], period: Period, from: string, to: string, language: Language) {
  const url = URL.createObjectURL(new Blob([createReportCsv(entries, period, from, to, language)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = reportFilename(period, from, to, "csv");
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function reportFilename(period: Period, from: string, to: string, extension: "csv" | "pdf") {
  return `taka-hisab-${period}-${from || "start"}-${to || "end"}.${extension}`;
}
