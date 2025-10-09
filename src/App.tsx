import React, { useEffect, useMemo, useState, useCallback } from "react";
import {
  Download, Save, Calendar as CalendarIcon, Trash2, Printer, Upload,
  Sun, Moon, Copy, Clock, Share2, CloudUpload, CloudDownload, Smartphone
} from "lucide-react";
import { supabase } from "./lib/supabase";

/* ---------- Types ---------- */
type Cell = { text: string; color?: string };
type DayData = { [time: string]: Cell };
type DataMap = { [dayIndex: number]: DayData };

type Week = {
  label: string;          // ex: "Semaine A"
  startDateISO?: string;  // lundi de la semaine (YYYY-MM-DD) pour l’export ICS
  data: DataMap;
};

type QuickLabel = {
  id: string;
  title: string;
  durationMin: number;
  color: string;               // 'red' | 'blue' | ...
  template?: string;           // texte de base (facultatif)
};

/* ---------- Utils ---------- */
function toMinutes(hhmm: string) { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; }
function toHHMM(minutes: number) { const h = Math.floor(minutes / 60); const m = minutes % 60; return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`; }
function uuid() { return (crypto as any)?.randomUUID ? (crypto as any).randomUUID() : Math.random().toString(36).slice(2); }

/* ---------- Constantes ---------- */
const DAYS = ["Lundi","Mardi","Mercredi","Jeudi","Vendredi","Samedi","Dimanche"];

// Jours de repos : Lundi (0) et Dimanche (6)
const REST_DAYS = new Set<number>([0, 6]);
const isRestDay = (i: number) => REST_DAYS.has(i);

const DEFAULTS = { ete: { start: "04:00", end: "22:30" }, hiver: { start: "05:00", end: "21:30" } };
const STORAGE_KEY_V3 = "imam_schedule_v3"; // stockage courant
const STORAGE_KEY_V2 = "imam_schedule_v2"; // pour migration

/* Déclencheurs “prière” → rouge auto */
const PRAYER_WORDS = ["fajr","dhuhr","dohr","zuhr","asr","maghrib","maghreb","isha","‘isha","icha","jumu","joumoua","jumu'ah","joumou'a"];

/* Palette manuelle */
const COLOR_PALETTE = [
  { name: "Aucune", value: "" },
  { name: "Rouge",  value: "red" },
  { name: "Bleu",   value: "blue" },
  { name: "Vert",   value: "green" },
  { name: "Jaune",  value: "yellow" },
  { name: "Violet", value: "purple" },
  { name: "Gris",   value: "gray" },
  { name: "Orange", value: "orange" },
] as const;

/* Couleurs (inline) – fiables partout */
const CELL_STYLE: Record<string, { bg: string; border: string }> = {
  red:    { bg: "#fef2f2", border: "#f87171" },
  blue:   { bg: "#eff6ff", border: "#60a5fa" },
  green:  { bg: "#f0fdf4", border: "#34d399" },
  yellow: { bg: "#fefce8", border: "#facc15" },
  purple: { bg: "#faf5ff", border: "#a78bfa" },
  gray:   { bg: "#f9fafb", border: "#9ca3af" },
  orange: { bg: "#fff7ed", border: "#fb923c" },
};
const SWATCH: Record<string,string> = {
  red: "#ef4444", blue: "#3b82f6", green: "#22c55e", yellow: "#eab308",
  purple: "#a855f7", gray: "#9ca3af", orange: "#f97316",
};

/* Étiquettes paramétrables (par défaut) */
const DEFAULT_QUICK_LABELS: QuickLabel[] = [
  { id: uuid(), title: "Fajr",     durationMin: 30, color: "red",   template: "Fajr" },
  { id: uuid(), title: "Dhuhr",    durationMin: 30, color: "red",   template: "Dhuhr" },
  { id: uuid(), title: "Asr",      durationMin: 30, color: "red",   template: "Asr" },
  { id: uuid(), title: "Maghrib",  durationMin: 30, color: "red",   template: "Maghrib" },
  { id: uuid(), title: "Isha",     durationMin: 30, color: "red",   template: "Isha" },
  { id: uuid(), title: "Jumu'a",   durationMin: 60, color: "red",   template: "Jumu'a" },
  { id: uuid(), title: "Cours Tajwid", durationMin: 60, color: "blue",  template: "Cours Tajwid" },
  { id: uuid(), title: "Rendez-vous",  durationMin: 30, color: "green", template: "Rendez-vous" },
];

/* ---------- ICS ---------- */
function makeICS(week: Week, intervalMin: number): string {
  if (!week.startDateISO) {
    alert("Renseigne 'Semaine du (lundi)' avant d'exporter en ICS.");
    throw new Error("No startDateISO");
  }
  const base = new Date(week.startDateISO);
  base.setHours(0,0,0,0);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Imam Planning//FR",
    "CALSCALE:GREGORIAN",
  ];

  for (let di = 0; di < 7; di++) {
    const dayData = week.data[di] || {};
    const dayDate = new Date(base);
    dayDate.setDate(base.getDate() + di);

    const times = Object.keys(dayData).sort();
    for (const t of times) {
      const cell = dayData[t];
      if (!cell?.text) continue;

      const [hh, mm] = t.split(":").map(Number);
      const start = new Date(dayDate);
      start.setHours(hh, mm, 0, 0);
      const end = new Date(start.getTime() + intervalMin * 60000);

      const uid = `${start.getTime()}-${di}@imam-planning`;
      const dtstamp = toICSDate(new Date());
      const dtstart = toICSDate(start);
      const dtend = toICSDate(end);

      const summary = cell.text.split("\n")[0].replace(/\r/g,"");
      const desc = cell.text.replace(/\r/g,"\\n");

      lines.push(
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART:${dtstart}`,
        `DTEND:${dtend}`,
        `SUMMARY:${escapeICS(summary)}`,
        `DESCRIPTION:${escapeICS(desc)}`,
        "END:VEVENT"
      );
    }
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");

  function pad(n: number) { return String(n).padStart(2,"0"); }
  function toICSDate(d: Date) {
    return (
      d.getUTCFullYear() +
      pad(d.getUTCMonth()+1) +
      pad(d.getUTCDate()) + "T" +
      pad(d.getUTCHours()) +
      pad(d.getUTCMinutes()) +
      pad(d.getUTCSeconds()) + "Z"
    );
  }
  function escapeICS(s: string) {
    return s
      .replace(/\\/g,"\\\\")
      .replace(/;/g,"\\;")
      .replace(/,/g,"\\,")
      .replace(/\n/g,"\\n");
  }
}

