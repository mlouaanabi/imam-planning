import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  "https://akdshutvzzykzezkucq.supabase.co", // ← ton URL Supabase
  "ey..." // ← ta clé publique (anon key)
);

export default function PublicView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Récupère le paramètre ?id=xxxx dans l’URL
  const params = new URLSearchParams(window.location.search);
  const publicId = params.get("id");

  useEffect(() => {
    const fetchData = async () => {
      const { data, error } = await supabase
        .from("plans")
        .select("content, updated_at")
        .eq("id", publicId)
        .single();

      if (error) {
        console.error(error);
        alert("Erreur de chargement du planning.");
      } else {
        setData(data);
      }
      setLoading(false);
    };
    if (publicId) fetchData();
  }, [publicId]);

  if (loading) return <div className="text-center mt-10">Chargement du planning...</div>;
  if (!data) return <div className="text-center mt-10">Aucun planning trouvé.</div>;

  return (
    <div className="max-w-5xl mx-auto p-6">
      <h1 className="text-2xl font-bold text-center mb-4">📅 Planning hebdomadaire — Imam Abdelhakim</h1>
      <p className="text-center text-slate-500 mb-6">
        Dernière mise à jour : {new Date(data.updated_at).toLocaleString("fr-FR")}
      </p>
      <div className="border rounded-lg shadow bg-white p-4">
        {/* Contenu du planning sauvegardé */}
        <pre className="text-xs md:text-sm overflow-x-auto">{JSON.stringify(JSON.parse(data.content), null, 2)}</pre>
      </div>
    </div>
  );
}
