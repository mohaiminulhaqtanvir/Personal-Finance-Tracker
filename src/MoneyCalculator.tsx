import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef, type CSSProperties, type FormEvent } from "react";
import { FirebaseError } from "firebase/app";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import { auth, db, googleProvider } from "./firebase";
import Icon from "./Icon";
import UserProfile from "./UserProfile";
import {
  accounts, categories, dateKey, downloadReport, groupEntries, hasDate, kinds, ledgerLocale, summarize, transferDestination,
  type Account, type Entry, type Kind, type Period,
} from "./ledger";
import type { Language } from "./language";
import "./dashboard.css";

const views = {
  overview: { icon: "grid" },
  transactions: { icon: "list" },
  calendar: { icon: "calendar" },
  reports: { icon: "report" },
} as const;
type View = keyof typeof views;
const viewKeys = Object.keys(views) as View[];
const periods: Period[] = ["day", "week", "month"];
const pageSize = 15;
const preferenceKey = "taka-hisab-language";
const bangladeshZone = "Asia/Dhaka";
const bangladeshDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: bangladeshZone, year: "numeric", month: "2-digit", day: "2-digit",
});
const LanguageContext = createContext<{ language: Language; setLanguage: (language: Language) => void }>({
  language: "bn",
  setLanguage: () => {},
});

function useLocale() {
  return ledgerLocale[useContext(LanguageContext).language];
}

function LanguagePicker({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage } = useContext(LanguageContext);
  const label = ledgerLocale[language].labels.language;
  if (compact) return <div className="language-switch" role="group" aria-label={label}>
    <button type="button" lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
    <button type="button" lang="bn" aria-label="বাংলা" aria-pressed={language === "bn"} onClick={() => setLanguage("bn")}>BN</button>
  </div>;
  return <select className="language-picker" aria-label={label} value={language}
    onChange={event => setLanguage(event.target.value === "en" ? "en" : "bn")}>
    <option value="bn" lang="bn">বাংলা</option>
    <option value="en" lang="en">English</option>
  </select>;
}

function Brand() {
  const { labels } = useLocale();
  return <div className="brand"><span className="brand-icon"><Icon name="logo" size={23} /></span><strong>{labels.brand}</strong></div>;
}

function DateInput(props: Omit<ComponentPropsWithoutRef<"input">, "type">) {
  return <span className="date-field"><input {...props} type="date" /></span>;
}

function bangladeshDateKey(date: Date) {
  const { year, month, day } = Object.fromEntries(bangladeshDate.formatToParts(date).map(part => [part.type, part.value]));
  return `${year}-${month}-${day}`;
}

