const icons = {
  logo: "M3 6h15a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2V6Zm0 0 12-3m5 9h-5v4h5",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  list: "M4 6h16M4 12h16M4 18h16M8 4v4m8 8v4",
  menu: "M4 6h16M4 12h16M4 18h16",
  report: "M5 3h10l4 4v14H5zM9 16v-3m3 3v-6m3 6v-4",
  logout: "M10 4H4v16h6m4-12 4 4-4 4m-5-4h12",
  plus: "M12 5v14M5 12h14",
  cash: "M3 6h18v12H3zM7 12h.01M17 12h.01M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  bank: "m3 9 9-5 9 5H3Zm2 3v5m5-5v5m4-5v5m5-5v5M3 20h18",
  mobile: "M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 15h2",
  income: "M7 17 17 7m-8 0h8v8",
  expense: "M7 7l10 10m-8 0h8V9",
  transfer: "M4 8h15m-4-4 4 4-4 4m5 4H5m4-4-4 4 4 4",
  search: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  trash: "M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6",
  chevron: "m9 18 6-6-6-6",
  close: "m6 6 12 12M18 6 6 18",
  calendar: "M4 6h16v15H4zM8 3v6m8-6v6M4 11h16",
} as const;

export default function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}
