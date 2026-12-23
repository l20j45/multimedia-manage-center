import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  Image as ImageIcon,
  Lock,
  Minimize2,
  Pencil,
  RefreshCw,
  Scissors,
  Users,
  X,
} from "lucide-react";
import {
  compressMedia,
  extractAudio,
  jobStatus,
  mediaUrl,
  rethumbMedia,
  splitMedia,
  trimMedia,
  updateMedia,
  type MediaItem,
  type MediaKind,
  type Team,
} from "../lib/api";

const KIND_LABEL: Record<MediaKind, string> = { audio: "Audio", image: "Imagen", video: "Video" };

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("es", { day: "2-digit", month: "short", year: "numeric" }) +
    " · " + d.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Vista de detalle individual (estilo papra): panel izquierdo con INFORMACIÓN
 * + ACTIONS, panel derecho con el CONTENIDO (player/preview) y NOTAS debajo.
 * Todo editable en línea: título, rating, tags, meta, visibilidad, descripción.
 */
export default function DetailPanel({
  item,
  onClose,
  onChanged,
  onAddToCollectionPicker,
  onTrimCreated,
  onCreated,
  onNavigate,
  onCompressQueued,
  onSplitCreated,
  teams = [],
}: {
  item: MediaItem;
  onClose: () => void;
  onChanged: (updated: MediaItem) => void;
  onAddToCollectionPicker: (item: MediaItem) => void;
  onTrimCreated: (frag: MediaItem) => void;
  onCreated?: (item: MediaItem) => void;
  onNavigate?: (dir: 1 | -1) => void;
  onCompressQueued?: (itemId: number) => void;
  onSplitCreated?: (frags: MediaItem[]) => void;
  /** Equipos del usuario actual (para el selector "compartir con…"). */
  teams?: Team[];
}) {
  const [extracting, setExtracting] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [notice, setNotice] = useState("");
  // estado del job de compresión del CUR (si tiene) mientras está abierto
  const [jobActive, setJobActive] = useState(false);
  const [cur, setCur] = useState(item);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(item.title);
  const [tagDraft, setTagDraft] = useState("");
  const [notes, setNotes] = useState(item.description ?? "");
  const [notesBusy, setNotesBusy] = useState(false);
  const [error, setError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  // el reproductor presente según el tipo (para las teclas I/O)
  function timeOf(): number {
    return videoRef.current?.currentTime ?? audioRef.current?.currentTime ?? 0;
  }
  const [trimIn, setTrimIn] = useState<number | null>(null);
  const [trimOut, setTrimOut] = useState<number | null>(null);
  const [trimBusy, setTrimBusy] = useState(false);

  // Swipe horizontal en el preview (móvil): navega al recurso anterior/siguiente
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  function onTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  }
  function onTouchEnd(e: React.TouchEvent) {
    if (!touchStart.current || !onNavigate) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStart.current.x;
    const dy = t.clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.6) onNavigate(dx < 0 ? 1 : -1);
  }

  useEffect(() => {
    setCur(item);
    setTitleDraft(item.title);
    setNotes(item.description ?? "");
    setNotice("");
  }, [item]);

  // si el item en pantalla está comprimiéndose (job activo), muéstralo al
  // toque; al terminar, la lista ya habrá refrescado de la mano del poller.
  useEffect(() => {
    let alive = true;
    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    setJobActive(false);
    async function poll() {
      try {
        const st = await jobStatus(cur.id);
        if (!alive) return;
        if (st.status === "queued" || st.status === "running") {
          setJobActive(true);
          resetTimer = setTimeout(poll, 2000);
        } else {
          setJobActive(false);
        }
      } catch {
        if (alive) setJobActive(false);
      }
    }
    poll();
    return () => {
      alive = false;
      if (resetTimer) clearTimeout(resetTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur.id, cur.path]);

  // teclas I/O para marcar In/Out y ←/→ para navegar mientras esté abierto
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (e.key === "I") setTrimIn(timeOf());
      if (e.key === "O") setTrimOut(timeOf());
      if (e.key === "ArrowRight") onNavigate?.(1);
      if (e.key === "ArrowLeft") onNavigate?.(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onNavigate]);

  async function cutSegment() {
    if (trimIn === null || trimOut === null) {
      setError("Marca In (I) y Out (O) primero.");
      return;
    }
    if (trimOut <= trimIn) {
      setError("Out debe ir después de In.");
      return;
    }
    setTrimBusy(true);
    try {
      const frag = await trimMedia(cur.id, trimIn, trimOut);
      setTrimIn(null);
      setTrimOut(null);
      onTrimCreated(frag);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cortar");
    } finally {
      setTrimBusy(false);
    }
  }

  async function useThisFrame() {
    const v = videoRef.current;
    if (!v) return;
    try {
      const updated = await rethumbMedia(cur.id, v.currentTime);
      setCur(updated);
      onChanged(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al re-generar el poster");
    }
  }

  async function patch(data: Parameters<typeof updateMedia>[1]) {
    setError("");
    try {
      const updated = await updateMedia(cur.id, data);
      setCur(updated);
      onChanged(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar");
    }
  }

  async function doExtractAudio() {
    setExtracting(true);
    setError("");
    try {
      const frag = await extractAudio(cur.id);
      onCreated?.(frag);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al extraer audio");
    } finally {
      setExtracting(false);
    }
  }

  async function doCompress() {
    setCompressing(true);
    setError("");
    setNotice("");
    try {
      await compressMedia(cur.id); // 202: encola y responde, no espera ffmpeg
      setNotice("Compresión en background… te avisamos cuando termine.");
      onCompressQueued?.(cur.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al comprimir");
    } finally {
      setCompressing(false);
    }
  }

  async function doSplit() {
    setSplitting(true);
    setError("");
    setNotice("");
    try {
      const frags = await splitMedia(cur.id);
      setNotice(
        frags.length === 0
          ? "Solo se detectó sonido continuo: nada que separar."
          : `${frags.length} parte(s) creadas por silencios.`,
      );
      onSplitCreated?.(frags);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al separar el audio");
    } finally {
      setSplitting(false);
    }
  }

  function addTags(raw: string): string[] {
    const clean = raw.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    const next = [...new Set([...cur.tags, ...clean])];
    void patch({ tags: next });
    return next;
  }

  function removeTag(tag: string) {
    void patch({ tags: cur.tags.filter((t) => t !== tag) });
  }

  async function saveNotes() {
    setNotesBusy(true);
    await patch({ description: notes });
    setNotesBusy(false);
  }

  function askCamara() {
    const v = window.prompt("Cámara / dispositivo:", cur.meta?.camera ?? "");
    if (v === null) return;
    void patch({ meta: { ...(cur.meta ?? {}), camera: v.trim() } });
  }
  function askProyecto() {
    const v = window.prompt("Proyecto / edición:", cur.meta?.proyecto ?? "");
    if (v === null) return;
    void patch({ meta: { ...(cur.meta ?? {}), proyecto: v.trim() } });
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="detail two-panel" onClick={(e) => e.stopPropagation()}>
        {/* ---------- panel izquierdo: INFORMACIÓN ---------- */}
        <div className="detail-info">
          <div className="detail-head">
            {renaming ? (
              <input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  setRenaming(false);
                  if (titleDraft.trim() && titleDraft !== cur.title) void patch({ title: titleDraft.trim() });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            ) : (
              <h2 onClick={() => setRenaming(true)} title="Clic para renombrar">
                {cur.title} <Pencil className="edit-ico" width={12} height={12} strokeWidth={1.5} aria-hidden />
              </h2>
            )}
            <button className="ghost icon-only" onClick={onClose} aria-label="Cerrar detalle"><X width={15} height={15} strokeWidth={1.5} aria-hidden /></button>
          </div>
          <p className="detail-id">{cur.mime} · {cur.kind}</p>

          <div className="detail-actions">
            <a className="ghost action-dl" href={mediaUrl(cur.id, "file")} download={cur.filename} aria-label="Descargar">
              <Download width={15} height={15} strokeWidth={1.5} aria-hidden /> Descargar
            </a>
            {cur.kind === "video" && (
              <button className="ghost" onClick={doExtractAudio} disabled={extracting} title="Extrae la pista de audio como mp3 nuevo (para tu flujo SFX)">
                {extracting ? "Extrayendo…" : <><AudioLines width={15} height={15} strokeWidth={1.5} aria-hidden /> Extraer audio</>}
              </button>
            )}
            {(cur.kind === "video" || cur.kind === "image") && (
              <button
                className="ghost"
                onClick={doCompress}
                disabled={compressing}
                title="Optimiza el original en background (video: H.264+a escala máx; imagen: JPEG/WebP). Se reemplaza solo si pesa menos."
              >
                {compressing ? "En cola…" : <><Minimize2 width={15} height={15} strokeWidth={1.5} aria-hidden /> Comprimir</>}
              </button>
            )}
            <button
              className="ghost"
              onClick={async () => {
                setError("");
                try {
                  const upd = await rethumbMedia(cur.id, null);
                  setCur(upd);
                  onChanged(upd);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Error al regenerar miniatura");
                }
              }}
              title="Regenera miniatura/frame/waveform según el tipo (para recursos que quedaron sin thumb)"
            >
              <RefreshCw width={15} height={15} strokeWidth={1.5} aria-hidden /> Miniatura
            </button>
            <button className="ghost" onClick={() => onAddToCollectionPicker(cur)}><FolderPlus width={15} height={15} strokeWidth={1.5} aria-hidden /> Colección</button>
            {cur.deleted ? (
              <span className="chip danger-static">En papelera</span>
            ) : null}
          </div>

          <div className="detail-tags">
            {cur.tags.map((t) => (
              <button
                key={t}
                className="chip"
                title="Quitar tag"
                onClick={() => removeTag(t)}
                aria-label={`Quitar tag ${t}`}
              >
                {t} <X width={11} height={11} strokeWidth={1.5} aria-hidden />
              </button>
            ))}
            <input
              className="tag-add"
              placeholder="+ tag y Enter"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && tagDraft.trim()) {
                  addTags(tagDraft);
                  setTagDraft("");
                }
              }}
              aria-label="Añadir tag"
            />
          </div>

          <div className="detail-section">
            <p className="snav-label">INFORMACIÓN</p>
            <dl className="info-rows">
              <div><dt>Tipo</dt><dd>{KIND_LABEL[cur.kind]}</dd></div>
              <div><dt>Formato</dt><dd className="mono">{cur.mime}</dd></div>
              <div><dt>Tamaño</dt><dd>{fmtSize(cur.size)}</dd></div>
              <div><dt>Duración</dt><dd>{cur.duration_s !== null ? `${cur.duration_s}s` : "—"}</dd></div>
              <div><dt>Creado</dt><dd>{fmtDate(cur.created_at)}</dd></div>
              <div>
                <dt>Visibilidad</dt>
                <dd>
                  <button
                    className="chip"
                    onClick={() => void patch({ visibility: cur.visibility === "team" ? "private" : "team" })}
                    title="Clic para alternar privado/equipo"
                  >
                    {cur.visibility === "team" ? <><Users width={12} height={12} strokeWidth={1.5} aria-hidden /> Del equipo</> : <><Lock width={12} height={12} strokeWidth={1.5} aria-hidden /> Privada</>}
                  </button>
                  {cur.visibility === "team" && teams.length > 0 && (
                    <select
                      className="chip-select"
                      value={String(cur.team_id ?? "")}
                      onChange={(e) => {
                        const v = e.target.value;
                        void patch(
                          v === ""
                            ? { visibility: "team", team_all: true }
                            : { team_id: Number(v) },
                        );
                      }}
                      aria-label="Equipo con el que se comparte"
                      title="A quién del equipo ve este recurso"
                    >
                      <option value="">Todos mis equipos</option>
                      {teams.map((t) => (
                        <option key={t.id} value={String(t.id)}>
                          Solo: {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          <div className="detail-section">
            <p className="snav-label">PROPIEDADES</p>
            <dl className="info-rows">
              <div>
                <dt>Cámara</dt>
                <dd>
                  {cur.meta?.camera ? cur.meta.camera : <span className="muted">No definido</span>}
                  <button className="link tiny" onClick={askCamara}>edit</button>
                </dd>
              </div>
              <div>
                <dt>Proyecto</dt>
                <dd>
                  {cur.meta?.proyecto ? cur.meta.proyecto : <span className="muted">No definido</span>}
                  <button className="link tiny" onClick={askProyecto}>edit</button>
                </dd>
              </div>
            </dl>
          </div>

          {error && <p className="error">{error}</p>}
          {notice && <p className="sub">{notice}</p>}
          {jobActive && !notice && (
            <p className="sub">
              Comprimiendo este recurso en background… te avisamos al terminar.
            </p>
          )}
        </div>

        {/* ---------- panel derecho: CONTENIDO + NOTAS ---------- */}
        <div className="detail-content">
          <div
            className="detail-preview"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {cur.kind === "video" && (
              <video key={cur.path} controls src={mediaUrl(cur.id, "file")} ref={videoRef} />
            )}
            {cur.kind === "audio" && (
              <audio key={cur.path} controls src={mediaUrl(cur.id, "file")} ref={audioRef} />
            )}
            {cur.kind === "image" && <img src={mediaUrl(cur.id, "file")} alt={cur.title} />}
            {onNavigate && (
              <>
                <button className="detail-nav prev" onClick={() => onNavigate(-1)} aria-label="Recurso anterior" title="Recurso anterior">
                  <ChevronLeft aria-hidden />
                </button>
                <button className="detail-nav next" onClick={() => onNavigate(1)} aria-label="Recurso siguiente" title="Recurso siguiente">
                  <ChevronRight aria-hidden />
                </button>
              </>
            )}
          </div>

          {/* descarga grande bajo el preview — solo móvil (CSS la oculta en desktop) */}
          <div className="detail-download">
            <a
              className="detail-dl-btn"
              href={mediaUrl(cur.id, "file")}
              download={cur.filename}
              aria-label="Descargar archivo"
            >
              <span className="dl-ico" aria-hidden><Download /></span>
              <span className="dl-texts">
                <span className="dl-t">Descargar</span>
                <span className="dl-s">{cur.filename} · {fmtSize(cur.size)}</span>
              </span>
            </a>
          </div>
          <p className="detail-hint">
            ← → navega · I marca In · O marca Out · Esc cierra
          </p>

          {(cur.kind === "video" || cur.kind === "audio") && (
            <div className="trim-bar detail-trim">
              <button
                className="chip"
                onClick={() => setTrimIn(timeOf())}
                title="Marcar In (tecla I)"
              >
                [In{trimIn === null ? "" : ` ${trimIn.toFixed(1)}s`}]
              </button>
              <button
                className="chip"
                onClick={() => setTrimOut(timeOf())}
                title="Marcar Out (tecla O)"
              >
                [Out{trimOut === null ? "" : ` ${trimOut.toFixed(1)}s`}]
              </button>
              <button
                className="chip active"
                disabled={trimBusy || trimIn === null || trimOut === null}
                onClick={cutSegment}
                title="Crea un recurso nuevo con ese fragmento"
              >
                {trimBusy ? "Cortando…" : <><Scissors width={12} height={12} strokeWidth={1.5} aria-hidden /> Cortar In→Out</>}
              </button>
              {cur.kind === "video" && (
                <button className="chip" onClick={useThisFrame} title="Usar este frame como poster">
                  <ImageIcon width={12} height={12} strokeWidth={1.5} aria-hidden /> Este frame
                </button>
              )}
              {cur.kind === "audio" && (
                <button
                  className="chip"
                  disabled={splitting}
                  onClick={doSplit}
                  title="Detecta los silencios y crea un recurso por cada trozo de sonido"
                >
                  {splitting ? "Separando…" : <><Scissors width={12} height={12} strokeWidth={1.5} aria-hidden /> Separar por silencios</>}
                </button>
              )}
            </div>
          )}

          <div className="detail-notes">
            <p className="snav-label">NOTAS</p>
            <textarea
              className="grow"
              placeholder="Notas sobre este recurso (qué contiene, cómo usarlo, ideas...)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <div className="row">
              <button className="primary" disabled={notesBusy || notes === (cur.description ?? "")} onClick={saveNotes}>
                {notesBusy ? "Guardando…" : "Guardar notas"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
