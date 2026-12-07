// The public website (its photos live there). Set NEXT_PUBLIC_SITE_URL to override, e.g. http://localhost:3000 locally
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://casasagawebsite.vercel.app").replace(/\/$/, "");

// Website images are stored as "/images/x.jpg" — they live in the website's public folder
export const imgSrc = (p) => (!p ? "" : /^(https?:|data:|blob:)/.test(p) ? p : `${SITE_URL}${p.startsWith("/") ? "" : "/"}${p}`);

export const formatINR = (n) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export const nightsBetween = (a, b) => (a && b && b > a ? Math.round((new Date(b) - new Date(a)) / 86400000) : 0);

export const fmtDate = (d) =>
  d ? new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

export const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export const waGuest = (phone, text = "") => {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) digits = "91" + digits;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
};

export const BOOKING_STATUSES = [
  { id: "pending", label: "Pending" },
  { id: "confirmed", label: "Confirmed" },
  { id: "checked-in", label: "Checked in" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];
export const BOOKING_SOURCES = ["website", "instagram", "facebook", "google", "whatsapp", "phone", "walk-in", "referral", "other"];
// Where a booking came from — label and colour for each
export const SOURCE_INFO = {
  website: { label: "Website", color: "#8f6a1f" },
  instagram: { label: "Instagram", color: "#c13584" },
  facebook: { label: "Facebook", color: "#1877f2" },
  google: { label: "Google", color: "#1a8f4a" },
  whatsapp: { label: "WhatsApp", color: "#128c4b" },
  phone: { label: "Phone call", color: "#4a1826" },
  "walk-in": { label: "Walk-in", color: "#6b5a52" },
  referral: { label: "Referral", color: "#7a4fd1" },
  other: { label: "Other", color: "#7d6a63" },
};
export const sourceLabel = (s) => SOURCE_INFO[s]?.label || (s ? s[0].toUpperCase() + s.slice(1) : "—");
export const PAYMENT_MODES = [
  { id: "", label: "—" },
  { id: "cash", label: "Cash" },
  { id: "upi", label: "UPI" },
  { id: "card", label: "Card" },
  { id: "bank-transfer", label: "Bank transfer" },
  { id: "razorpay", label: "Razorpay (online)" },
  { id: "other", label: "Other" },
];
// Bookings that take up a room (a suite is full once these fill its inventory)
export const HOLDING = ["pending", "confirmed", "checked-in"];
// A website booking whose guest never finished paying online — its room is no longer held
export const unpaidExpired = (b) => b.status === "pending" && b.paymentStatus === "awaiting" && !!b.holdUntil && new Date(b.holdUntil) < new Date();
// A website booking still waiting for its online payment — not shown in the admin panel
// (the server leaves these out too; this also covers an older server)
export const awaitingPayment = (b) => b.status === "pending" && b.paymentStatus === "awaiting";
export const holdsRoom = (b) => HOLDING.includes(b.status) && !unpaidExpired(b);
export const addDays = (d, n) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);
// A suite's price for one night: the price set for that date (Calendar → Prices), else its usual price
export const priceOn = (suite, d) => suite?.datePrices?.find((p) => p.date === d)?.price ?? suite?.price ?? 0;
// The price of each night of [checkIn, checkOut) — same as the backend's nightlyRates
export function nightlyPrices(suite, checkIn, checkOut) {
  const out = [];
  if (!suite || !checkIn || !checkOut || checkOut <= checkIn) return out;
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) out.push({ date: d, price: priceOn(suite, d) });
  return out;
}
// Nights at different prices, for a bill: "24 Dec ₹5,000 · 25 Dec ₹8,000"; "" when every night costs the same
export const nightRatesText = (nightRates = []) =>
  new Set(nightRates.map((n) => n.price)).size > 1
    ? nightRates.map((n) => `${new Date(n.date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })} ${formatINR(n.price)}`).join(" · ")
    : "";
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
export const statusLabel = (list, id) => list.find((s) => s.id === id)?.label || id;

// Bookings that count towards revenue
export const EARNING = ["confirmed", "checked-in", "completed"];

export const byOrder = (a, b) => (a.order || 0) - (b.order || 0);

export const STATUS_TONE = {
  pending: "warn", confirmed: "ok", "checked-in": "info", completed: "neutral", cancelled: "bad",
};

// Media: uploaded/linked videos (.mp4 .webm .mov) and YouTube links
export const youtubeId = (src) => /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(src || "")?.[1] || null;
export const isVideo = (src) => /\.(mp4|webm|mov)(\?|#|$)/i.test(src || "") || !!youtubeId(src);
export const videoThumb = (src) => (youtubeId(src) ? `https://img.youtube.com/vi/${youtubeId(src)}/hqdefault.jpg` : null);

// A suite's name for display: "Tulum" → "Tulum Suite"; a name that already says what it is
// ("1 Bedroom Flat") stays as it is. Same rule as the website.
const ROOM_TYPE = /\s(Suite|Flat|Room|Villa|Apartment|Cottage|Studio|Penthouse)$/i;
export const nameParts = (name = "") => {
  const m = ROOM_TYPE.exec(name);
  return m ? [name.slice(0, m.index), m[1]] : [name, "Suite"];
};
export const fullName = (name) => nameParts(name).join(" ");
