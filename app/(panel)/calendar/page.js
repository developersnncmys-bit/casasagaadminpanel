"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import BlockForm, { blockCovers, blockDates, blockLabel } from "@/components/BlockForm";
import DateInput from "@/components/DateInput";
import { Badge, DeleteButton, Field, Loading, PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { api, useCollection, useSettings } from "@/lib/api";
import { BOOKING_STATUSES, STATUS_TONE, addDays, byOrder, fmtDate, formatINR, fullName, holdsRoom, nightsBetween, plural, priceOn, statusLabel, todayISO } from "@/lib/format";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const monthKey = (d) => d.slice(0, 7);
const monthTitle = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const shiftMonth = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const dayTitle = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const shortDay = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const firstName = (n = "") => n.trim().split(/\s+/)[0];

// The 6-week grid (Monday first) that covers a month
function monthGrid(ym) {
  const first = `${ym}-01`;
  const weekday = (new Date(first + "T00:00:00").getDay() + 6) % 7; // 0 = Monday
  const start = addDays(first, -weekday);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

// Nights with their own price, joined into runs of the same price: [{ from, to, price }]
function priceRuns(datePrices = [], from) {
  const runs = [];
  for (const p of datePrices.filter((x) => x.date >= from)) {
    const last = runs[runs.length - 1];
    if (last && last.price === p.price && addDays(last.to, 1) === p.date) last.to = p.date;
    else runs.push({ from: p.date, to: p.date, price: p.price });
  }
  return runs;
}

// Days of the week, Monday first (the number is JavaScript's: 0 = Sunday)
const WEEK = [
  { n: 1, short: "Mon" }, { n: 2, short: "Tue" }, { n: 3, short: "Wed" }, { n: 4, short: "Thu" },
  { n: 5, short: "Fri" }, { n: 6, short: "Sat" }, { n: 0, short: "Sun" },
];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const weekday = (d) => new Date(d + "T00:00:00Z").getUTCDay();

// The ways to change prices in the Prices view
const PRICE_MODES = [
  { id: "set", label: "Set the price to (₹)" },
  { id: "up-pct", label: "Increase usual price by (%)" },
  { id: "down-pct", label: "Decrease usual price by (%)" },
  { id: "up-amt", label: "Increase usual price by (₹)" },
  { id: "down-amt", label: "Decrease usual price by (₹)" },
  { id: "usual", label: "Back to the usual price" },
];
// A suite's new nightly price for a mode and value; null = its usual price
function newPriceFor(suite, mode, value) {
  const v = Number(value) || 0;
  const base = suite.price || 0;
  if (mode === "usual") return null;
  if (mode === "set") return Math.round(v);
  if (mode === "up-pct") return Math.round(base * (1 + v / 100));
  if (mode === "down-pct") return Math.round(base * (1 - v / 100));
  if (mode === "up-amt") return Math.round(base + v);
  return Math.round(base - v);
}

/**
 * Month calendar with three views:
 * - Bookings: rooms free each night and who checks in, with the picked day's guests beside it
 * - Block dates: tap the first and last night to close them; blocked nights show in red
 * - Prices: one suite's price each night; tap the first and last night to set a different price
 */
export default function Calendar() {
  const router = useRouter();
  const { items: bookings, error } = useCollection("bookings");
  const { items: suites, setItems: setSuites } = useCollection("suites");
  // Prices view form: how to change the price, by how much, and on which days of the week (0 = Sunday)
  const [pf, setPf] = useState({ mode: "set", value: "", days: ALL_DAYS });
  const [priceError, setPriceError] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);
  const { settings } = useSettings();
  const { items: loadedBlocks, error: blocksError, save: saveBlock, remove: removeBlock } = useCollection("blocks");
  // If blocked dates can't be loaded (e.g. an older server), the calendar still opens without them
  const blocks = loadedBlocks || (blocksError ? [] : null);
  const toast = useToast();
  const today = todayISO();
  const [view, setView] = useState("bookings"); // "bookings" | "block" | "prices"
  const [blocking, setBlocking] = useState(null); // the Block dates form's starting values
  const [ym, setYm] = useState(monthKey(today));
  const [day, setDay] = useState(today);
  const [show, setShow] = useState("all"); // "all", "loc:<id>" or a suite id
  const [sel, setSel] = useState({ from: "", to: "" }); // nights picked to block

  const grid = useMemo(() => monthGrid(ym), [ym]);

  if (!bookings || !suites || !blocks) return <Loading error={error} />;

  const locations = settings?.locations || [];
  const sortedSuites = [...suites].sort(byOrder);
  const suiteOf = (id) => suites.find((s) => s.id === id);
  const locName = (id) => locations.find((l) => l.id === suiteOf(id)?.location)?.name;
  const inView = (s) => show === "all" || (show.startsWith("loc:") ? s?.location === show.slice(4) : s?.id === show);
  const shownSuites = suites.filter((s) => inView(s) && s.active !== false);
  const list = bookings.filter((b) => b.status !== "cancelled" && inView(suiteOf(b.suite)));
  const holding = list.filter(holdsRoom);

  const blocksOn = (d) => blocks.filter((b) => b.from <= d && d <= b.to && shownSuites.some((s) => blockCovers(b, s)));
  // Rooms of one suite closed by blocks on a night (a block closes `rooms` rooms, or all of them)
  const blockedRooms = (s, d) => {
    const inv = s.inventory || 1;
    return Math.min(inv, blocks.filter((b) => b.from <= d && d <= b.to && blockCovers(b, s)).reduce((n, b) => n + (b.rooms || inv), 0));
  };
  const totalRooms = shownSuites.reduce((t, s) => t + (s.inventory || 1), 0);
  // Rooms still free on a night: rooms − bookings − blocked
  const freeOn = (d) =>
    shownSuites.reduce((t, s) => {
      const inv = s.inventory || 1;
      const booked = holding.filter((b) => b.suite === s.id && b.checkIn <= d && d < b.checkOut).length;
      return t + Math.max(inv - booked - blockedRooms(s, d), 0);
    }, 0);
  const level = (free) => (free === 0 ? "full" : free <= Math.max(1, Math.floor(totalRooms * 0.3)) ? "low" : "ok");

  const onDay = (d) => ({
    arriving: list.filter((b) => b.checkIn === d),
    staying: list.filter((b) => b.checkIn < d && d < b.checkOut),
    leaving: list.filter((b) => b.checkOut === d),
  });
  const upcomingBlocks = [...blocks].filter((b) => b.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  const unblock = async (b) => {
    await removeBlock(b.id);
    toast(`Unblocked ${blockDates(b)}.`);
  };
  // Short words for a block inside a day box: "JP Nagar 7th Phase · 5 rooms", "Tulum Suite", "All"
  const blockTag = (b) => {
    let what;
    if (b.suites?.length) what = fullName(suiteOf(b.suites[0])?.name || b.suites[0]) + (b.suites.length > 1 ? ` +${b.suites.length - 1}` : "");
    else if (b.location) what = locations.find((l) => l.id === b.location)?.name || b.location;
    else what = "Everything";
    return b.rooms ? `${what} · ${plural(b.rooms, "room")}` : what;
  };

  const goMonth = (next) => {
    setYm(next);
    setDay(monthKey(today) === next ? today : `${next}-01`);
  };
  const open = (b) => router.push(`/bookings?open=${b.id}`);
  const toPanel = () => {
    // On phones and tablets the panel is below the calendar — bring it into view
    if (window.innerWidth <= 1200) setTimeout(() => document.querySelector(".cal3-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  // Prices view: the suites whose prices change — one suite, a property's suites, or all of them
  const priceSuites = suiteOf(show) ? [suiteOf(show)] : [...shownSuites].sort(byOrder);
  const single = priceSuites.length === 1 ? priceSuites[0] : null;
  const scopeName = single
    ? fullName(single.name)
    : show.startsWith("loc:")
      ? `${locations.find((l) => l.id === show.slice(4))?.name || "This property"} · ${plural(priceSuites.length, "suite")}`
      : `All properties · ${plural(priceSuites.length, "suite")}`;
  const lastSel = sel.to || sel.from;
  // Picked nights that fall on the chosen days of the week
  const priceNights = [];
  if (sel.from) for (let d = sel.from; d <= lastSel; d = addDays(d, 1)) if (pf.days.includes(weekday(d))) priceNights.push(d);
  const newPrices = priceSuites.map((s) => ({ suite: s, price: newPriceFor(s, pf.mode, pf.value) }));

  // Block / Prices view: the first tap picks the first night, the second the last night;
  // then the block form opens, or the price form is ready
  const pickNight = (d) => {
    if (d < today) return;
    if (!sel.from || sel.to || d < sel.from) {
      setSel({ from: d, to: "" });
      if (view === "prices" && single && pf.mode === "set") setPf((f) => ({ ...f, value: String(priceOn(single, d)) }));
      setPriceError("");
      toPanel();
      return;
    }
    setSel({ from: sel.from, to: d });
    if (view === "block") setBlocking({ from: sel.from, to: d, scope: show });
  };
  const inSel = (d) => sel.from && d >= sel.from && d <= lastSel && (view !== "prices" || pf.days.includes(weekday(d)));
  const switchView = (v) => {
    setView(v);
    setSel({ from: "", to: "" });
    setPriceError("");
  };
  // The date boxes in the Prices form
  const setFrom = (v) => setSel((s) => ({ from: v, to: s.to && s.to < v ? v : s.to || v }));
  const setTo = (v) => setSel((s) => ({ from: s.from || v, to: v }));
  const toggleDay = (n) => setPf((f) => ({ ...f, days: f.days.includes(n) ? f.days.filter((x) => x !== n) : [...f.days, n] }));

  // Applies the price form to every suite in view, for the picked nights on the chosen days
  const applyPrices = async () => {
    if (!sel.from) return setPriceError("Choose the first night.");
    if (!priceNights.length) return setPriceError("None of the picked nights fall on the chosen days.");
    if (pf.mode !== "usual") {
      if (!(Number(pf.value) > 0)) return setPriceError(pf.mode === "set" ? "Enter the nightly price." : "Enter how much to change the price by.");
      const tooLow = newPrices.find((p) => p.price < 1);
      if (tooLow) return setPriceError(`That makes the ${fullName(tooLow.suite.name)} cost less than ₹1.`);
    }
    setSavingPrice(true);
    setPriceError("");
    try {
      const weekdays = pf.days.length === 7 ? undefined : pf.days;
      const saved = await Promise.all(
        newPrices.map(({ suite, price }) =>
          api(`/api/suites/${suite.id}/date-prices`, { method: "PUT", body: { from: sel.from, to: lastSel, price, weekdays } }),
        ),
      );
      setSuites((list) => list.map((s) => saved.find((x) => x.id === s.id) || s));
      const when = sel.from === lastSel ? shortDay(sel.from) : `${shortDay(sel.from)} → ${shortDay(lastSel)}`;
      toast(
        pf.mode === "usual"
          ? `${scopeName}: ${when} back to the usual price.`
          : `${scopeName}: new price for ${plural(priceNights.length, "night")} (${when}).`,
      );
      setSel({ from: "", to: "" });
    } catch (e) {
      setPriceError(e.message);
    } finally {
      setSavingPrice(false);
    }
  };

  // Puts one suite's run of special prices back to its usual price
  const clearRun = async (suite, run) => {
    try {
      const saved = await api(`/api/suites/${suite.id}/date-prices`, { method: "PUT", body: { from: run.from, to: run.to, price: null } });
      setSuites((list) => list.map((s) => (s.id === saved.id ? saved : s)));
      toast(`${fullName(suite.name)}: ${run.from === run.to ? shortDay(run.from) : `${shortDay(run.from)} → ${shortDay(run.to)}`} back to the usual ${formatINR(suite.price)}.`);
    } catch (e) {
      toast(e.message, "error");
    }
  };

  const picked = onDay(day);
  const pickedBlocks = blocksOn(day);

  const guestCard = (b) => (
    <li key={b.id}>
      <button className="cal3-guest" onClick={() => open(b)} style={{ "--accent": suiteOf(b.suite)?.accent || "#b8892f" }}>
        <span className="cal3-guest-top">
          <strong>{b.name}</strong>
          <Badge tone={STATUS_TONE[b.status]}>{statusLabel(BOOKING_STATUSES, b.status)}</Badge>
        </span>
        <span className="muted small">
          {fullName(b.suiteName || suiteOf(b.suite)?.name || b.suite)}
          {locName(b.suite) ? ` · ${locName(b.suite)}` : ""}
        </span>
        <span className="small">
          {shortDay(b.checkIn)} → {shortDay(b.checkOut)} ·{" "}
          {plural(nightsBetween(b.checkIn, b.checkOut), "night")} · {plural(Number(b.guests) || 0, "guest")}
        </span>
      </button>
    </li>
  );
  const group = (title, tone, rows, empty) => (
    <div className="cal3-group">
      <h3 className={`cal3-group-title ${tone}`}>{title} <span>{rows.length}</span></h3>
      {rows.length ? <ul className="cal3-guests">{rows.map(guestCard)}</ul> : <p className="muted small">{empty}</p>}
    </div>
  );

  const nightsSel = sel.from ? nightsBetween(sel.from, sel.to || sel.from) + 1 : 0;

  return (
    <>
      <PageHeader title="Calendar" subtitle={view === "block" ? "Close nights so nobody can book them" : view === "prices" ? "Set a different price for particular nights" : "Rooms free each night and who is checking in"}>
        <button className="btn btn-ghost" onClick={() => router.push(`/bookings?new=1&checkIn=${day >= today ? day : today}`)}>
          <Icon name="plus" size={15} /> New booking
        </button>
      </PageHeader>

      <div className="cal3-tabs" role="tablist">
        <button role="tab" aria-selected={view === "bookings"} className={view === "bookings" ? "on" : ""} onClick={() => switchView("bookings")}>
          <Icon name="calendar" size={17} /> Bookings
        </button>
        <button role="tab" aria-selected={view === "block"} className={`blk ${view === "block" ? "on" : ""}`} onClick={() => switchView("block")} disabled={!!blocksError}>
          <Icon name="x" size={17} /> Block dates
          {upcomingBlocks.length > 0 && <span className="cal3-tab-count">{upcomingBlocks.length}</span>}
        </button>
        <button role="tab" aria-selected={view === "prices"} className={`prc ${view === "prices" ? "on" : ""}`} onClick={() => switchView("prices")} disabled={!suites.length}>
          <Icon name="rupee" size={17} /> Prices
        </button>
      </div>

      <div className="cal3-bar panel">
        <div className="cal3-month">
          <button className="icon-btn" onClick={() => goMonth(shiftMonth(ym, -1))} aria-label="Previous month">‹</button>
          <strong>{monthTitle(ym)}</strong>
          <button className="icon-btn" onClick={() => goMonth(shiftMonth(ym, 1))} aria-label="Next month">›</button>
          <button className="btn btn-ghost btn-sm" onClick={() => goMonth(monthKey(today))}>Today</button>
        </div>
        <select value={show} onChange={(e) => setShow(e.target.value)} className="select-sm cal3-show" aria-label="Which suites to show">
          <option value="all">All properties</option>
          <optgroup label="Property">
            {locations.map((l) => <option key={l.id} value={`loc:${l.id}`}>{l.name}</option>)}
          </optgroup>
          <optgroup label="One suite / flat">
            {sortedSuites.map((s) => (
              <option key={s.id} value={s.id}>{fullName(s.name)}{locations.length > 1 ? ` — ${locations.find((l) => l.id === s.location)?.name || ""}` : ""}</option>
            ))}
          </optgroup>
        </select>
      </div>

      {view === "block" && (
        <p className="cal3-hint">
          <Icon name="x" size={15} />
          {!sel.from
            ? "Tap the first night you want to close, then the last night."
            : !sel.to
              ? `First night: ${shortDay(sel.from)}. Now tap the last night (or the same day for one night).`
              : `${shortDay(sel.from)} → ${shortDay(sel.to)} picked.`}
        </p>
      )}
      {view === "prices" && (
        <p className="cal3-hint prc">
          <Icon name="rupee" size={15} />
          {!priceSuites.length
            ? "No suites here — choose another property or suite above."
            : !sel.from
              ? `${scopeName}: tap the first night to change on the calendar (or type the dates beside it), then the last night.`
              : !sel.to
                ? `First night: ${shortDay(sel.from)}. Now tap the last night — or the same day again for one night.`
                : `${shortDay(sel.from)} → ${shortDay(sel.to)} · ${plural(priceNights.length, "night")} picked. Set the price beside the calendar.`}
        </p>
      )}

      <div className="cal3">
        <div className={`panel cal3-grid ${view === "block" ? "mode-block" : view === "prices" ? "mode-block mode-price" : ""}`}>
          {WEEKDAYS.map((w) => (
            <div key={w} className="cal3-head">{w}</div>
          ))}
          {grid.map((d) => {
            const outside = monthKey(d) !== ym;
            const dayBlocks = blocksOn(d);
            const past = d < today;
            const cls = ["cal3-day", outside && "outside", past && "past", d === today && "is-today", dayBlocks.length && "blocked"];

            if (view === "prices") {
              // One suite: its price that night. Several: how many have a special price that night
              const price = single ? priceOn(single, d) : 0;
              const changed = single ? (price !== single.price ? [single] : []) : priceSuites.filter((s) => priceOn(s, d) !== s.price);
              const higher = changed.length > 0 && changed.every((s) => priceOn(s, d) > s.price);
              const lower = changed.length > 0 && changed.every((s) => priceOn(s, d) < s.price);
              const selected = inSel(d);
              return (
                <button
                  type="button"
                  key={d}
                  className={[...cls.filter((c) => c !== "blocked"), changed.length && "special", selected && "is-sel", sel.from && !sel.to && d === sel.from && "is-first"].filter(Boolean).join(" ")}
                  onClick={() => pickNight(d)}
                  disabled={past}
                  aria-pressed={!!selected}
                  aria-label={`${dayTitle(d)}: ${single ? formatINR(price) : `${changed.length} of ${priceSuites.length} suites with a special price`}`}
                >
                  <span className="cal3-top">
                    <span className="cal3-num">{Number(d.slice(8))}</span>
                    {selected && <span className="cal3-tick" aria-hidden="true">✓</span>}
                  </span>
                  {single ? (
                    <span className={`cal3-price ${changed.length ? (higher ? "up" : "down") : ""}`}>{formatINR(price)}</span>
                  ) : changed.length > 0 ? (
                    <span className={`cal3-price ${higher ? "up" : lower ? "down" : "mixed"}`}>{changed.length} of {priceSuites.length} changed</span>
                  ) : (
                    !past && <span className="cal3-price">Usual</span>
                  )}
                </button>
              );
            }

            if (view === "block") {
              return (
                <button
                  type="button"
                  key={d}
                  className={[...cls, inSel(d) && "is-sel", d === sel.from && "sel-start", d === (sel.to || sel.from) && "sel-end"].filter(Boolean).join(" ")}
                  onClick={() => pickNight(d)}
                  disabled={past}
                  aria-label={`${dayTitle(d)}${dayBlocks.length ? ", blocked" : ""}`}
                >
                  <span className="cal3-num">{Number(d.slice(8))}</span>
                  <span className="cal3-tags">
                    {dayBlocks.slice(0, 2).map((b) => <span key={b.id} className="cal3-blk-tag">{blockTag(b)}</span>)}
                    {dayBlocks.length > 2 && <span className="cal3-more">+{dayBlocks.length - 2} more</span>}
                  </span>
                </button>
              );
            }

            const free = freeOn(d);
            const { arriving } = onDay(d);
            return (
              <button
                type="button"
                key={d}
                className={[...cls, d === day && "is-picked"].filter(Boolean).join(" ")}
                onClick={() => {
                  setDay(d);
                  if (outside) setYm(monthKey(d));
                  toPanel();
                }}
                aria-label={`${dayTitle(d)}: ${free} of ${totalRooms} rooms free, ${arriving.length} checking in${dayBlocks.length ? ", some rooms blocked" : ""}`}
                aria-pressed={d === day}
              >
                <span className="cal3-top">
                  <span className="cal3-num">{Number(d.slice(8))}</span>
                  {dayBlocks.length > 0 && <span className="cal3-blk-dot" title="Some rooms blocked">Blocked</span>}
                </span>
                {!past && totalRooms > 0 && (
                  <span className={`cal3-free ${level(free)}`}>
                    <span className="cal3-meter"><i style={{ width: `${((totalRooms - free) / totalRooms) * 100}%` }} /></span>
                    <span className="cal3-free-text">{free === 0 ? "Full" : <><b>{free}</b><em> free</em></>}</span>
                  </span>
                )}
                {arriving.length > 0 && (
                  <span className="cal3-arrivals">
                    {arriving.slice(0, 2).map((b) => (
                      <span key={b.id} className="cal3-arr" style={{ "--accent": suiteOf(b.suite)?.accent || "#b8892f" }}>{firstName(b.name)}</span>
                    ))}
                    {arriving.length > 2 && <span className="cal3-more">+{arriving.length - 2} more</span>}
                    <span className="cal3-arr-count">{arriving.length} in</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {view === "bookings" ? (
          <aside className="panel cal3-panel">
            <p className="eyebrow">{day === today ? "Today" : day < today ? "Past day" : "Upcoming"}</p>
            <h2 className="cal3-title">{dayTitle(day)}</h2>
            <div className="cal3-stats">
              <div className={`free ${level(freeOn(day))}`}><strong>{freeOn(day)}<small>/{totalRooms}</small></strong><span>Rooms free</span></div>
              <div className="in"><strong>{picked.arriving.length}</strong><span>Check-ins</span></div>
              <div className="out"><strong>{picked.leaving.length}</strong><span>Check-outs</span></div>
            </div>

            {pickedBlocks.map((b) => (
              <div key={b.id} className="cal3-blocked">
                <span>
                  <strong>Blocked</strong> · {blockLabel(b, suites, locations)}
                  <span className="muted small"> · {blockDates(b)}{b.reason ? ` · ${b.reason}` : ""}</span>
                </span>
                <DeleteButton small label="Unblock" onConfirm={() => unblock(b)} />
              </div>
            ))}

            {group("Checking in", "in", picked.arriving, "No check-ins.")}
            {group("Checking out", "out", picked.leaving, "No check-outs.")}
            {group("In the house", "stay", picked.staying, "Nobody else staying.")}

            <div className="cal3-actions">
              {day >= today && (
                <button className="btn btn-gold btn-sm" onClick={() => router.push(`/bookings?new=1&checkIn=${day}${show !== "all" && !show.startsWith("loc:") ? `&suite=${show}` : ""}`)}>
                  <Icon name="plus" size={15} /> Book this day
                </button>
              )}
              {day >= today && (
                <button className="btn btn-ghost btn-sm" onClick={() => setBlocking({ from: day, to: day, scope: show })} disabled={!!blocksError}>
                  <Icon name="x" size={15} /> Block this day
                </button>
              )}
            </div>
          </aside>
        ) : view === "prices" ? (
          <aside className="panel cal3-panel">
            <p className="eyebrow">Prices · {scopeName}</p>
            <p className="muted small cal3-price-intro">
              {single ? `Usual price ${formatINR(single.price)} a night. ` : "Each suite keeps its own usual price. "}
              Nights with a different price show in colour — the website and new bookings use them.
            </p>

            <form
              className="cal3-price-form"
              onSubmit={(e) => {
                e.preventDefault();
                applyPrices();
              }}
            >
              <div className="cal3-price-dates">
                <Field label="First night">
                  <DateInput value={sel.from} min={today} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label="Last night">
                  <DateInput value={lastSel} min={sel.from || today} onChange={(e) => setTo(e.target.value)} />
                </Field>
              </div>

              <div className="field">
                <span className="field-label">Days of the week</span>
                <div className="cal3-days" role="group" aria-label="Days of the week">
                  {WEEK.map((w) => (
                    <button type="button" key={w.n} className={pf.days.includes(w.n) ? "on" : ""} aria-pressed={pf.days.includes(w.n)} onClick={() => toggleDay(w.n)}>
                      {w.short}
                    </button>
                  ))}
                </div>
                <div className="cal3-day-quick">
                  <button type="button" onClick={() => setPf((f) => ({ ...f, days: ALL_DAYS }))}>Every day</button>
                  <button type="button" onClick={() => setPf((f) => ({ ...f, days: [5, 6] }))}>Fri &amp; Sat nights</button>
                  <button type="button" onClick={() => setPf((f) => ({ ...f, days: [0, 1, 2, 3, 4] }))}>Sun – Thu nights</button>
                </div>
              </div>

              <Field label="Change">
                <select value={pf.mode} onChange={(e) => setPf((f) => ({ ...f, mode: e.target.value, value: e.target.value === "set" && single ? String(single.price) : "" }))}>
                  {PRICE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </Field>
              {pf.mode !== "usual" && (
                <Field label={PRICE_MODES.find((m) => m.id === pf.mode)?.label}>
                  <input type="number" min="1" step="1" value={pf.value} onChange={(e) => setPf((f) => ({ ...f, value: e.target.value }))} placeholder={pf.mode.endsWith("pct") ? "e.g. 20" : "e.g. 12000"} />
                </Field>
              )}

              {sel.from && priceSuites.length > 0 && (
                <div className="cal3-preview">
                  <p className="small">
                    <strong>{plural(priceNights.length, "night")}</strong>
                    {sel.from === lastSel ? ` · ${shortDay(sel.from)}` : ` · ${shortDay(sel.from)} → ${shortDay(lastSel)}`}
                    {pf.days.length < 7 ? ` · ${WEEK.filter((w) => pf.days.includes(w.n)).map((w) => w.short).join(", ")} only` : ""}
                  </p>
                  <ul>
                    {newPrices.map(({ suite, price }) => (
                      <li key={suite.id}>
                        <span>{fullName(suite.name)}</span>
                        <span>
                          <s className="muted">{formatINR(suite.price)}</s> →{" "}
                          <b className={price === null || price === suite.price ? "" : price > suite.price ? "up" : "down"}>
                            {price === null ? `${formatINR(suite.price)} (usual)` : pf.mode !== "set" || Number(pf.value) > 0 ? formatINR(price) : "—"}
                          </b>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {priceError && <p className="error-text">{priceError}</p>}
              <div className="cal3-actions">
                <button type="submit" className="btn btn-gold btn-sm" disabled={savingPrice || !sel.from || !priceSuites.length}>
                  {savingPrice ? "Saving…" : pf.mode === "usual" ? "Reset prices" : "Save prices"}
                </button>
                {sel.from && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSel({ from: "", to: "" })}>Clear dates</button>}
              </div>
            </form>

            {(() => {
              const withRuns = priceSuites.map((s) => ({ suite: s, runs: priceRuns(s.datePrices, today) })).filter((x) => x.runs.length);
              const count = withRuns.reduce((t, x) => t + x.runs.length, 0);
              return (
                <>
                  <h3 className="cal3-group-title prc">Special prices <span>{count}</span></h3>
                  {count ? (
                    withRuns.map(({ suite, runs }) => (
                      <div key={suite.id} className="cal3-runs">
                        {!single && <p className="cal3-runs-suite">{fullName(suite.name)} <span className="muted small">· usually {formatINR(suite.price)}</span></p>}
                        <ul className="cal3-block-list prc">
                          {runs.map((r) => (
                            <li key={r.from}>
                              <button type="button" className="cal3-block-when" onClick={() => setYm(monthKey(r.from))} title="Show on the calendar">
                                <strong>{r.from === r.to ? shortDay(r.from) : `${shortDay(r.from)} → ${shortDay(r.to)}`}</strong>
                                <span className="muted small">{formatINR(r.price)} a night{single ? ` · usually ${formatINR(suite.price)}` : ""}</span>
                              </button>
                              <DeleteButton small label="Remove" onConfirm={() => clearRun(suite, r)} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))
                  ) : (
                    <p className="muted small">No special prices — every night is at the usual price.</p>
                  )}
                </>
              );
            })()}
          </aside>
        ) : (
          <aside className="panel cal3-panel">
            <p className="eyebrow">Block dates</p>
            <ol className="cal3-steps">
              <li className={sel.from ? "done" : "now"}><span>1</span> First night{sel.from && <b>{shortDay(sel.from)}</b>}</li>
              <li className={sel.to ? "done" : sel.from ? "now" : ""}><span>2</span> Last night{sel.to && <b>{shortDay(sel.to)}</b>}</li>
              <li className={sel.to ? "now" : ""}><span>3</span> Choose rooms &amp; save</li>
            </ol>
            {sel.from && (
              <div className="cal3-actions">
                <button className="btn btn-gold btn-sm cal3-btn-blk" onClick={() => setBlocking({ from: sel.from, to: sel.to || sel.from, scope: show })}>
                  Block {plural(nightsSel, "night")}…
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setSel({ from: "", to: "" })}>Clear</button>
              </div>
            )}

            <h3 className="cal3-group-title blk">Blocked dates <span>{upcomingBlocks.length}</span></h3>
            {upcomingBlocks.length ? (
              <ul className="cal3-block-list">
                {upcomingBlocks.map((b) => (
                  <li key={b.id}>
                    <button type="button" className="cal3-block-when" onClick={() => setYm(monthKey(b.from))} title="Show on the calendar">
                      <strong>{blockDates(b)}</strong>
                      <span className="muted small">{blockLabel(b, suites, locations)}{b.reason ? ` · ${b.reason}` : ""}</span>
                    </button>
                    <DeleteButton small label="Unblock" onConfirm={() => unblock(b)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Nothing blocked. Blocked nights can&apos;t be booked on the website or here.</p>
            )}
          </aside>
        )}
      </div>

      {view === "bookings" && (
        <div className="cal3-legend">
          <span><i className="ok" /> Plenty free</span>
          <span><i className="low" /> Few rooms left</span>
          <span><i className="full" /> Full</span>
          <span><i className="arr" /> Name = guest checking in</span>
          <span><i className="blk" /> Some rooms blocked</span>
        </div>
      )}
      {view === "prices" && (
        <div className="cal3-legend">
          <span><span className="cal3-price up">₹</span> Higher than usual</span>
          <span><span className="cal3-price down">₹</span> Lower than usual</span>
          <span><span className="cal3-price">₹</span> Usual price</span>
          <span><span className="cal3-tick">✓</span> Picked night</span>
        </div>
      )}

      {blocking && (
        <BlockForm
          initial={blocking}
          suites={suites}
          locations={locations}
          onClose={() => setBlocking(null)}
          onSave={async (data) => {
            const saved = await saveBlock(data);
            setBlocking(null);
            setSel({ from: "", to: "" });
            toast(`Blocked ${blockDates(saved)} · ${blockLabel(saved, suites, locations)}.`);
          }}
        />
      )}
    </>
  );
}