function BangladeshClock({ today, onDateChange }: { today: string; onDateChange: (date: string) => void }) {
  const { language } = useLocale();
  const [now, setNow] = useState(() => new Date());
  const { date, time } = useMemo(() => {
    const locale = language === "bn" ? "bn-BD" : "en-GB";
    return {
      date: new Intl.DateTimeFormat(locale, { timeZone: bangladeshZone, dateStyle: "long" }),
      time: new Intl.DateTimeFormat(locale, {
        timeZone: bangladeshZone, hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true,
      }),
    };
  }, [language]);

  useEffect(() => {
    function tick() {
      const next = new Date();
      setNow(next);
      const day = bangladeshDateKey(next);
      if (day !== today) onDateChange(day);
    }
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [today, onDateChange]);

  return <div className="bangladesh-clock">
    <span className="entry-icon transfer"><Icon name="calendar" size={18} /></span>
    <div>
      <time className="clock-date" dateTime={today}>{date.format(now)}</time>
      <div className="clock-time">
        <time dateTime={now.toISOString()}>{time.format(now)}</time>
      </div>
    </div>
  </div>;
}

function TransactionTable({ entries, onDelete, empty }: {
  entries: Entry[];
  onDelete?: (entry: Entry) => void;
  empty: string;
}) {
  const { labels, displayDate, describeAccount, taka, categoryLabel } = useLocale();
  if (!entries.length) return <div className="empty"><span><Icon name="list" size={22} /></span><p>{empty}</p></div>;
  return <div className="table-scroll transaction-list" tabIndex={0} aria-label={labels.transactionList}>
    <table className="transaction-table" role="table">
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">{labels.transactions}</th><th scope="col" role="columnheader">{labels.date}</th>
        <th scope="col" role="columnheader">{labels.account}</th><th scope="col" role="columnheader">{labels.amount}</th>
        {onDelete && <th scope="col" role="columnheader"><span className="sr-only">{labels.actions}</span></th>}
      </tr></thead>
      <tbody role="rowgroup">{entries.map(entry => <tr key={entry.id} role="row">
        <td className="transaction-main" role="cell"><div className="transaction-label">
          <span className={`entry-icon ${entry.kind}`}><Icon name={entry.kind} size={17} /></span>
          <div><strong>{entry.note || categoryLabel(entry.category) || labels.kinds[entry.kind]}</strong><small>{labels.kinds[entry.kind]}{entry.category && entry.category !== entry.note && ` · ${categoryLabel(entry.category)}`}</small></div>
        </div></td>
        <td className="transaction-date" role="cell">{displayDate(entry.date)}</td>
        <td className="transaction-account" role="cell">{describeAccount(entry)}</td>
        <td className={`amount ${entry.kind}`} role="cell">{entry.kind === "income" ? "+" : entry.kind === "expense" ? "−" : ""}{taka(entry.amount)}</td>
        {onDelete && <td className="transaction-actions" role="cell"><button className="icon-button delete" type="button" onClick={() => onDelete(entry)} aria-label={`${labels.remove} · ${entry.note || labels.kinds[entry.kind]}`}><Icon name="trash" size={17} /></button></td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

function SidebarContent({ view, onNavigate, onSignOut, onClose }: {
  view: View;
  onNavigate: (view: View) => void;
  onSignOut: () => void;
  onClose?: () => void;
}) {
  const { labels } = useLocale();
  return <>
    <div className="sidebar-heading">
      <Brand />
      {onClose && <button type="button" className="icon-button sidebar-close" aria-label={labels.close} onClick={onClose}><Icon name="close" /></button>}
    </div>
    <nav aria-label={labels.navigation}>
      {viewKeys.map(key => <button key={key} type="button" className={view === key ? "active" : ""} aria-current={view === key ? "page" : undefined} onClick={() => onNavigate(key)}>
        <Icon name={views[key].icon} size={19} />{labels[key]}
      </button>)}
    </nav>
    <div className="sidebar-footer">
      <button type="button" className="button sidebar-logout" onClick={onSignOut}><Icon name="logout" size={19} />{labels.logout}</button>
    </div>
  </>;
}

function Trend({ entries, today }: { entries: Entry[]; today: string }) {
  const { labels, taka, shortMonth, periodLabel } = useLocale();
  const months = useMemo(() => {
    const [year, month] = today.split("-").map(Number);
    const groups = new Map(groupEntries(entries, "month"));
    return Array.from({ length: 6 }, (_, index) => {
      const key = dateKey(new Date(year, month - 6 + index, 1)).slice(0, 7);
      return { key, ...summarize(groups.get(key) ?? []) };
    });
  }, [entries, today]);
  const max = Math.max(0, ...months.map(month => Math.max(month.income, month.expense)));
  return <section className="panel trend">
    <div className="panel-heading"><div><h2>{labels.trend}</h2><p>{labels.lastSixMonths}</p></div>
      <div className="legend"><span><i />{labels.kinds.income}</span><span><i />{labels.kinds.expense}</span></div>
    </div>
    <div className="chart">
      <div className="chart-axis" aria-hidden="true">{[1, .75, .5, .25, 0].map(scale => <span key={scale}>{max ? taka(max * scale) : scale === 0 ? taka(0) : "–"}</span>)}</div>
      <div className="chart-plot">
        <div className="chart-grid" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        {months.map(({ key, income, expense }) => {
          const label = `${periodLabel(key, "month")}, ${labels.kinds.income} ${taka(income)}, ${labels.kinds.expense} ${taka(expense)}`;
          const [year, month] = key.split("-").map(Number);
          return <div className="month" key={key} role="img" aria-label={label} title={label}>
            <div className="bars">
              <span style={{ "--bar-height": max ? `${100 * income / max}%` : "0%" } as CSSProperties} />
              <span style={{ "--bar-height": max ? `${100 * expense / max}%` : "0%" } as CSSProperties} />
            </div>
            <small aria-hidden="true">{shortMonth.format(new Date(year, month - 1, 1))}</small>
          </div>;
        })}
        {!max && <p className="chart-empty">{labels.noActivity}</p>}
      </div>
    </div>
  </section>;
}

function Calendar({ entries, today }: { entries: Entry[]; today: string }) {
  const { language, labels, displayDate, number, periodLabel, taka } = useLocale();
  const [selected, setSelected] = useState(today);
  const month = selected.slice(0, 7);
  const start = new Date(`${month}-01T00:00:00`);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1, 0);
  // Weeks start on Saturday, as they do in the weekly reports.
  const offset = (start.getDay() + 1) % 7;
  const dateGroups = useMemo(() => new Map(groupEntries(entries, "day")), [entries]);
  const selectedEntries = dateGroups.get(selected) ?? [];
  const totals = summarize(selectedEntries);
  const locale = language === "bn" ? "bn-BD" : "en-GB";
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const compactNumber = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const labelsByKind = [
    { kind: "income", label: labels.kinds.income, sign: "+" },
    { kind: "expense", label: labels.kinds.expense, sign: "−" },
    { kind: "transfer", label: labels.kinds.transfer, sign: "" },
  ] as const;

  function moveMonth(change: number) {
    const next = new Date(start);
    next.setMonth(next.getMonth() + change);
    setSelected(dateKey(next));
  }

  return <div className="calendar-view">
    <section className="panel calendar-panel" aria-labelledby="calendar-month">
      <div className="panel-heading">
        <h2 id="calendar-month" aria-live="polite">{periodLabel(month, "month")}</h2>
        <div className="button-row calendar-controls">
          <button type="button" className="icon-button calendar-prev" aria-label={labels.previousMonth} disabled={month === "0000-01"} onClick={() => moveMonth(-1)}><Icon name="chevron" size={16} /></button>
          <button type="button" className="button secondary" onClick={() => setSelected(today)}>{labels.today}</button>
          <button type="button" className="icon-button" aria-label={labels.nextMonth} disabled={month === "9999-12"} onClick={() => moveMonth(1)}><Icon name="chevron" size={16} /></button>
        </div>
      </div>
      <div className="calendar-grid">
        {Array.from({ length: 7 }, (_, index) => <span className="calendar-weekday" key={index}>{weekday.format(new Date(2024, 0, 6 + index))}</span>)}
        {Array.from({ length: end.getDate() }, (_, index) => {
          const day = index + 1;
          const key = `${month}-${String(day).padStart(2, "0")}`;
          const group = dateGroups.get(key) ?? [];
          const amounts = summarize(group);
          const activeKinds = labelsByKind.filter(({ kind }) => amounts[kind] !== 0);
          const description = [displayDate(key), ...activeKinds.map(({ kind, label }) => `${label} ${taka(amounts[kind])}`)];
          return <button key={key} type="button" className="calendar-day" aria-label={description.join(", ")}
            aria-current={key === today ? "date" : undefined} aria-pressed={key === selected} title={description.join(" · ")}
            style={index === 0 ? { gridColumnStart: offset + 1 } : undefined} onClick={() => setSelected(key)}>
            <span className="calendar-date" aria-hidden="true">{number.format(day)}</span>
            <span className="calendar-amounts" aria-hidden="true">
              {activeKinds.map(({ kind, sign }) => <span className={`calendar-amount ${kind}`} key={kind}>
                {kind === "transfer" && <Icon name="transfer" size={11} />}
                <span className="calendar-full-amount">{sign}{taka(amounts[kind])}</span>
                <span className="calendar-compact-amount">{sign}৳{compactNumber.format(amounts[kind])}</span>
              </span>)}
            </span>
          </button>;
        })}
      </div>
      <div className="calendar-legend">
        {labelsByKind.map(({ kind, label }) => <span className={kind} key={kind}><Icon name={kind} size={15} />{label}</span>)}
      </div>
    </section>
    <section className="panel calendar-detail" aria-labelledby="calendar-day-title">
      <div className="panel-heading">
        <div>
          <h2 id="calendar-day-title" aria-live="polite">{displayDate(selected)}</h2>
          <p>{labels.transactionCount(number.format(selectedEntries.length))}</p>
        </div>
      </div>
      <dl className="calendar-totals">
        {labelsByKind.map(({ kind, label }) => <div key={kind}>
          <dt>{label}</dt><dd className={kind}>{taka(totals[kind])}</dd>
        </div>)}
        <div><dt>{labels.netChange}</dt><dd>{taka(totals.net)}</dd></div>
      </dl>
      <TransactionTable entries={selectedEntries} empty={labels.noTransactionsOnDay} />
    </section>
  </div>;
}

function Report({ entries }: { entries: Entry[] }) {
  const { language, labels, number, displayDate, periodLabel, taka } = useLocale();
  const [period, setPeriod] = useState<Period>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [preparingPdf, setPreparingPdf] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const invalid = Boolean(from && to && from > to);
  const filtered = useMemo(() => {
    if (invalid) return [];
    if (!from && !to) return entries;
    return entries.filter(entry => hasDate(entry.date) && (!from || entry.date >= from) && (!to || entry.date <= to));
  }, [entries, from, invalid, to]);
  const groups = useMemo(() => groupEntries(filtered, period), [filtered, period]);
  const totals = summarize(filtered);
  const maxFlow = Math.max(totals.income, totals.expense);
  const range = from || to
    ? `${from ? displayDate(from) : labels.dateStart} – ${to ? displayDate(to) : labels.dateEnd}`
    : labels.allDates;
  const metrics = [
    { icon: "income", label: labels.totalIncome, value: totals.income },
    { icon: "expense", label: labels.totalExpense, value: totals.expense },
    { icon: "transfer", label: labels.kinds.transfer, value: totals.transfer },
  ] as const;
  const columns = [labels.kinds.income, labels.kinds.expense, labels.netChange, labels.kinds.transfer];

  async function exportPdf() {
    setPreparingPdf(true);
    setPdfError(false);
    try {
      const { downloadPdf } = await import("./reportPdf");
      await downloadPdf(filtered, period, from, to, language);
    } catch {
      setPdfError(true);
    } finally {
      setPreparingPdf(false);
    }
  }

  return <div className="report">
    <section className="panel report-controls" aria-labelledby="report-settings">
      <div className="panel-heading">
        <h2 id="report-settings">{labels.reportSettings}</h2>
        <div className="button-row">
          <button className="button secondary" type="button" disabled={!filtered.length} onClick={() => downloadReport(filtered, period, from, to, language)}><Icon name="download" size={17} />{labels.downloadCsv}</button>
          <button className="button primary" type="button" disabled={!filtered.length || preparingPdf} aria-busy={preparingPdf} onClick={exportPdf}><Icon name="download" size={17} />{preparingPdf ? labels.preparingPdf : labels.downloadPdf}</button>
        </div>
      </div>
      <div className="report-filters">
        <fieldset>
          <legend>{labels.groupBy}</legend>
          <div className="report-periods">
            {periods.map(item => <button key={item} type="button" aria-pressed={period === item} onClick={() => {
              if (period !== item) { setPeriod(item); setExpanded(null); }
            }}>{labels.periods[item]}</button>)}
          </div>
        </fieldset>
        <div className="report-dates">
          <label>{labels.startDate}<DateInput value={from} onChange={event => { setFrom(event.target.value); setExpanded(null); }} /></label>
          <label>{labels.endDate}<DateInput value={to} aria-invalid={invalid} aria-describedby={invalid ? "report-date-error" : undefined} onChange={event => { setTo(event.target.value); setExpanded(null); }} /></label>
        </div>
        {(from || to) && <button className="text-button report-clear" type="button" onClick={() => { setFrom(""); setTo(""); setExpanded(null); }}>{labels.clearDates}</button>}
      </div>
      {invalid && <p id="report-date-error" className="alert" role="alert">{labels.invalidRange}</p>}
      {pdfError && <p className="alert" role="alert">{labels.pdfFailed}</p>}
    </section>
    {!invalid && <>
      <section className="report-totals" aria-label={labels.reportSummary}>
        <div className="report-net">
          <span className="report-range"><Icon name="calendar" size={16} />{range}</span>
          <div>
            <h2>{labels.netChange}</h2>
            <strong className="report-net-amount">{taka(totals.net)}</strong>
          </div>
          <span className="report-count"><Icon name="list" size={16} />{labels.transactionCount(number.format(filtered.length))}</span>
        </div>
        <div className="panel report-metrics">
          {metrics.map(({ icon, label, value }) => <div className="report-metric" key={icon}>
            <span className={`entry-icon ${icon}`}><Icon name={icon} size={18} /></span>
            <div className="report-metric-content">
              <div><span>{label}</span><strong className={icon}>{taka(value)}</strong></div>
              {icon !== "transfer" && <div className="report-meter" aria-hidden="true">
                <span className={icon} style={{ width: maxFlow > 0 ? `${Math.max(0, value) / maxFlow * 100}%` : "0%" }} />
              </div>}
            </div>
          </div>)}
        </div>
      </section>
      <section className="panel report-breakdown" aria-labelledby="report-breakdown">
        <div className="panel-heading"><h2 id="report-breakdown">{labels.periodBreakdown}</h2></div>
        {groups.length > 0 ? <table className="report-table" role="table" aria-labelledby="report-breakdown">
          <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{labels.period}</th>{columns.map(label => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
          <tbody role="rowgroup">{groups.map(([key, group]) => {
            const total = summarize(group);
            const isOpen = expanded === key;
            const detailId = `report-detail-${key || "undated"}`;
            return <Fragment key={key}>
              <tr className="report-row" role="row">
                <th scope="row" role="rowheader">
                  <button className="report-group" type="button" aria-expanded={isOpen} aria-controls={isOpen ? detailId : undefined} onClick={() => setExpanded(isOpen ? null : key)}>
                    <span className="report-chevron"><Icon name="chevron" size={14} /></span>
                    <span><strong>{periodLabel(key, period)}</strong><small>{labels.transactionCount(number.format(group.length))}</small></span>
                  </button>
                </th>
                {[total.income, total.expense, total.net, total.transfer].map((value, index) => <td key={columns[index]} role="cell">
                  <span className="report-cell-label" aria-hidden="true">{columns[index]}</span>
                  <strong className={index === 0 ? "income" : index === 1 ? "expense" : undefined}>{taka(value)}</strong>
                </td>)}
              </tr>
              {isOpen && <tr className="report-detail" role="row"><td colSpan={5} role="cell">
                <div id={detailId}>
                  <h3>{labels.transactions}</h3>
                  <TransactionTable entries={group} empty="" />
                </div>
              </td></tr>}
            </Fragment>;
          })}</tbody>
        </table> : <div className="empty" role="status"><span><Icon name="report" size={22} /></span><p>{labels.noInRange}</p></div>}
      </section>
    </>}
  </div>;
}

export default function MoneyCalculator() {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      return localStorage.getItem(preferenceKey) === "en" ? "en" : "bn";
    } catch {
      return "bn";
    }
  });

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = ledgerLocale[language].labels.brand;
    try {
      localStorage.setItem(preferenceKey, language);
    } catch {
      // The language remains active for the current session when storage is unavailable.
    }
  }, [language]);

  return <LanguageContext.Provider value={{ language, setLanguage }}><Calculator /></LanguageContext.Provider>;
}

function Calculator() {
  const { labels } = useLocale();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [signInPending, setSignInPending] = useState(false);
  const [authError, setAuthError] = useState<"auth/unauthorized-domain" | "other" | null>(null);
  useEffect(() => onAuthStateChanged(auth, setUser), []);

  async function login() {
    setAuthError(null);
    setSignInPending(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setAuthError(error instanceof FirebaseError && error.code === "auth/unauthorized-domain" ? error.code : "other");
    } finally {
      setSignInPending(false);
    }
  }

  if (user === undefined) return <main className="session-loading">
    <div className="session-loading-card">
      <div className="session-emblem" aria-hidden="true">
        <span className="session-orbit" />
        <span className="session-mark"><Icon name="logo" size={36} /></span>
      </div>
      <h1>{labels.brand}</h1>
      <p role="status">{labels.restoringSession}</p>
      <span className="session-progress" aria-hidden="true" />
    </div>
  </main>;
  if (user) return <Dashboard key={user.uid} user={user} />;
  return <main className="login">
    <div className="login-wrap">
      <section className="login-intro">
        <Brand />
        <div>
          <h1>{labels.loginHeading}</h1>
          <p>{labels.loginDescription}</p>
        </div>
        <div className="login-features">
          <span><Icon name="cash" />{labels.viewBalance}</span>
          <span><Icon name="report" />{labels.getReports}</span>
        </div>
      </section>
      <section className="login-card">
        <div className="login-card-header"><span className="entry-icon transfer"><Icon name="logo" size={23} /></span><LanguagePicker /></div>
        <h2>{labels.welcome}</h2>
        <p>{labels.loginPrompt}</p>
        <button className="button primary" disabled={signInPending} aria-busy={signInPending} onClick={login}>
          {signInPending && <span className="spinner" aria-hidden="true" />}
          {signInPending ? labels.waiting : labels.login}
        </button>
        {authError && <p className="alert" role="alert">
          {authError === "auth/unauthorized-domain" ? labels.loginDomainNotAllowed(window.location.hostname) : labels.loginFailed}
        </p>}
      </section>
    </div>
  </main>;
}

function Dashboard({ user }: { user: User }) {
  const { labels, categoryLabel, displayDate, taka, number } = useLocale();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [notice, setNotice] = useState<"saved" | "deleted" | "profileSaved" | null>(null);
  const [view, setView] = useState<View>("overview");
  const [filterKind, setFilterKind] = useState<Kind | "">("");
  const [filterAccount, setFilterAccount] = useState<Account | "">("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [kind, setKind] = useState<Kind>("expense");
  const [account, setAccount] = useState<Account>("cash");
  const [destination, setDestination] = useState<Account>("bank");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [category, setCategory] = useState("");
  const [today, setToday] = useState(() => bangladeshDateKey(new Date()));
  const [date, setDate] = useState(today);
  const [saveError, setSaveError] = useState<"invalidAmount" | "invalidTransfer" | "saveFailed" | "available" | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const editor = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const entryCollection = useMemo(() => collection(db, "users", user.uid, "entries"), [user.uid]);

  useEffect(() => onSnapshot(query(entryCollection, orderBy("date", "desc")), snapshot => {
    setEntries(snapshot.docs.map(item => ({ ...item.data(), id: item.id } as Entry)));
    setLoadError(false);
    setLoading(false);
  }, () => {
    setLoadError(true);
    setLoading(false);
  }), [entryCollection]);

  const totals = useMemo(() => summarize(entries), [entries]);
  const monthTotals = useMemo(() => summarize(entries.filter(entry => entry.date.startsWith(today.slice(0, 7)))), [entries, today]);
  const filtered = useMemo(() => {
    const term = search.trim().normalize().toLocaleLowerCase();
    const matches = entries.filter(entry =>
      (!filterKind || entry.kind === filterKind) &&
      (!filterAccount || entry.account === filterAccount || transferDestination(entry) === filterAccount));
    if (!term) return matches;
    return matches.filter(entry => {
      const translatedFields = Object.values(ledgerLocale).flatMap(locale => [
        locale.categoryLabel(entry.category), locale.labels.kinds[entry.kind], locale.describeAccount(entry),
      ]);
      return [entry.note, entry.date, ...translatedFields].join(" ").normalize().toLocaleLowerCase().includes(term);
    });
  }, [entries, filterAccount, filterKind, search]);
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const emptyText = loadError ? labels.notAvailable : labels.noTransactions;

  function navigate(next: View) {
    mobileMenu.current?.close();
    setView(next);
    window.scrollTo(0, 0);
  }

  function logout() {
    mobileMenu.current?.close();
    setLogoutError(false);
    void signOut(auth).catch(() => setLogoutError(true));
  }

  function openEditor() {
    setKind("expense");
    setAccount("cash");
    setDestination("bank");
    setAmount("");
    setNote("");
    setCategory("");
    setDate(today);
    setSaveError(null);
    editor.current?.showModal();
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loading || loadError) return;
    setSaveError(null);
    const normalized = amount.trim().replace(/[০-৯]/g, digit => String("০১২৩৪৫৬৭৮৯".indexOf(digit)));
    const value = Number(normalized);
    if (!hasDate(date) || !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized) || !Number.isSafeInteger(Math.round(value * 100)) || value <= 0) {
      setSaveError("invalidAmount");
      return;
    }
    if (kind === "transfer" && account === destination) {
      setSaveError("invalidTransfer");
      return;
    }
    if (kind !== "income" && value > totals[account]) {
      setSaveError("available");
      return;
    }
    setSaving(true);
    try {
      await addDoc(entryCollection, {
        kind, account, amount: Math.round(value * 100) / 100, note: note.trim(), date,
        ...(kind === "transfer" ? { toAccount: destination } : {}),
        ...(category ? { category } : {}),
      });
      editor.current?.close();
      setNotice("saved");
    } catch {
      setSaveError("saveFailed");
    } finally {
      setSaving(false);
    }
  }

  async function removeEntry() {
    if (!removing || deleting) return;
    setDeleting(true);
    setDeleteError(false);
    try {
      await deleteDoc(doc(entryCollection, removing.id));
      confirmation.current?.close();
      setNotice("deleted");
    } catch {
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  }

  return <div className={`dashboard view-${view}`}>
    <header className="account-header">
      <div className="account-header-inner">
        <div className="account-header-leading">
          <button type="button" className="icon-button mobile-menu-trigger" aria-label={labels.openMenu} aria-haspopup="dialog" aria-controls="mobile-menu" onClick={() => mobileMenu.current?.showModal()}>
            <Icon name="menu" />
          </button>
          <BangladeshClock today={today} onDateChange={setToday} />
        </div>
        <div className="account-header-actions">
          <LanguagePicker compact />
          <UserProfile user={user} labels={labels} number={number} onSaved={() => setNotice("profileSaved")} />
        </div>
      </div>
    </header>
    <aside className="sidebar">
      <SidebarContent view={view} onNavigate={navigate} onSignOut={logout} />
    </aside>
    <dialog className="sidebar mobile-menu" id="mobile-menu" ref={mobileMenu} aria-label={labels.navigation}>
      <SidebarContent view={view} onNavigate={navigate} onSignOut={logout} onClose={() => mobileMenu.current?.close()} />
    </dialog>
    <main className="workspace">
      <header className="work-header">
        <div><h1>{labels[view]}</h1><p>{labels[`${view}Description`]}</p></div>
        <button type="button" className="button primary" onClick={openEditor} disabled={loading || Boolean(loadError)}><Icon name="plus" size={20} />{labels.newEntry}</button>
      </header>
      {loadError && <p className="alert" role="alert">{labels.loadFailed}</p>}
      {logoutError && <p className="alert" role="alert">{labels.logoutFailed}</p>}
      {notice && <div className="notice" role="status">{labels[notice]}<button aria-label={labels.closeMessage} className="icon-button" onClick={() => setNotice(null)}><Icon name="close" size={17} /></button></div>}

      {loading && <div className="panel ledger-loading" role="status">
        <span className="entry-icon transfer" aria-hidden="true"><span className="spinner" /></span>
        <p>{labels.loading}</p>
      </div>}

      {!loading && view === "overview" && <>
        <div className="overview-top">
          <section className="balance">
            <span className="balance-icon"><Icon name="logo" size={23} /></span>
            <div><span className="balance-label">{labels.balance}</span><strong className="balance-amount">{loadError ? "—" : taka(totals.net)}</strong></div>
            <div className="balance-accounts">
              {accounts.map(item => <div key={item}>
                <Icon name={item} size={19} />
                <div><span>{labels[`${item}Balance`]}</span><strong>{loadError ? "—" : taka(totals[item])}</strong></div>
              </div>)}
            </div>
          </section>
          <section className="panel month-summary" aria-label={labels.thisMonth}>
            <h2>{labels.thisMonth}</h2>
            <div><span className="entry-icon income"><Icon name="income" /></span><span>{labels.monthlyIncome}</span><strong>{loadError ? "—" : taka(monthTotals.income)}</strong></div>
            <div><span className="entry-icon expense"><Icon name="expense" /></span><span>{labels.monthlyExpense}</span><strong>{loadError ? "—" : taka(monthTotals.expense)}</strong></div>
            <div><span className="entry-icon transfer"><Icon name="logo" /></span><span>{labels.netChange}</span><strong>{loadError ? "—" : taka(monthTotals.net)}</strong></div>
          </section>
        </div>
        {!loadError && <Trend entries={entries} today={today} />}
        <section className="panel">
          <div className="panel-heading"><div><h2>{labels.recent}</h2></div><button className="text-button" onClick={() => navigate("transactions")}>{labels.viewAll}<Icon name="chevron" size={15} /></button></div>
          <TransactionTable entries={entries.slice(0, 5)} empty={emptyText} />
        </section>
      </>}

      {!loading && view === "transactions" && <section className="panel">
        <div className="panel-heading"><div><h2>{labels.transactionList}</h2><p>{labels.transactionCount(number.format(filtered.length))}</p></div></div>
        <div className="filters">
          <label className="search">{labels.search}<span><Icon name="search" size={18} /><input placeholder={labels.searchPlaceholder} type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></span></label>
          <label>{labels.kind}<select value={filterKind} onChange={event => { setFilterKind(event.target.value as Kind | ""); setPage(0); }}><option value="">{labels.allKinds}</option>{kinds.map(item => <option key={item} value={item}>{labels.kinds[item]}</option>)}</select></label>
          <label>{labels.account}<select value={filterAccount} onChange={event => { setFilterAccount(event.target.value as Account | ""); setPage(0); }}>
            <option value="">{labels.allAccounts}</option>
            {accounts.map(item => <option key={item} value={item}>{labels.accounts[item]}</option>)}
          </select></label>
        </div>
        <TransactionTable entries={filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)}
          empty={entries.length ? labels.noMatches : emptyText}
          onDelete={entry => { setRemoving(entry); setDeleteError(false); confirmation.current?.showModal(); }} />
        {lastPage > 0 && <div className="pagination">
          <button className="button secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{labels.prevPage}</button>
          <span>{number.format(currentPage + 1)} / {number.format(lastPage + 1)}</span>
          <button className="button secondary" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>{labels.nextPage}</button>
        </div>}
      </section>}

      {!loading && !loadError && view === "calendar" && <Calendar entries={entries} today={today} />}
      {!loading && view === "reports" && <Report entries={loadError ? [] : entries} />}

      <dialog className="entry-dialog" ref={editor} aria-labelledby="entry-title" onCancel={event => { if (saving) event.preventDefault(); }}>
        <form className="dialog-body" onSubmit={saveEntry}>
          <div className="dialog-header"><h2 id="entry-title">{labels.newEntry}</h2><button className="icon-button" type="button" aria-label={labels.close} disabled={saving} onClick={() => editor.current?.close()}><Icon name="close" /></button></div>
          <fieldset disabled={saving}>
            <legend className="sr-only">{labels.details}</legend>
            <div className="kind-picker" role="group" aria-label={labels.transactionKind}>
              {kinds.map(item => <button key={item} type="button" aria-pressed={kind === item} onClick={() => { setKind(item); setCategory(""); }}><Icon name={item} size={18} />{labels.kinds[item]}</button>)}
            </div>
            <div className="form-grid">
              <label>{labels.amount} (৳)<input inputMode="decimal" required placeholder={labels.amountPlaceholder} value={amount} onChange={event => setAmount(event.target.value)} /></label>
              <label>{labels.date}<DateInput required value={date} onChange={event => setDate(event.target.value)} /></label>
              <label>{kind === "transfer" ? labels.fromAccount : labels.account}<select value={account} onChange={event => {
                const next = event.target.value as Account;
                if (next === destination) setDestination(account);
                setAccount(next);
              }}>
                {accounts.map(item => <option key={item} value={item}>{labels.accounts[item]}</option>)}
              </select></label>
              {kind === "transfer" ? <label>{labels.toAccount}<select value={destination} onChange={event => setDestination(event.target.value as Account)}>
                {accounts.filter(item => item !== account).map(item => <option key={item} value={item}>{labels.accounts[item]}</option>)}
              </select></label> :
                <label>{labels.category}<select value={category} onChange={event => setCategory(event.target.value)}><option value="">{labels.chooseCategory}</option>{categories[kind].map(item => <option key={item} value={item}>{categoryLabel(item)}</option>)}</select></label>}
              <label className="wide">{labels.note}<input value={note} maxLength={250} placeholder={labels.optional} onChange={event => setNote(event.target.value)} /></label>
            </div>
          </fieldset>
          {saveError && <p className="alert" role="alert">{saveError === "available" ? labels.available(labels.accounts[account], taka(totals[account])) : labels[saveError]}</p>}
          <div className="dialog-actions"><button className="button secondary" disabled={saving} type="button" onClick={() => editor.current?.close()}>{labels.cancel}</button><button className="button primary" disabled={saving} type="submit">{saving ? labels.saving : labels.save}</button></div>
        </form>
      </dialog>
      <dialog ref={confirmation} aria-labelledby="delete-title" onClose={() => setRemoving(null)} onCancel={event => { if (deleting) event.preventDefault(); }}>
        <div className="dialog-body">
          <div className="dialog-header"><h2 id="delete-title">{labels.deleteQuestion}</h2></div>
          {removing && <p>{removing.note || labels.kinds[removing.kind]} · {taka(removing.amount)} · {displayDate(removing.date)}</p>}
          {deleteError && <p className="alert" role="alert">{labels.deleteFailed}</p>}
          <div className="dialog-actions"><button className="button secondary" autoFocus disabled={deleting} onClick={() => confirmation.current?.close()}>{labels.cancel}</button><button className="button danger" disabled={deleting} onClick={removeEntry}>{deleting ? labels.deleting : labels.delete}</button></div>
        </div>
      </dialog>
    </main>
  </div>;
}
