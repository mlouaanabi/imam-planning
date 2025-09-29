import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type Cell = { text: string; color?: string };
type DayData = { [time: string]: Cell };
type DataMap = { [dayIndex: number]: DayData };
type Week = { label: string; startDateISO?: string; data: DataMap };

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const CELL_STYLE: Record<string, { bg: string; border: string }> = {
  red: { bg: "#fef2f2", border: "#f87171" },
  blue: { bg: "#eff6ff", border: "#60a5fa" },
  green: { bg: "#f0fdf4", border: "#34d399" },
  yellow: { bg: "#fefce8", border: "#facc15" },
  purple: { bg: "#faf5ff", border: "#a78bfa" },
  gray: { bg: "#f9fafb", border: "#9ca3af" },
  orange: { bg: "#fff7ed", border: "#fb923c" },
};

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
function toHHMM(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export default function PublicView() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");

  const [imamName, setImamName] = useState("");
  const [start, setStart] = useState("05:00");
  const [end, setEnd] = useState("21:30");
  const [interval, setInterval] = useState(30);
  const [weeks, setWeeks] = useState<Week[]>([{ label: "Semaine A", data: {} }]);
  const [weekIndex, setWeekIndex] = useState(0);

  // Charger ?id=... depuis Supabase
  useEffect(() => {
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const id = params.get("id");
        if (!id) {
          setError("Lien invalide : paramètre ?id manquant.");
          return;
        }

        const { data, error } = await supabase
          .from("plans")
          .select("content")
          .eq("id", id)
          .single();

        if (error) throw error;
        // content peut être un objet (jsonb) OU une string JSON selon la manière d'enregistrer
        const c = typeof data.content === "string" ? JSON.parse(data.content) : data.content;

        setImamName(c.imamName ?? "");
        setStart(c.start ?? "05:00");
        setEnd(c.end ?? "21:30");
        setInterval(c.interval ?? 30);
        setWeeks(Array.isArray(c.weeks) && c.weeks.length ? c.weeks : [{ label: "Semaine A", data: {} }]);
        setWeekIndex(Number.isInteger(c.weekIndex) ? c.weekIndex : 0);
      } catch (e: any) {
        console.error(e);
        setError(e?.message || "Erreur de chargement");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const currentWeek: Week = weeks[weekIndex] ?? weeks[0];
  const data: DataMap = currentWeek?.data ?? {};

  // Construire les créneaux
  const times = useMemo(() => {
    const out: string[] = [];
    let t = toMinutes(start);
    const endMin = toMinutes(end);
    const step = Math.max(5, Number(interval) || 30);
    while (t <= endMin) {
      out.push(toHHMM(t));
      t += step;
    }
    return out;
  }, [start, end, interval]);

  function cellStyle(cell?: Cell): React.CSSProperties {
    if (!cell || !cell.text) return {};
    if (cell.color && CELL_STYLE[cell.color]) {
      const c = CELL_STYLE[cell.color];
      return { backgroundColor: c.bg, borderColor: c.border };
    }
    return {};
  }

  if (loading) return <div className="min-h-screen grid place-items-center text-slate-600">Chargement du planning…</div>;
  if (error) return <div className="min-h-screen grid place-items-center text-red-600">Erreur : {error}</div>;

  return (
    <div className="min-h-screen bg-slate-50 p-3 md:p-6">
      <div className="max-w-7xl mx-auto space-y-3 md:space-y-4">

        {/* --- En-tête mosquée (logo + titre) --- */}
        <div className="bg-white border rounded-2xl shadow-sm p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/mosquee-logo.png"
              alt="Centre Tariq Ibn Ziyad"
              className="h-12 w-auto object-contain"
              onError={(e)=>{ (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
            <div>
              <h1 className="text-xl md:text-2xl font-bold tracking-tight">Centre Tariq Ibn Ziyad</h1>
              <p className="text-slate-600 text-sm md:text-base">
                Pôle cultuel — Planning hebdomadaire {imamName ? <>• Imam {imamName}</> : null}
              </p>
            </div>
          </div>
          <button
            onClick={() => window.print()}
            className="hidden md:inline-flex items-center px-3 py-2 rounded-lg border bg-white hover:bg-slate-50 shadow-sm text-sm"
          >
            Imprimer
          </button>
        </div>

        {/* Barre info : lecture seule + sélecteur semaine */}
        <div className="bg-white border rounded-2xl shadow-sm p-3 flex flex-wrap items-center justify-between text-sm">
          <div className="text-slate-700">
            Lecture seule • {start} → {end} • Pas {interval} min
          </div>
          <div className="flex items-center gap-2">
            <label className="text-slate-600">Semaine :</label>
            <select
              value={weekIndex}
              onChange={(e) => setWeekIndex(Number(e.target.value))}
              className="px-2 py-1 rounded border text-sm"
              title="Semaine"
            >
              {weeks.map((w, i) => (
                <option key={i} value={i}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Grille lecture seule */}
        <div
          className="grid gap-2 print:gap-1"
          style={{ gridTemplateColumns: "100px repeat(7, 1fr)" }}
        >
          {/* Tête des colonnes */}
          <div className="p-2 text-xs md:text-sm font-medium text-slate-500">Heures</div>
          {DAYS.map((d) => (
            <div key={d} className="p-2 text-xs md:text-sm font-semibold text-slate-700">
              {d}
            </div>
          ))}

          {/* Colonne heures */}
          <div className="space-y-1">
            {times.map((t) => (
              <div
                key={t}
                className="text-[11px] md:text-xs text-slate-500 h-14 flex items-start justify-end pr-2 pt-2 print:h-10"
              >
                {t}
              </div>
            ))}
          </div>

          {/* Colonnes jours */}
          {DAYS.map((d, di) => {
            const isRestDay = di === 0 || di === 6; // Lundi, Dimanche
            return (
              <div key={d} className="relative space-y-1">
                {/* Overlay REPOS qui n'affecte pas la grille */}
                {isRestDay && (
                  <div className="absolute inset-0 rounded-2xl bg-slate-200/80 pointer-events-none flex items-center justify-center print:bg-slate-200">
                    <span className="text-slate-600 font-semibold tracking-wide">REPOS</span>
                  </div>
                )}

                {times.map((t) => {
                  const cell = isRestDay ? undefined : data?.[di]?.[t];
                  return (
                    <div
                      key={t}
                      className={
                        "h-14 rounded-2xl border p-2 text-sm overflow-hidden print:h-10 print:rounded-md " +
                        (isRestDay
                          ? "bg-slate-100 border-slate-200"
                          : cell?.text
                          ? "bg-white border-slate-400"
                          : "bg-white border-slate-200")
                      }
                      style={isRestDay ? undefined : cellStyle(cell)}
                      title={`${d} ${t}`}
                    >
                      {isRestDay ? null : cell?.text ? (
                        <div className="h-full whitespace-pre-wrap leading-snug">{cell.text}</div>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="text-center text-[11px] md:text-xs text-slate-500 py-6 print:hidden">
          Vue publique — lecture seule
        </div>
      </div>
    </div>
  );
}