export default function App() {
  const [imamName, setImamName] = useState("Imam Abdelhakim");
  const [isEte, setIsEte] = useState(true);
  const [start, setStart] = useState(DEFAULTS.ete.start);
  const [end, setEnd] = useState(DEFAULTS.ete.end);
  const [interval, setInterval] = useState(30);
  const [lastUpdated, setLastUpdated] = useState<string>("");

  // --- Multi-semaines ---
  const [weeks, setWeeks] = useState<Week[]>([{ label: "Semaine A", data: {} }]);
  const [weekIndex, setWeekIndex] = useState(0);
  const currentWeek = weeks[weekIndex] ?? weeks[0];
  const data = currentWeek?.data ?? {};

  const [activeCell, setActiveCell] = useState<{ day: number; time: string } | null>(null);
  const [cellText, setCellText] = useState("");
  const [cellColor, setCellColor] = useState<string>("");

  const [isMobileView, setIsMobileView] = useState<boolean>(false);
  const [dayMobile, setDayMobile] = useState<number>(0);
  const [autoPrayerRed, setAutoPrayerRed] = useState<boolean>(true);
  const readOnly = false;

  // Légende + couleur par défaut (verrou)
  const [defaultColor, setDefaultColor] = useState<string>("red");
  const [lockDefaultColor, setLockDefaultColor] = useState<boolean>(false);

  // --- Étiquettes paramétrables ---
  const [quickLabels, setQuickLabels] = useState<QuickLabel[]>(DEFAULT_QUICK_LABELS);
  const [editingQL, setEditingQL] = useState<QuickLabel | null>(null);

  // --- Cloud (Supabase) ---
  // id public = lecture seule, editId = secret d'édition
  const [publicId, setPublicId] = useState<string>("");
  const [editId, setEditId] = useState<string>("");
  const [cloudStatus, setCloudStatus] = useState<string>("");

  /* --- Helpers semaine --- */
  function updateWeekData(mutator: (prev: DataMap) => DataMap) {
    setWeeks(prev => {
      const copy = [...prev];
      const w = copy[weekIndex] ?? copy[0];
      copy[weekIndex] = { ...w, data: mutator(w.data) };
      return copy;
    });
  }
  function addWeek() {
    setWeeks(prev => [...prev, { label: `Semaine ${String.fromCharCode(65 + prev.length)}`, data: {} }]);
    setWeekIndex(weeks.length);
  }
  function duplicateWeek() {
    const src = weeks[weekIndex];
    if (!src) return;
    setWeeks(prev => [...prev, { label: `${src.label} (copie)`, data: JSON.parse(JSON.stringify(src.data)), startDateISO: src.startDateISO }]);
    setWeekIndex(weeks.length);
  }
  function deleteWeek() {
    if (weeks.length === 1) return alert("Au moins 1 semaine requise.");
    if (!confirm("Supprimer cette semaine ?")) return;
    setWeeks(prev => prev.filter((_, i) => i !== weekIndex));
    setWeekIndex(0);
  }

  /* Chargement local + migration v2 -> v3 */
  useEffect(() => {
    let raw = localStorage.getItem(STORAGE_KEY_V3);
    let parsed: any = null;

    if (raw) {
      try { parsed = JSON.parse(raw); } catch {}
    } else {
      // migration depuis v2
      const rawV2 = localStorage.getItem(STORAGE_KEY_V2);
      if (rawV2) {
        try { parsed = JSON.parse(rawV2); } catch {}
        if (parsed) {
          // migrer data -> weeks[0]
          const migrated: DataMap = {};
          Object.keys(parsed.data ?? {}).forEach((k) => {
            const di = Number(k); migrated[di] = {};
            const day = parsed.data[k] || {};
            Object.keys(day).forEach((time) => {
              const v = day[time]; migrated[di][time] = typeof v === "string" ? { text: v } : v;
            });
          });
          setWeeks([{ label: "Semaine A", data: migrated }]);
          setWeekIndex(0);
          setImamName(parsed.imamName ?? "Imam Abdelhakim");
          setIsEte(parsed.isEte ?? true);
          setStart(parsed.start ?? (parsed.isEte ? DEFAULTS.ete.start : DEFAULTS.hiver.start));
          setEnd(parsed.end ?? (parsed.isEte ? DEFAULTS.ete.end : DEFAULTS.hiver.end));
          setInterval(parsed.interval ?? 30);
          setDefaultColor(parsed.defaultColor ?? "red");
          setLockDefaultColor(parsed.lockDefaultColor ?? false);
          setQuickLabels(parsed.quickLabels ?? DEFAULT_QUICK_LABELS);
          if (window.innerWidth < 768) setIsMobileView(true);
          return;
        }
      }
    }

    if (parsed) {
      setImamName(parsed.imamName ?? "Imam Abdelhakim");
      setIsEte(parsed.isEte ?? true);
      setStart(parsed.start ?? (parsed.isEte ? DEFAULTS.ete.start : DEFAULTS.hiver.start));
      setEnd(parsed.end ?? (parsed.isEte ? DEFAULTS.ete.end : DEFAULTS.hiver.end));
      setInterval(parsed.interval ?? 30);
      setWeeks(parsed.weeks ?? [{ label: "Semaine A", data: {} }]);
      setWeekIndex(parsed.weekIndex ?? 0);
      setPublicId(parsed.publicId ?? "");
      setEditId(parsed.editId ?? "");
      setDefaultColor(parsed.defaultColor ?? "red");
      setLockDefaultColor(parsed.lockDefaultColor ?? false);
      setQuickLabels(parsed.quickLabels ?? DEFAULT_QUICK_LABELS);
    }

    if (window.innerWidth < 768) setIsMobileView(true);
  }, []);

  /* Lecture directe via URL ?id=...&edit=... */
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const id = p.get("id");
    const ed = p.get("edit");
    if (id) setPublicId(id);
    if (ed) setEditId(ed);
    // Chargement auto si un id est présent
    if (id && supabase) {
      (async () => {
        try { await loadFromCloud(); } catch {}
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Appliquer saison */
  useEffect(() => {
    if (isEte) { setStart(DEFAULTS.ete.start); setEnd(DEFAULTS.ete.end); }
    else { setStart(DEFAULTS.hiver.start); setEnd(DEFAULTS.hiver.end); }
  }, [isEte]);

  /* Autosave (inclut publicId + editId + quickLabels) */
  useEffect(() => {
    const payload = {
      imamName, isEte, start, end, interval,
      weeks, weekIndex,
      publicId, editId,
      defaultColor, lockDefaultColor,
      quickLabels,
    };
    localStorage.setItem(STORAGE_KEY_V3, JSON.stringify(payload));
  }, [imamName, isEte, start, end, interval, weeks, weekIndex, publicId, editId, defaultColor, lockDefaultColor, quickLabels]);

  /* Créneaux horaires */
  const times = useMemo(() => {
    const out: string[] = []; let t = toMinutes(start); const endMin = toMinutes(end);
    while (t <= endMin) { out.push(toHHMM(t)); t += interval; } return out;
  }, [start, end, interval]);

  /* Édition cellule */
  function openCell(day: number, time: string) {
    if (readOnly) return;
    if (isRestDay(day)) return; // pas d'édition sur jour de repos
    setActiveCell({ day, time });
    const existing = data?.[day]?.[time];
    setCellText(existing?.text ?? "");
    setCellColor(existing?.color ?? (lockDefaultColor ? defaultColor : ""));
  }
  function saveCell() {
    if (!activeCell) return;
    const { day, time } = activeCell;
    updateWeekData(prev => {
      const dayObj: DayData = { ...(prev[day] || {}) };
      const trimmed = cellText.trim();
      if (trimmed.length > 0) dayObj[time] = { text: trimmed, color: cellColor || undefined };
      else delete dayObj[time];
      return { ...prev, [day]: dayObj };
    });
    setActiveCell(null); setCellText(""); setCellColor("");
  }
  function clearDay(day: number) {
    if (readOnly || isRestDay(day)) return;
    updateWeekData(prev => ({ ...prev, [day]: {} }));
  }
  function duplicateDay(from: number, to: number) {
    if (readOnly || isRestDay(from) || isRestDay(to)) return;
    updateWeekData(prev => ({ ...prev, [to]: { ...(prev[from] || {}) } }));
  }
  function clearAll() {
    if (readOnly) return;
    if (!confirm("Vider toute la semaine ?")) return;
    updateWeekData(() => ({}));
  }

  /* Info boutons */
  function saveLocal() { alert("Déjà enregistré automatiquement 😉"); }
  function loadLocal() {
    const raw = localStorage.getItem(STORAGE_KEY_V3) || localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) return alert("Aucune sauvegarde locale trouvée.");
    try {
      const parsed = JSON.parse(raw);
      setImamName(parsed.imamName ?? ""); setIsEte(parsed.isEte ?? true);
      setStart(parsed.start ?? start); setEnd(parsed.end ?? end);
      setInterval(parsed.interval ?? interval);
      if (parsed.weeks) { setWeeks(parsed.weeks); setWeekIndex(parsed.weekIndex ?? 0); }
      else if (parsed.data) { setWeeks([{ label: "Semaine A", data: parsed.data }]); setWeekIndex(0); }
      setPublicId(parsed.publicId ?? "");
      setEditId(parsed.editId ?? "");
      setDefaultColor(parsed.defaultColor ?? "red");
      setLockDefaultColor(parsed.lockDefaultColor ?? false);
      setQuickLabels(parsed.quickLabels ?? DEFAULT_QUICK_LABELS);
      alert("Planning chargé (local).");
    } catch { alert("Erreur de chargement."); }
  }

  /* Import / Export JSON */
  function exportJSON() {
    const payload = {
      imamName, isEte, start, end, interval,
      weeks, weekIndex, publicId, editId,
      defaultColor, lockDefaultColor,
      quickLabels,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "planning_imam.json"; document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  }
  async function importJSON() {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "application/json";
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return;
      const text = await file.text();
      try {
        const parsed = JSON.parse(text);
        setImamName(parsed.imamName ?? ""); setIsEte(parsed.isEte ?? true);
        setStart(parsed.start ?? start); setEnd(parsed.end ?? end);
        setInterval(parsed.interval ?? interval);
        if (parsed.weeks) { setWeeks(parsed.weeks); setWeekIndex(parsed.weekIndex ?? 0); }
        else if (parsed.data) { setWeeks([{ label: "Semaine A", data: parsed.data }]); setWeekIndex(0); }
        setPublicId(parsed.publicId ?? "");
        setEditId(parsed.editId ?? "");
        setDefaultColor(parsed.defaultColor ?? "red");
        setLockDefaultColor(parsed.lockDefaultColor ?? false);
        setQuickLabels(parsed.quickLabels ?? DEFAULT_QUICK_LABELS);
        alert("Import JSON réussi ✅");
      } catch { alert("Fichier invalide."); }
    };
    input.click();
  }

  /* Export CSV / Impression / ICS */
  function exportCSV() {
    const rows: string[] = []; rows.push(["Jour","Heure","Tâche","Couleur"].join(","));
    DAYS.forEach((d, di) => {
      const dayData = data[di] || {};
      Object.keys(dayData).sort().forEach(time => {
        const cell = dayData[time];
        const txt = (cell.text || "").replaceAll("\n"," ").replaceAll(",", ";");
        rows.push([d, time, `"${txt}"`, cell.color || ""].join(","));
      });
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = `${currentWeek.label.replace(/\s+/g,"_")}_${isEte ? "ete" : "hiver"}.csv`; document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  }
  function exportICS() {
    try {
      const ics = makeICS(currentWeek, interval);
      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${currentWeek.label.replace(/\s+/g,"_")}.ics`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {}
  }
  function printView() { window.print(); }

  /* Prière ? + styles */
  function isPrayer(text: string) { const t = text.toLowerCase(); return PRAYER_WORDS.some(w => t.includes(w)); }
  function baseCellClass(hasText: boolean) {
    return "h-14 rounded-2xl border bg-white shadow-sm p-2 text-sm overflow-hidden cursor-pointer hover:border-slate-400 transition-colors print:h-10 print:rounded-md " +
      (hasText ? "border-slate-400" : "border-slate-200");
  }
  function cellStyle(cell?: Cell): React.CSSProperties {
    if (!cell || !cell.text) return {};
    if (autoPrayerRed && isPrayer(cell.text)) return { backgroundColor: CELL_STYLE.red.bg, borderColor: CELL_STYLE.red.border };
    if (cell.color && CELL_STYLE[cell.color]) { const c = CELL_STYLE[cell.color]; return { backgroundColor: c.bg, borderColor: c.border }; }
    return {};
  }

  /* -------- Étiquettes paramétrables : helpers -------- */
  function upsertQuickLabel(q: Partial<QuickLabel>, id?: string) {
    setQuickLabels(prev => {
      if (id) {
        return prev.map(x => x.id === id ? { ...x, ...q, id } as QuickLabel : x);
      }
      const nl: QuickLabel = {
        id: uuid(),
        title: (q.title ?? "Sans titre").trim(),
        durationMin: Number(q.durationMin) || 30,
        color: q.color || "blue",
        template: (q.template ?? q.title ?? "Étiquette").trim(),
      };
      return [...prev, nl];
    });
  }
  function removeQuickLabel(id: string) {
    setQuickLabels(prev => prev.filter(x => x.id !== id));
  }
  function applyQuickLabelAdvanced(lbl: QuickLabel) {
    if (!activeCell) return;
    const startM = toMinutes(activeCell.time);
    const endM = startM + (lbl.durationMin || 30);
    const base = (lbl.template || lbl.title || "").trim();
    const txt = `${base}\n${toHHMM(startM)}–${toHHMM(endM)}`;
    setCellText(txt);
    setCellColor(lbl.color || "");
  }

  /* -------- Cloud Supabase (avec ID public + secret d’édition) -------- */
  async function publishToCloud() {
    if (!supabase) { setCloudStatus("Supabase non configuré (.env manquant)"); return; }

    setCloudStatus("Publication en cours…");
    const payload = {
      imamName, isEte, start, end, interval,
      weeks, weekIndex, defaultColor, lockDefaultColor,
      quickLabels, // 👈 inclut dans le cloud
    };

    try {
      if (!publicId) {
        // 1ʳᵉ publication : INSERT → récupère id + edit_id
        const { data, error } = await supabase
          .from("plans")
          .insert({ label: imamName || "Planning Imam", content: payload })
          .select("id, edit_id, updated_at")
          .single();

        if (error) throw error;
        setPublicId(data.id);
        setEditId(data.edit_id);
        setCloudStatus(`Publié ✅ — ID public: ${data.id}`);
      } else {
        // Mise à jour sécurisée via RPC (RLS)
        const { error } = await supabase.rpc("update_plan_content", {
          p_id: publicId,
          p_edit_id: editId,
          p_content: payload,
        });

        if (error) { setCloudStatus("Erreur mise à jour : " + error.message); return; }
        setCloudStatus("Mise à jour en ligne ✅");
      }
    } catch (e: any) {
      setCloudStatus("Erreur: " + (e?.message || e));
    }
  }

  async function loadFromCloud() {
    if (!supabase) { setCloudStatus("Supabase non configuré (.env manquant)"); return; }
    if (!publicId) { setCloudStatus("Entrer l’ID public pour charger"); return; }

    setCloudStatus("Chargement…");
    try {
      const { data, error } = await supabase
        .from("plans")
        .select("content, updated_at")
        .eq("id", publicId)
        .single();

      if (error) throw error;
      const c = typeof data.content === "string" ? JSON.parse(data.content) : data.content;

      // recharge l’état
      setImamName(c.imamName ?? ""); setIsEte(c.isEte ?? true);
      setStart(c.start ?? start); setEnd(c.end ?? end);
      setInterval(c.interval ?? interval);
      setWeeks(c.weeks ?? [{ label: "Semaine A", data: {} }]);
      setWeekIndex(c.weekIndex ?? 0);
      setDefaultColor(c.defaultColor ?? "red");
      setLockDefaultColor(c.lockDefaultColor ?? false);
      setQuickLabels(c.quickLabels ?? DEFAULT_QUICK_LABELS);

      setCloudStatus("Chargé depuis le cloud ✅");
    } catch (e: any) {
      setCloudStatus("Erreur: " + (e?.message || e));
    }
  }

  /* Étiquettes rapides “fixes” (prières) – on garde si tu veux */
  function applyQuickLabel(label: "Fajr"|"Dhuhr"|"Asr"|"Maghrib"|"Isha"|"Jumu'a") {
    if (!activeCell) return;
    const startM = toMinutes(activeCell.time);
    const endM = startM + 30; // par défaut 30 min
    const txt = `${label}\n${toHHMM(startM)}–${toHHMM(endM)}`;
    setCellText(txt);
    setCellColor("red");
  }
// === Fonctions Cloud Supabase ===


// === Fonctions Cloud Supabase (au sein du composant) ===
const saveCloud = useCallback(async () => {
  if (!publicId || !editId) {
    alert("⚠️ Aucun ID Supabase configuré. Remplis les champs ID public et Secret d’édition.");
    return;
  }

  try {
    // On sauvegarde toutes les semaines + quelques infos utiles
    const payload = JSON.stringify({
      weeks,
      settings: {
        imamName,
        isEte,
        start,
        end,
        interval,
      },
      meta: { lastUpdated: new Date().toISOString() },
    });

    const { error } = await supabase
      .from("plans")
      .update({ content: payload, updated_at: new Date().toISOString() })
      .eq("id", publicId)
      .eq("edit_id", editId);

    if (error) throw error;

    setLastUpdated(new Date().toLocaleString());
    alert("✅ Planning exporté vers le Cloud !");
  } catch (err) {
    console.error("Erreur Cloud export:", err);
    alert("❌ Erreur lors de l’export Cloud !");
  }
}, [weeks, imamName, isEte, start, end, interval, publicId, editId]);

const loadCloud = useCallback(async () => {
  if (!publicId) {
    alert("⚠️ Aucun ID Supabase configuré. Remplis le champ ID public.");
    return;
  }

  try {
    const { data: record, error } = await supabase
      .from("plans")
      .select("content, updated_at")
      .eq("id", publicId)
      .single();

    if (error) throw error;
    if (!record?.content) {
      alert("❌ Aucun contenu trouvé sur le Cloud !");
      return;
    }

    const parsed: any = JSON.parse(record.content);

    // Cas 1 : nouvelle structure → on a directement "weeks"
    if (parsed?.weeks) {
      setWeeks(parsed.weeks);
    }
    // Cas 2 : ancien export (compat) → seulement "data" : on l’injecte dans la semaine courante
    else if (parsed?.data) {
      setWeeks(prev => {
        const copy = [...prev];
        const current = copy[weekIndex] ?? { label: "Semaine A", data: {} };
        copy[weekIndex] = { ...current, data: parsed.data };
        return copy;
      });
    }

    if (record?.updated_at) {
      setLastUpdated(new Date(record.updated_at).toLocaleString());
    }

    alert("✅ Planning importé depuis le Cloud !");
  } catch (err) {
    console.error("Erreur Cloud import:", err);
    alert("❌ Erreur lors de l’import Cloud !");
  }
}, [publicId, weekIndex]);

  /* ---------- Rendu ---------- */
  return (
    <div className="min-h-screen bg-slate-50 p-3 md:p-6">
      <div className="max-w-7xl mx-auto space-y-3 md:space-y-4">
        {/* --- En-tête mosquée (admin) --- */}
        <div className="bg-white border rounded-2xl shadow-sm p-4 mb-3 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-3">
            <img
              src="/mosquee-logo.png"
              alt="Centre Tariq Ibn Ziyad"
              className="h-12 w-auto object-contain"
              onError={(e)=>{ (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
            <div>
              <h1 className="text-xl md:text-2xl font-bold tracking-tight">Centre Tariq Ibn Ziyad</h1>
              <p className="text-slate-600 text-sm">
                Pôle cultuel — Outil d’édition du planning {imamName ? <>• Imam {imamName}</> : null}
              </p>
            </div>
          </div>
        </div>

        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl md:text-3xl font-bold tracking-tight">
              Planning hebdomadaire — {imamName || "Imam"}
            </h1>
            <p className="text-slate-600 text-sm md:text-base">
              7j/7 • {isEte ? "Été" : "Hiver"} • {start} → {end} • Pas de {interval} min
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:gap-3">
            {/* Semaine active */}
            <div className="flex items-center gap-2">
              <select
                value={weekIndex}
                onChange={e => setWeekIndex(Number(e.target.value))}
                className="px-2 py-1 rounded border text-sm"
                title="Semaine active"
              >
                {weeks.map((w, i) => (
                  <option key={i} value={i}>{w.label}</option>
                ))}
              </select>
              <button onClick={addWeek} className="px-2 py-1 rounded border text-xs">+ Semaine</button>
              <button onClick={duplicateWeek} className="px-2 py-1 rounded border text-xs">Dupliquer</button>
              <button onClick={deleteWeek} className="px-2 py-1 rounded border text-xs">Supprimer</button>
            </div>

            {/* Fichier */}
            <button onClick={loadLocal} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm"><Upload className="h-4 w-4 mr-2" />Charger</button>
            <button onClick={saveLocal} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm"><Save className="h-4 w-4 mr-2" />Sauvegarder</button>
            <button onClick={exportJSON} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm"><Download className="h-4 w-4 mr-2" />Exporter JSON</button>
            <button onClick={importJSON} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm"><Upload className="h-4 w-4 mr-2" />Importer JSON</button>
            {/* === Importer / Exporter Cloud === */}
			<button
			onClick={loadCloud}
			className="inline-flex items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2 text-white hover:bg-red-700"
			title="Importer depuis le cloud (Supabase)"
			>
				🔴 Importer Cloud
			</button>

			<button
			onClick={saveCloud}
			className="inline-flex items-center justify-center gap-2 rounded-md bg-green-600 px-4 py-2 text-white hover:bg-green-700"
				title="Exporter vers le cloud (Supabase)"
				>
				🟢 Exporter Cloud
			</button>

			<button onClick={exportCSV} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm"><Download className="h-4 w-4 mr-2" />Exporter CSV</button>
            <button onClick={exportICS} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm">Exporter ICS</button>
            <button onClick={printView} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs md:text-sm"><Printer className="h-4 w-4 mr-2" />Imprimer</button>
			{/* Affichage de la dernière mise à jour */}
			<div className="ml-auto text-xs text-slate-500">
				{lastUpdated ? `Dernière mise à jour : ${lastUpdated}` : "—"}
				</div>
          </div>
        </div>

        {/* Légende + couleur par défaut */}
        <div className="bg-white border rounded-2xl shadow-sm p-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">Légende :</span>
            <LegendItem color="red"    label="Prières" />
            <LegendItem color="blue"   label="Cours" />
            <LegendItem color="green"  label="Conférence" />
            <LegendItem color="yellow" label="Tybian" />
            <LegendItem color="purple" label="RDV/Conversions" />
            <LegendItem color="gray"   label="Divers" />
            <LegendItem color="orange" label="Interventions" />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-sm">Couleur par défaut :</span>
            {COLOR_PALETTE.filter(c=>c.value!=="").map(c => (
              <button key={c.value}
                onClick={()=> setDefaultColor(c.value)}
                className={"px-2 py-1 rounded border text-xs inline-flex items-center gap-2 " + (defaultColor===c.value ? "border-black" : "")}>
                <span className="inline-block w-3 h-3 rounded-full" style={{ backgroundColor: SWATCH[c.value] }}></span>
                {c.name}
              </button>
            ))}
            <label className="ml-2 text-sm inline-flex items-center gap-2">
              <input type="checkbox" checked={lockDefaultColor} onChange={(e)=>setLockDefaultColor(e.target.checked)} />
              Verrouiller sur nouvelles cases
            </label>
          </div>
        </div>

        {/* Paramètres */}
        <div className="bg-white border rounded-2xl shadow-sm">
          <div className="px-4 py-3 border-b flex items-center gap-2 font-semibold">
            <CalendarIcon className="h-5 w-5" /> Paramètres
          </div>
          <div className="p-4 grid md:grid-cols-4 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Nom de l&apos;imam</label>
              <input value={imamName} onChange={(e) => setImamName(e.target.value)} className="w-full px-3 py-2 rounded-lg border shadow-sm text-sm" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Saison</label>
              <div className="flex items-center gap-3 rounded-2xl border p-2">
                <Sun className={`h-5 w-5 ${isEte ? "" : "opacity-40"}`} />
                <label className="inline-flex items-center cursor-pointer select-none">
                  <input type="checkbox" checked={isEte} onChange={(e)=>setIsEte(e.target.checked)} className="sr-only" />
                  <span className="relative w-12 h-6 bg-slate-300 rounded-full">
                    <span className={"absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition " + (isEte ? "translate-x-6" : "")}></span>
                  </span>
                  <span className="ml-2 text-sm text-slate-600">{isEte ? "Été (04:00–22:30)" : "Hiver (05:00–21:30)"}</span>
                </label>
                <Moon className={`h-5 w-5 ${!isEte ? "" : "opacity-40"}`} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Début</label>
              <input type="time" value={start} onChange={(e)=>setStart(e.target.value)} step={300} className="w-full px-3 py-2 rounded-lg border shadow-sm text-sm" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Fin</label>
              <input type="time" value={end} onChange={(e)=>setEnd(e.target.value)} step={300} className="w-full px-3 py-2 rounded-lg border shadow-sm text-sm" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium inline-flex items-center gap-2"><Clock className="h-4 w-4" /> Pas (minutes)</label>
              <select value={String(interval)} onChange={(e)=>setInterval(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border shadow-sm text-sm">
                <option value="15">15</option><option value="30">30</option><option value="60">60</option>
              </select>
            </div>

            {/* Date de début de semaine (pour ICS) */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Semaine du (lundi)</label>
              <input
                type="date"
                value={currentWeek?.startDateISO ?? ""}
                onChange={e => {
                  const v = e.target.value || undefined;
                  setWeeks(prev => {
                    const copy = [...prev];
                    const w = copy[weekIndex] ?? copy[0];
                    copy[weekIndex] = { ...w, startDateISO: v };
                    return copy;
                  });
                }}
                className="w-full px-3 py-2 rounded-lg border shadow-sm text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium inline-flex items-center gap-2"><Smartphone className="h-4 w-4" /> Mode mobile simplifié</label>
              <label className="inline-flex items-center cursor-pointer select-none">
                <input type="checkbox" checked={isMobileView} onChange={(e)=>setIsMobileView(e.target.checked)} className="sr-only" />
                <span className="relative w-12 h-6 bg-slate-300 rounded-full">
                  <span className={"absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition " + (isMobileView ? "translate-x-6" : "")}></span>
                </span>
                <span className="ml-2 text-sm text-slate-600">{isMobileView ? "Activé" : "Désactivé"}</span>
              </label>
              {isMobileView && (
                <select value={dayMobile} onChange={(e)=>setDayMobile(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border shadow-sm text-sm">
                  {DAYS.map((d,i)=>(<option key={d} value={i}>{d}</option>))}
                </select>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Couleur auto pour les prières</label>
              <label className="inline-flex items-center cursor-pointer select-none">
                <input type="checkbox" checked={autoPrayerRed} onChange={(e)=>setAutoPrayerRed(e.target.checked)} className="sr-only" />
                <span className="relative w-12 h-6 bg-slate-300 rounded-full">
                  <span className={"absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition " + (autoPrayerRed ? "translate-x-6" : "")}></span>
                </span>
                <span className="ml-2 text-sm text-slate-600">{autoPrayerRed ? "Activé" : "Désactivé"}</span>
              </label>
              <div className="text-xs text-slate-500">Choisis aussi une couleur par défaut ci-dessus.</div>
            </div>

            {/* Cloud (Supabase) */}
            <div className="space-y-2 md:col-span-2">
              <label className="text-sm font-medium inline-flex items-center gap-2"><Share2 className="h-4 w-4" /> Partage en ligne (Supabase)</label>

              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  placeholder="ID public (lecture seule)"
                  value={publicId}
                  onChange={(e)=>setPublicId(e.target.value.trim())}
                  className="px-3 py-2 rounded-lg border shadow-sm text-sm"
                />
                <input
                  placeholder="Secret d’édition (edit_id)"
                  value={editId}
                  onChange={(e)=>setEditId(e.target.value.trim())}
                  className="px-3 py-2 rounded-lg border shadow-sm text-sm"
                />
              </div>

              <div className="flex gap-2">
                <button onClick={publishToCloud} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-sm"><CloudUpload className="h-4 w-4 mr-2" />Publier / Mettre à jour</button>
                <button onClick={loadFromCloud} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-sm"><CloudDownload className="h-4 w-4 mr-2" />Charger</button>
              </div>

              <div className="text-xs text-slate-600">{cloudStatus}</div>

              {publicId && (
                <div className="text-xs text-slate-600 space-y-1">
                  <div>🔗 Lien lecture seule : <code>{`${location.origin}/public?id=${publicId}`}</code></div>
                  {editId && (<div>✍️ Lien édition : <code>{`${location.origin}/?id=${publicId}&edit=${editId}`}</code></div>)}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={`${location.origin}/public?id=${publicId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center px-2 py-1 rounded border bg-white hover:bg-slate-50 shadow-sm text-xs"
                      title="Ouvrir la page publique en lecture seule"
                    >
                      Ouvrir la page publique
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        const url = `${location.origin}/public?id=${publicId}`;
                        try {
                          await navigator.clipboard.writeText(url);
                          setCloudStatus("Lien copié ✅");
                        } catch {
                          setCloudStatus("Impossible de copier le lien");
                        }
                      }}
                      className="inline-flex items-center px-2 py-1 rounded border bg-white hover:bg-slate-50 shadow-sm text-xs"
                    >
                      Copier le lien
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Gestion des étiquettes paramétrables */}
			{false && (
            <div className="md:col-span-4 bg-slate-50 rounded-xl p-3 border">
              <div className="font-semibold mb-2">Étiquettes paramétrables</div>

              <div className="space-y-2 mb-3">
                {quickLabels.map(q => (
                  <div key={q.id} className="flex flex-wrap items-center gap-2 bg-white border rounded-lg p-2">
                    <span className="inline-block w-3 h-3 rounded-full" style={{ background: SWATCH[q.color] || "#64748b" }} />
                    <span className="text-sm font-medium">{q.title}</span>
                    <span className="text-xs text-slate-500">• {q.durationMin} min</span>
                    <span className="text-xs text-slate-500">• {q.color}</span>
                    <div className="ml-auto flex gap-2">
                      <button className="px-2 py-1 rounded border text-xs" onClick={() => setEditingQL(q)}>Éditer</button>
                      <button className="px-2 py-1 rounded border text-xs text-red-600" onClick={() => removeQuickLabel(q.id)}>Supprimer</button>
                    </div>
                  </div>
                ))}
              </div>
				
              <QuickLabelForm
                value={editingQL}
                onCancel={() => setEditingQL(null)}
                onSubmit={(values) => {
                  upsertQuickLabel(values, editingQL?.id);
                  setEditingQL(null);
                }}
              />
            </div>
             )}
            <div className="space-y-2">
              <label className="text-sm font-medium">Actions générales</label>
              <div className="flex flex-wrap gap-2">
                <button onClick={clearAll} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-sm text-red-600 border-red-200"><Trash2 className="h-4 w-4 mr-2" />Tout vider</button>
              </div>
            </div>
          </div>
        </div>

        {/* Grille ou mobile */}
        {!isMobileView ? (
          <div
            className="grid gap-2 print:gap-1"
            style={{ gridTemplateColumns: "100px 0.4fr 1fr 1fr 1fr 1fr 1fr 0.4fr" }}
          >
            <div className="p-2 text-xs md:text-sm font-medium text-slate-500">Heures</div>
            {DAYS.map((d, di) => (
              <div key={d} className="p-2 text-xs md:text-sm font-semibold text-slate-700 flex items-center justify-between">
                <span>{d}</span>

                {!isRestDay(di) ? (
                  <div className="flex gap-1">
                    <button
                      onClick={() => duplicateDay(di, (di+1)%7)}
                      className="h-7 w-8 inline-flex items-center justify-center rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs"
                      title="Dupliquer vers le jour suivant"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => clearDay(di)}
                      className="h-7 w-8 inline-flex items-center justify-center rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-xs"
                      title="Vider la journée"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div />
                )}
              </div>
            ))}
            {/* heures */}
            <div className="space-y-1">
              {times.map((t) => (
                <div key={t} className="text-[11px] md:text-xs text-slate-500 h-14 flex items-start justify-end pr-2 pt-2 print:h-10">{t}</div>
              ))}
            </div>
            {/* jours */}
            {DAYS.map((d, di) => (
              <div key={d} className="space-y-1">
                {isRestDay(di) ? (
                  <div
                    className="rounded-2xl border bg-slate-50 text-slate-500 text-sm flex items-center justify-center"
                    style={{
                      minHeight: `${times.length * 56 + (times.length - 1) * 4}px`,
                      borderColor: "#e5e7eb",
                    }}
                    title={`${d} — Repos`}
                  >
                    Repos
                  </div>
                ) : (
                  times.map((t) => {
                    const cell = data?.[di]?.[t];
                    return (
                      <div
                        key={t}
                        className={baseCellClass(!!cell?.text)}
                        style={cellStyle(cell)}
                        onClick={() => openCell(di, t)}
                        title={`${d} ${t}`}
                      >
                        {cell?.text ? <div className="h-full whitespace-pre-wrap leading-snug">{cell.text}</div> : <span className="text-slate-300">—</span>}
                      </div>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <div className="text-sm font-semibold">{DAYS[dayMobile]}</div>
              <div className="flex gap-2">
                <button onClick={()=> setDayMobile((dayMobile+6)%7)} className="px-2 py-1 rounded border text-xs">◀</button>
                <button onClick={()=> setDayMobile((dayMobile+1)%7)} className="px-2 py-1 rounded border text-xs">▶</button>
              </div>
            </div>

            {isRestDay(dayMobile) ? (
              <div
                className="rounded-2xl border bg-slate-50 text-slate-500 text-sm flex items-center justify-center py-10"
                style={{ borderColor: "#e5e7eb" }}
              >
                Repos
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {times.map((t)=> {
                  const cell = data?.[dayMobile]?.[t];
                  return (
                    <div key={t} className="grid grid-cols-[80px,1fr] gap-2 items-start">
                      <div className="text-xs text-slate-500 pt-2">{t}</div>
                      <div
                        className={baseCellClass(!!cell?.text)}
                        style={cellStyle(cell)}
                        onClick={()=> openCell(dayMobile, t)}
                      >
                        {cell?.text ? <div className="whitespace-pre-wrap leading-snug">{cell.text}</div> : <span className="text-slate-300">—</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Éditeur de cellule */}
        {activeCell && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-4 mx-4">
              <div className="mb-2">
                <div className="text-lg font-semibold">Modifier — {DAYS[activeCell.day]} {activeCell.time}</div>
                <div className="text-sm text-slate-500">Entrez l&apos;activité, choisissez une couleur ou utilisez une étiquette rapide.</div>
              </div>

              {/* Étiquettes rapides (paramétrables) */}
              <div className="flex flex-wrap gap-2 mb-2">
                {quickLabels.map(lbl => (
                  <button
                    key={lbl.id}
                    onClick={() => applyQuickLabelAdvanced(lbl)}
                    className="px-2 py-1 rounded border text-xs inline-flex items-center gap-2"
                    title={`${lbl.title} • ${lbl.durationMin} min`}
                  >
                    <span className="inline-block w-3 h-3 rounded-full" style={{ background: SWATCH[lbl.color] || "#64748b" }} />
                    {lbl.title}
                  </button>
                ))}
              </div>

              {/* (Optionnel) Boutons fixes Prières */}
              <div className="flex flex-wrap gap-2 mb-2">
                {["Fajr","Dhuhr","Asr","Maghrib","Isha","Jumu'a"].map(lbl => (
                  <button key={lbl} onClick={()=>applyQuickLabel(lbl as any)} className="px-2 py-1 rounded border text-xs">
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Texte</label>
                <textarea
                  className="w-full h-36 px-3 py-2 rounded-lg border shadow-sm text-sm"
                  value={cellText}
                  onChange={(e)=>setCellText(e.target.value)}
                  placeholder={"Ex.: Prière du Fajr\n05:30–06:00"}
                />
              </div>

              <div className="space-y-2 mt-2">
                <label className="text-sm font-medium">Couleur</label>
                <div className="flex flex-wrap gap-2">
                  {COLOR_PALETTE.map(c => (
                    <button
                      key={c.value || 'none'}
                      type="button"
                      onClick={() => setCellColor(c.value)}
                      className={"px-3 py-1 rounded-full border text-xs inline-flex items-center gap-2 " + (cellColor === c.value ? "border-black" : "")}
                    >
                      <span className="inline-block w-3 h-3 rounded-full" style={{ backgroundColor: SWATCH[c.value] || "#e2e8f0" }}></span>
                      {c.name}
                    </button>
                  ))}
                </div>
                <div className="text-xs text-slate-500">
                  Astuce : si “Couleur auto pour les prières” est activé, Fajr / Dhuhr / Asr / Maghrib / Isha / Jumu‘a passent <b>en rouge</b> automatiquement.
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => { setActiveCell(null); setCellText(""); setCellColor(""); }} className="inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-sm">Annuler</button>
                <button onClick={saveCell} className="inline-flex items-center px-3 py-2 rounded-lg border bg-blue-600 text-white hover:bg-blue-700 shadow-sm text-sm">Enregistrer</button>
              </div>
            </div>
          </div>
        )}

        <div className="text-center text-[11px] md:text-xs text-slate-500 py-6 print:hidden">
          Fait avec ❤️ — Planning Imam • Local + Cloud (Supabase)
        </div>
      </div>
    </div>
  );
}

/* Petit composant pour la légende */
function LegendItem({ color, label }: { color: keyof typeof SWATCH; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className="w-3 h-3 rounded" style={{ backgroundColor: SWATCH[color] }}></span>
      {label}
    </span>
  );
}

/* ----- Formulaire d'ajout / édition d'étiquette paramétrable ----- */
function QuickLabelForm({
  value,
  onSubmit,
  onCancel,
}: {
  value: QuickLabel | null;
  onSubmit: (v: Partial<QuickLabel>) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = React.useState(value?.title ?? "");
  const [durationMin, setDurationMin] = React.useState<number>(value?.durationMin ?? 60);
  const [color, setColor] = React.useState<string>(value?.color ?? "blue");
  const [template, setTemplate] = React.useState<string>(value?.template ?? value?.title ?? "");

  useEffect(() => {
    setTitle(value?.title ?? "");
    setDurationMin(value?.durationMin ?? 60);
    setColor(value?.color ?? "blue");
    setTemplate(value?.template ?? value?.title ?? "");
  }, [value]);

  return (
    <form
      className="grid sm:grid-cols-4 gap-2 bg-white border rounded-lg p-3"
      onSubmit={(e) => { e.preventDefault(); onSubmit({ title, durationMin, color, template }); }}
    >
      <div className="space-y-1">
        <label className="text-xs text-slate-600">Nom</label>
        <input className="px-2 py-1 rounded border text-sm w-full"
               value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex: Cours Tajwid" />
      </div>
      <div className="space-y-1">
        <label className="text-xs text-slate-600">Durée (min)</label>
        <input type="number" min={5} step={5}
               className="px-2 py-1 rounded border text-sm w-full"
               value={durationMin} onChange={e=>setDurationMin(Number(e.target.value||60))} />
      </div>
      <div className="space-y-1">
        <label className="text-xs text-slate-600">Couleur</label>
        <select className="px-2 py-1 rounded border text-sm w-full"
                value={color} onChange={e=>setColor(e.target.value)}>
          {COLOR_PALETTE.filter(c=>c.value!=="").map(c=>(
            <option key={c.value} value={c.value}>{c.name}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1 sm:col-span-4">
        <label className="text-xs text-slate-600">Texte (optionnel)</label>
        <input className="px-2 py-1 rounded border text-sm w-full"
               value={template} onChange={e=>setTemplate(e.target.value)}
               placeholder="Ex: Cours Tajwid" />
      </div>
      <div className="sm:col-span-4 flex gap-2 justify-end">
        {value && <button type="button" onClick={onCancel} className="px-3 py-1 rounded border text-sm">Annuler</button>}
        <button type="submit" className="px-3 py-1 rounded border bg-blue-600 text-white text-sm">
          {value ? "Mettre à jour" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}