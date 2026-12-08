import pdfMake from "pdfmake/build/pdfmake";
import type { Content, ContentTable, CustomTableLayout, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { groupEntries, ledgerLocale, reportFilename, summarize, type Entry, type Period } from "./ledger";
import type { Language } from "./language";

const inset = 40;
const colors = {
  primary: "#9f2451",
  brand: "#ff467a",
  hero: "#361c2d",
  heroText: "#ffedf5",
  ink: "#2c1723",
  muted: "#69505e",
  line: "#f0dce6",
  header: "#fae5ee",
  stripe: "#fff4f8",
  white: "#ffffff",
  income: "#176344",
  expense: "#a13254",
};

const summaryLayout: CustomTableLayout = {
  hLineWidth: () => 2,
  vLineWidth: () => 2,
  hLineColor: colors.white,
  vLineColor: colors.white,
  paddingLeft: () => 14,
  paddingRight: () => 14,
  paddingTop: () => 10,
  paddingBottom: () => 10,
};

const ledgerLayout: CustomTableLayout = {
  hLineWidth: row => row === 0 ? 0 : 0.5,
  vLineWidth: () => 0,
  hLineColor: colors.line,
  paddingLeft: () => 7,
  paddingRight: () => 7,
  paddingTop: () => 6,
  paddingBottom: () => 6,
  fillColor: row => row === 0 ? colors.header : row % 2 === 0 ? colors.stripe : colors.white,
};

function table(headers: string[], rows: TableCell[][], widths: (number | "*")[], numericFrom: number): ContentTable {
  return {
    layout: ledgerLayout,
    fontSize: 10.5,
    table: {
      headerRows: 1,
      keepWithHeaderRows: 1,
      widths,
      body: [headers.map((text, index) => ({
        text, color: colors.primary, alignment: index >= numericFrom ? "right" : "left",
      })), ...rows],
    },
  };
}

function amountCell(text: string, color = colors.ink): TableCell {
  return { text, color, alignment: "right" };
}

function metric(label: string, value: string, color: string): TableCell {
  return {
    fillColor: colors.header,
    stack: [
      { text: label, color: colors.muted },
      { text: value, color, fontSize: 17, margin: [0, 2, 0, 0] },
    ],
  };
}

export function reportDocument(entries: Entry[], period: Period, from: string, to: string, language: Language): TDocumentDefinitions {
  const { labels, displayDate, describeAccount, categoryLabel, periodLabel, taka, number } = ledgerLocale[language];
  const totals = summarize(entries);
  const range = from || to
    ? `${from ? displayDate(from) : labels.dateStart} — ${to ? displayDate(to) : labels.dateEnd}`
    : labels.allDates;

  return {
    pageSize: "A4",
    pageMargins: [inset, 36, inset, 48],
    info: { title: `${labels.periods[period]} · ${labels.reports}`, author: labels.brand },
    language,
    defaultStyle: { font: "Kalpurush", fontSize: 11, color: colors.ink },
    styles: {
      section: { fontSize: 17, color: colors.hero, margin: [0, 20, 0, 7] },
    },
    pageBreakBefore: (node, queries) =>
      node.headlineLevel === 2 && queries.getFollowingNodesOnPage().length === 0,
    footer: (page, pages, size) => ({
      margin: [inset, 9, inset, 0],
      stack: [
        { canvas: [{ type: "line", x1: 0, y1: 0, x2: size.width - 2 * inset, y2: 0, lineWidth: 0.65, lineColor: colors.line }] },
        {
          columns: [
            { text: labels.brand },
            { text: `${number.format(page)} / ${number.format(pages)}`, alignment: "right" },
          ],
          fontSize: 9,
          color: colors.muted,
          margin: [0, 5, 0, 0],
        },
      ],
    }),
    content: [
      {
        columns: [
          { text: labels.brand, color: colors.primary, fontSize: 14 },
          { text: `${labels.periods[period]} · BDT`, alignment: "right", color: colors.muted },
        ],
        margin: [0, 0, 0, 12],
      },
      { text: labels.reports, fontSize: 34, color: colors.hero },
      { text: range, fontSize: 12, color: colors.muted, margin: [0, 2, 0, 15] },
      {
        layout: summaryLayout,
        table: {
          widths: ["*", "*", "*"],
          body: [
            [
              {
                colSpan: 3,
                fillColor: colors.hero,
                columns: [
                  {
                    width: "*",
                    stack: [
                      { text: labels.netChange, color: colors.heroText, fontSize: 12 },
                      { text: taka(totals.net), color: colors.white, fontSize: 29 },
                    ],
                  },
                  {
                    text: labels.transactionCount(number.format(entries.length)),
                    width: "auto",
                    color: colors.brand,
                    margin: [10, 3, 0, 0],
                  },
                ],
              }, {}, {},
            ],
            [
              metric(labels.totalIncome, taka(totals.income), colors.income),
              metric(labels.totalExpense, taka(totals.expense), colors.expense),
              metric(labels.kinds.transfer, taka(totals.transfer), colors.ink),
            ],
          ],
        },
      },
      ...(entries.length ? [
        { text: labels.periodBreakdown, style: "section", headlineLevel: 2 },
        table(
          [labels.period, labels.kinds.income, labels.kinds.expense, labels.netChange, labels.kinds.transfer, labels.transactions],
          groupEntries(entries, period).map(([key, group]) => {
            const summary = summarize(group);
            return [
              periodLabel(key, period), amountCell(taka(summary.income), colors.income),
              amountCell(taka(summary.expense), colors.expense), amountCell(taka(summary.net)),
              amountCell(taka(summary.transfer)), amountCell(number.format(group.length)),
            ];
          }),
          ["*", 65, 65, 72, 65, 57], 1,
        ),
        { text: labels.transactions, style: "section", headlineLevel: 2 },
        table(
          [labels.date, labels.kind, labels.account, labels.details, labels.amount],
          entries.map(entry => {
            const category = categoryLabel(entry.category);
            const details: Content[] = [];
            if (entry.note) details.push({ text: entry.note });
            if (category) details.push({ text: category, color: colors.muted, fontSize: 9.5, margin: [0, entry.note ? 2 : 0, 0, 0] });
            return [
              displayDate(entry.date), labels.kinds[entry.kind], describeAccount(entry, "words"), { stack: details },
              amountCell(taka(entry.amount), entry.kind === "transfer" ? colors.ink : colors[entry.kind]),
            ];
          }),
          [72, 61, 70, "*", 83], 4,
        ),
      ] : [{ text: labels.noInRange, color: colors.muted, margin: [0, 18, 0, 0] } satisfies Content]),
    ],
  };
}

export async function downloadPdf(entries: Entry[], period: Period, from: string, to: string, language: Language) {
  const fontUrl = new URL(`${import.meta.env.BASE_URL}fonts/kalpurush.ttf`, window.location.href).href;
  pdfMake.addFonts({ Kalpurush: { normal: fontUrl } });
  await pdfMake.createPdf(reportDocument(entries, period, from, to, language))
    .download(reportFilename(period, from, to, "pdf"));
}
