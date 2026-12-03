"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDateTimeBr } from "@/lib/format/br";
import type { ClientSummaryOption } from "@/lib/crm/types";
import {
  NOTE_SOURCE_LABELS,
  type ClientNoteSource,
  type ClientNoteView,
  type NotasDashboardData,
} from "@/lib/notas/types";
import { NOTE_TITLE_MAX_LENGTH } from "@/lib/notas/validators";
import { insertTextAtCursor } from "@/lib/notas/text-insert";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { DictationRulesButton } from "./DictationRulesButton";

interface BlocoDeNotasClientProps {
  initialData: NotasDashboardData;
  clients: ClientSummaryOption[];
  initialClientId?: string;
  currentUserId: string;
  isAdmin: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

function truncatePreview(text: string, maxLength = 110): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 3).trimEnd()}...`;
}

export function BlocoDeNotasClient({
  initialData,
  clients,
  initialClientId,
  currentUserId,
  isAdmin,
  canCreate,
  canEdit,
  canDelete,
}: BlocoDeNotasClientProps) {
  const [data, setData] = useState<NotasDashboardData>(initialData);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"new" | "saved">(
    canCreate ? "new" : "saved",
  );

  // Filtros da lista
  const [search, setSearch] = useState("");
  const [clientFilter, setClientFilter] = useState<string>(
    initialClientId || "all",
  );
  const [sourceFilter, setSourceFilter] = useState<ClientNoteSource | "all">(
    "all",
  );

  // Formulário de nova nota
  const [selectedClientId, setSelectedClientId] = useState<string>(
    initialClientId ?? "",
  );
  const [title, setTitle] = useState("");
  const [transcriptionText, setTranscriptionText] = useState("");
  const [summaryText, setSummaryText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Modal de edição ao clicar no botão Editar do grid
  const [editingNote, setEditingNote] = useState<ClientNoteView | null>(null);
  const [editClientId, setEditClientId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editTranscription, setEditTranscription] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [summarizingEdit, setSummarizingEdit] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletingEdit, setDeletingEdit] = useState(false);
  const [confirmDeleteRowId, setConfirmDeleteRowId] = useState<string | null>(
    null,
  );
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const summaryTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Última posição do cursor no campo Resumo; null até o usuário clicar nele.
  const summaryCursorRef = useRef<number | null>(null);

  function notify(text: string, warn = false) {
    setToast({ text, warn });
    setTimeout(() => setToast(null), 4200);
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const modalBusy = savingEdit || summarizingEdit || deletingEdit;

  useEffect(() => {
    if (!editingNote) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape" && !modalBusy) {
        setEditingNote(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingNote, modalBusy]);

  function openNoteModal(note: ClientNoteView) {
    setEditingNote(note);
    setEditClientId(note.clientId);
    setEditTitle(note.title);
    setEditTranscription(note.transcriptionText);
    setEditSummary(note.summaryText);
    setEditError(null);
    setConfirmingDelete(false);
  }

  function closeNoteModal() {
    if (modalBusy) return;
    setEditingNote(null);
    setEditError(null);
    setConfirmingDelete(false);
  }

  function canManageNote(note: ClientNoteView, permission: boolean): boolean {
    return Boolean(permission && (isAdmin || note.authorId === currentUserId));
  }

  const canEditSelectedNote = editingNote
    ? canManageNote(editingNote, canEdit)
    : false;
  const canDeleteSelectedNote = editingNote
    ? canManageNote(editingNote, canDelete)
    : false;

  async function refreshList(nextFilters?: {
    search?: string;
    clientId?: string;
    source?: ClientNoteSource | "all";
  }) {
    setLoading(true);
    try {
      const q = nextFilters?.search ?? search;
      const cid = nextFilters?.clientId ?? clientFilter;
      const src = nextFilters?.source ?? sourceFilter;
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("search", q.trim());
      if (cid && cid !== "all") sp.set("clientId", cid);
      if (src !== "all") sp.set("source", src);
      const res = await fetch(`/api/notas?${sp.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const next = (await res.json()) as NotasDashboardData;
        setData(next);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleStartRecording() {
    setAiError(null);
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setAiError(
        "Seu navegador não suporta gravação de áudio. Digite o texto da nota ou use um navegador compatível.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        chunksRef.current = [];
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        if (blob.size > 0) {
          void handleTranscribeWithAi(blob);
        } else {
          setAiError("Nenhum áudio foi capturado. Tente gravar novamente.");
        }
      };

      mediaRecorderRef.current = recorder;
      setAudioBlob(null);
      setRecordingSeconds(0);
      setRecording(true);
      recorder.start(250);

      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setAiError(
        "Permissão do microfone negada ou dispositivo indisponível. Libere o microfone ou digite a nota manualmente.",
      );
    }
  }

  function handleStopRecording() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
  }

  function handleDiscardAudio() {
    setAudioBlob(null);
    setRecordingSeconds(0);
    setAiError(null);
  }

  function insertIntoSummary(text: string) {
    // Lê o valor do próprio campo: o usuário pode ter digitado durante a gravação.
    const el = summaryTextareaRef.current;
    const { value, caret } = insertTextAtCursor(
      el?.value ?? summaryText,
      text,
      summaryCursorRef.current,
    );
    setSummaryText(value);
    summaryCursorRef.current = caret;
    // Mantém o cursor logo após o texto colado para a próxima gravação.
    requestAnimationFrame(() => {
      const target = summaryTextareaRef.current;
      if (target) {
        target.focus();
        target.setSelectionRange(caret, caret);
      }
    });
  }

  // Botão "Transcrever com IA": grava, transcreve e cola o resumo no cursor.
  function handleTranscribeWithAiClick() {
    if (recording) {
      handleStopRecording();
    } else {
      void handleStartRecording();
    }
  }

  async function handleTranscribeWithAi(audio: Blob) {
    setTranscribing(true);
    setAiError(null);
    setAudioBlob(null);

    let transcribed = "";
    let transcribeError: string | null = null;
    try {
      const form = new FormData();
      form.append("mode", "transcribe");
      form.append("audio", audio, "nota.webm");

      const res = await fetch("/api/notas/ai", {
        method: "POST",
        body: form,
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        transcriptionText?: string;
        error?: { message?: string };
      };

      transcribed = json.transcriptionText?.trim() ?? "";
      if (!res.ok || !json.ok || !transcribed) {
        transcribeError =
          json.error?.message ??
          "Falha ao transcrever o áudio. Nenhum dado foi salvo.";
      }
    } catch {
      transcribeError =
        "Erro de rede ao enviar áudio para transcrição. Nenhum dado foi salvo.";
    } finally {
      setTranscribing(false);
    }

    if (transcribeError) {
      // Mantém o áudio só na memória da tela para permitir nova tentativa.
      setAudioBlob(audio);
      setAiError(transcribeError);
      return;
    }

    // A transcrição integral continua sendo registrada (obrigatória para salvar).
    setTranscriptionText((prev) =>
      prev.trim() ? `${prev.trim()}\n\n${transcribed}` : transcribed,
    );
    // Política de limpeza: o áudio é descartado após transcrição bem-sucedida.
    setRecordingSeconds(0);

    setSummarizing(true);
    try {
      const summary = await requestAiSummary(transcribed);
      if (summary) {
        insertIntoSummary(summary);
        notify("Áudio transcrito e resumo colado no cursor. Revise antes de salvar.");
      }
    } catch (err) {
      setAiError(
        err instanceof Error
          ? `${err.message} A transcrição foi mantida no campo Transcrição integral.`
          : "Erro de rede ao gerar resumo. A transcrição foi mantida no campo Transcrição integral.",
      );
    } finally {
      setSummarizing(false);
    }
  }

  async function requestAiSummary(textToSummarize: string): Promise<string | null> {
    const res = await fetch("/api/notas/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "summarize",
        transcriptionText: textToSummarize.trim(),
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      summaryText?: string;
      error?: { message?: string };
    };

    if (!res.ok || !json.ok || !json.summaryText) {
      throw new Error(
        json.error?.message ??
          "Não foi possível gerar o resumo pela IA. Nenhum dado foi salvo.",
      );
    }

    return json.summaryText;
  }

  async function handleGenerateSummary() {
    if (!transcriptionText.trim()) {
      setAiError("Digite ou transcreva o texto integral antes de gerar o resumo.");
      return;
    }

    setSummarizing(true);
    setAiError(null);

    try {
      const summary = await requestAiSummary(transcriptionText);
      if (summary) {
        setSummaryText(summary);
        notify("Resumo gerado pela IA. Revise o texto antes de salvar.");
      }
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : "Erro de rede ao gerar resumo pela IA.",
      );
    } finally {
      setSummarizing(false);
    }
  }

  async function handleGenerateEditSummary() {
    if (!editTranscription.trim()) {
      setEditError(
        "Informe o texto integral antes de gerar o resumo pela IA.",
      );
      return;
    }

    setSummarizingEdit(true);
    setEditError(null);

    try {
      const summary = await requestAiSummary(editTranscription);
      if (summary) {
        setEditSummary(summary);
        notify("Resumo gerado pela IA. Revise e salve as alterações.");
      }
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : "Erro de rede ao gerar resumo pela IA.",
      );
    } finally {
      setSummarizingEdit(false);
    }
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    setAiError(null);

    if (!selectedClientId) {
      setAiError("Selecione um cliente obrigatório para vincular a nota.");
      return;
    }
    if (!title.trim()) {
      setAiError("Informe o título da nota antes de salvar.");
      return;
    }
    if (!transcriptionText.trim()) {
      setAiError("Digite ou transcreva o texto integral antes de salvar.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/notas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: selectedClientId,
          title: title.trim(),
          transcriptionText: transcriptionText.trim(),
          summaryText: summaryText.trim(),
          source: "web",
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };

      if (!res.ok || !json.ok) {
        notify(
          json.error?.message ?? "Não foi possível salvar a nota do cliente.",
          true,
        );
        return;
      }

      setTitle("");
      setTranscriptionText("");
      setSummaryText("");
      summaryCursorRef.current = null;
      setAudioBlob(null);
      setRecordingSeconds(0);
      notify("Nota salva e vinculada ao cliente com sucesso.");
      await refreshList();
      setActiveTab("saved");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNote || !canEditSelectedNote) return;

    setEditError(null);

    if (!editClientId) {
      setEditError("Selecione um cliente válido.");
      return;
    }
    if (!editTitle.trim()) {
      setEditError("O título da nota não pode ficar vazio.");
      return;
    }
    if (!editTranscription.trim()) {
      setEditError("O texto integral da nota não pode ficar vazio.");
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(`/api/notas/${editingNote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: editClientId,
          title: editTitle.trim(),
          transcriptionText: editTranscription.trim(),
          summaryText: editSummary.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        const msg = json.error?.message ?? "Falha ao atualizar nota.";
        setEditError(msg);
        notify(msg, true);
        return;
      }
      setEditingNote(null);
      setConfirmingDelete(false);
      notify("Nota atualizada com sucesso.");
      await refreshList();
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteNoteById(noteId: string): Promise<{ ok: boolean; errorMessage?: string }> {
    const res = await fetch(`/api/notas/${noteId}`, {
      method: "DELETE",
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        errorMessage: json.error?.message ?? "Não foi possível excluir a nota.",
      };
    }
    return { ok: true };
  }

  async function handleDeleteFromModal() {
    if (!editingNote || !canDeleteSelectedNote) return;

    setDeletingEdit(true);
    setEditError(null);
    try {
      const result = await deleteNoteById(editingNote.id);
      if (!result.ok) {
        const msg = result.errorMessage ?? "Não foi possível excluir a nota.";
        setEditError(msg);
        notify(msg, true);
        return;
      }
      setEditingNote(null);
      setConfirmingDelete(false);
      notify("Nota excluída com sucesso.");
      await refreshList();
    } finally {
      setDeletingEdit(false);
    }
  }

  async function handleDeleteFromRow(note: ClientNoteView) {
    if (!canManageNote(note, canDelete)) return;

    setDeletingRowId(note.id);
    try {
      const result = await deleteNoteById(note.id);
      if (!result.ok) {
        notify(result.errorMessage ?? "Não foi possível excluir a nota.", true);
        return;
      }
      if (editingNote?.id === note.id) {
        setEditingNote(null);
        setConfirmingDelete(false);
      }
      setConfirmDeleteRowId(null);
      notify("Nota excluída com sucesso.");
      await refreshList();
    } finally {
      setDeletingRowId(null);
    }
  }

  return (
    <>
      <div className="page-head" style={{ marginTop: 14, marginBottom: 18 }}>
        <div>
          <h1 className="page-head__title">Bloco de Notas</h1>
          <p className="page-head__sub">
            Registre notas operacionais vinculadas a clientes por texto ou áudio
            com título, transcrição integral e resumo revisável.
          </p>
        </div>
        <div
          className="page-head__actions"
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          <span className="pill pill--plain">
            {data.counts.total} nota(s)
          </span>
          <span className="pill pill--plain">Web: {data.counts.web}</span>
          <span className="pill pill--plain">
            WhatsApp: {data.counts.whatsapp}
          </span>
        </div>
      </div>

      <div
        className="tabs"
        role="tablist"
        aria-label="Seções do Bloco de Notas"
        style={{ marginBottom: 18 }}
      >
        {canCreate ? (
          <button
            type="button"
            role="tab"
            className="tabs__item"
            aria-selected={activeTab === "new"}
            onClick={() => setActiveTab("new")}
          >
            Nova nota
          </button>
        ) : null}
        <button
          type="button"
          role="tab"
          className="tabs__item"
          aria-selected={activeTab === "saved" || !canCreate}
          onClick={() => setActiveTab("saved")}
        >
          Notas salvas
          <span className="tabs__badge">{data.counts.total}</span>
        </button>
      </div>

      {canCreate && activeTab === "new" ? (
        <section
          className="card"
          role="tabpanel"
          aria-label="Nova nota vinculada a cliente"
          style={{
            minHeight: "clamp(480px, calc(100dvh - 255px), 780px)",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <form
            onSubmit={handleSaveNote}
            className="stack"
            style={{
              gap: 16,
              flex: 1,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                  Nova nota vinculada a cliente
                </h2>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={recording ? "btn btn--danger" : "btn btn--primary"}
                  onClick={handleTranscribeWithAiClick}
                  disabled={!recording && (transcribing || summarizing || saving)}
                >
                  {recording ? (
                    <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect width="12" height="12" x="6" y="6" rx="2" />
                    </svg>
                  ) : (
                    <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" x2="12" y1="19" y2="22" />
                    </svg>
                  )}
                  <span>
                    {recording
                      ? `Parar e transcrever (${recordingSeconds}s)`
                      : transcribing
                        ? "Transcrevendo..."
                        : summarizing
                          ? "Resumindo..."
                          : "Transcrever com IA"}
                  </span>
                </button>

                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleGenerateSummary}
                  disabled={
                    !transcriptionText.trim() || summarizing || saving || recording
                  }
                >
                  <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
                  </svg>
                  <span>{summarizing ? "Resumindo..." : "Gerar resumo"}</span>
                </button>

                <DictationRulesButton />
              </div>
            </div>

            {audioBlob ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "10px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--line)",
                  background: "var(--bg-soft, rgba(0,0,0,0.02))",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: "var(--fs-xs)" }}>
                  Áudio de {Math.max(1, Math.round(audioBlob.size / 1024))} KB
                  não transcrito. Tente novamente ou descarte o áudio.
                </span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => void handleTranscribeWithAi(audioBlob)}
                    disabled={transcribing || summarizing || saving || recording}
                  >
                    Tentar novamente
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={handleDiscardAudio}
                  >
                    Descartar áudio
                  </button>
                </div>
              </div>
            ) : null}

            {aiError ? (
              <div
                role="alert"
                style={{
                  padding: "10px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--bad)",
                  fontSize: "var(--fs-xs)",
                  color: "var(--bad)",
                }}
              >
                {aiError}
              </div>
            ) : null}

            <div className="formgrid">
              <label className="field">
                <span>Cliente (obrigatório)</span>
                <select
                  className="select"
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  required
                >
                  <option value="">Selecione um cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.display_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Título da nota (obrigatório)</span>
                <input
                  type="text"
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Vistoria técnica no quadro QGBT"
                  maxLength={NOTE_TITLE_MAX_LENGTH}
                  required
                />
              </label>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: 14,
                flex: 1,
                minHeight: 260,
              }}
            >
              <label
                className="field"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  height: "100%",
                }}
              >
                <span>Transcrição integral (revisável)</span>
                <textarea
                  className="input"
                  rows={8}
                  style={{
                    flex: 1,
                    minHeight: 220,
                    resize: "vertical",
                    padding: 10,
                  }}
                  placeholder="Digite as observações ou use Transcrever com IA..."
                  value={transcriptionText}
                  onChange={(e) => setTranscriptionText(e.target.value)}
                  required
                />
              </label>

              <label
                className="field"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  height: "100%",
                }}
              >
                <span>Resumo da IA (revisável)</span>
                <textarea
                  className="input"
                  rows={8}
                  style={{
                    flex: 1,
                    minHeight: 220,
                    resize: "vertical",
                    padding: 10,
                  }}
                  placeholder="Clique em Transcrever com IA para ditar; o resumo é colado onde estiver o cursor..."
                  ref={summaryTextareaRef}
                  value={summaryText}
                  onChange={(e) => setSummaryText(e.target.value)}
                  onSelect={(e) => {
                    summaryCursorRef.current = e.currentTarget.selectionEnd;
                  }}
                />
              </label>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                marginTop: "auto",
                paddingTop: 4,
              }}
            >
              <button
                type="submit"
                className="btn btn--primary"
                disabled={
                  saving ||
                  recording ||
                  !selectedClientId ||
                  !title.trim() ||
                  !transcriptionText.trim()
                }
              >
                {saving ? "Salvando..." : "Salvar nota"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {activeTab === "saved" || !canCreate ? (
        <div role="tabpanel" aria-label="Notas salvas">
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="toolbar">
              <div className="searchbox">
                <input
                  type="search"
                  className="input"
                  value={search}
                  onChange={(e) => {
                    const v = e.target.value;
                    setSearch(v);
                    void refreshList({ search: v });
                  }}
                  placeholder="Buscar por título, cliente, resumo ou transcrição..."
                  aria-label="Buscar notas"
                />
              </div>

              <select
                className="select select--sm"
                value={clientFilter}
                onChange={(e) => {
                  const cid = e.target.value;
                  setClientFilter(cid);
                  void refreshList({ clientId: cid });
                }}
                aria-label="Filtrar cliente"
                style={{ width: "auto", minWidth: 200 }}
              >
                <option value="all">Todos os clientes</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name}
                  </option>
                ))}
              </select>

              <div className="chips" role="group" aria-label="Filtrar origem">
                {(
                  [
                    ["all", "Todas", data.counts.total],
                    ["web", "Web", data.counts.web],
                    ["whatsapp", "WhatsApp", data.counts.whatsapp],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    className="chip"
                    aria-pressed={sourceFilter === key}
                    onClick={() => {
                      setSourceFilter(key);
                      void refreshList({ source: key });
                    }}
                  >
                    {label}
                    <span className="badge">{count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <section className="card" style={{ padding: data.notes.length === 0 ? 22 : 0, overflow: "hidden" }}>
            {data.notes.length === 0 ? (
              <EmptyState
                title="Nenhuma nota registrada"
                description={
                  loading
                    ? "Carregando notas..."
                    : "Crie uma nova nota ou ajuste os filtros acima para localizar registros."
                }
              />
            ) : (
              <div className="table-wrap" style={{ opacity: loading ? 0.65 : 1 }}>
                <table className="table table--stack">
                  <thead>
                    <tr>
                      <th>Título</th>
                      <th>Cliente</th>
                      <th>Resumo</th>
                      <th>Origem</th>
                      <th>Autor / Data</th>
                      <th className="r">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.notes.map((note) => {
                      const summaryPreview = truncatePreview(note.summaryText, 110);
                      const canEditRow = canManageNote(note, canEdit);
                      const canDeleteRow = canManageNote(note, canDelete);
                      const isConfirmingRowDelete = confirmDeleteRowId === note.id;
                      const isDeletingRow = deletingRowId === note.id;

                      return (
                        <tr key={note.id}>
                          <td className="m-main">
                            <div className="cell__text">
                              <b>{note.title}</b>
                              {summaryPreview ? (
                                <small className="muted">{summaryPreview}</small>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <Link
                              href={`/clientes/${note.clientId}`}
                              style={{ fontWeight: 600 }}
                            >
                              {note.clientName}
                            </Link>
                          </td>
                          <td className="muted" style={{ maxWidth: 340 }}>
                            {summaryPreview || "Sem resumo"}
                          </td>
                          <td className="m-tag">
                            <StatusPill
                              tone={note.source === "whatsapp" ? "good" : "neutral"}
                              plain={note.source !== "whatsapp"}
                            >
                              {NOTE_SOURCE_LABELS[note.source]}
                            </StatusPill>
                          </td>
                          <td className="m-sub muted">
                            <div className="cell__text">
                              <span>{note.authorName}</span>
                              <small>
                                {formatDateTimeBr(note.createdAt, {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                })}
                              </small>
                            </div>
                          </td>
                          <td className="r m-end">
                            <div
                              style={{
                                display: "inline-flex",
                                gap: 6,
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                              }}
                            >
                              {isConfirmingRowDelete ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn--sm btn--danger"
                                    disabled={isDeletingRow}
                                    onClick={() => void handleDeleteFromRow(note)}
                                  >
                                    {isDeletingRow ? "Excluindo..." : "Confirmar"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    disabled={isDeletingRow}
                                    onClick={() => setConfirmDeleteRowId(null)}
                                  >
                                    Cancelar
                                  </button>
                                </>
                              ) : (
                                <>
                                  {canEditRow ? (
                                    <button
                                      type="button"
                                      className="btn btn--sm"
                                      disabled={isDeletingRow}
                                      onClick={() => openNoteModal(note)}
                                    >
                                      Editar
                                    </button>
                                  ) : null}
                                  {canDeleteRow ? (
                                    <button
                                      type="button"
                                      className="btn btn--sm btn--danger"
                                      disabled={isDeletingRow}
                                      onClick={() => setConfirmDeleteRowId(note.id)}
                                    >
                                      Excluir
                                    </button>
                                  ) : null}
                                  {!canEditRow && !canDeleteRow ? (
                                    <span className="muted">Leitura</span>
                                  ) : null}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {editingNote ? (
        <>
          <div className="scrim" onClick={closeNoteModal} />
          <div className="modal-wrap">
            <div
              className="modal nota-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="nota-modal-title"
            >
              <div className="modal__head">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                      marginBottom: 4,
                    }}
                  >
                    <h2 id="nota-modal-title">
                      {canEditSelectedNote ? "Editar nota" : "Detalhes da nota"}
                    </h2>
                    <StatusPill
                      tone={editingNote.source === "whatsapp" ? "good" : "neutral"}
                      plain={editingNote.source !== "whatsapp"}
                    >
                      {NOTE_SOURCE_LABELS[editingNote.source]}
                    </StatusPill>
                    {!canEditSelectedNote ? (
                      <StatusPill tone="warn" plain>
                        Somente leitura
                      </StatusPill>
                    ) : null}
                  </div>
                  <p>
                    por {editingNote.authorName} · criada em{" "}
                    {formatDateTimeBr(editingNote.createdAt)}
                    {editingNote.updatedAt !== editingNote.createdAt
                      ? ` · atualizada em ${formatDateTimeBr(editingNote.updatedAt)}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar modal"
                  disabled={modalBusy}
                  onClick={closeNoteModal}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveEdit} noValidate>
                <div className="modal__body">
                  {editError ? (
                    <div
                      role="alert"
                      className="card--well"
                      style={{
                        padding: "10px 12px",
                        borderRadius: "11px",
                        color: "var(--bad)",
                        fontSize: "var(--fs-sm)",
                        fontWeight: 600,
                      }}
                    >
                      {editError}
                    </div>
                  ) : null}

                  {!canEditSelectedNote ? (
                    <div
                      className="card--well"
                      style={{
                        padding: "10px 12px",
                        borderRadius: "11px",
                        fontSize: "var(--fs-xs)",
                        color: "var(--muted)",
                      }}
                    >
                      Apenas o autor da nota ou um administrador com permissão de
                      edição pode alterar este registro.
                    </div>
                  ) : null}

                  <div className="formgrid">
                    <label className="field">
                      <span>Cliente *</span>
                      <select
                        className="select"
                        value={editClientId}
                        onChange={(e) => setEditClientId(e.target.value)}
                        disabled={!canEditSelectedNote || modalBusy}
                        required
                      >
                        <option value="">Selecione um cliente...</option>
                        {clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.display_name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>Título da nota *</span>
                      <input
                        type="text"
                        className="input"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        maxLength={NOTE_TITLE_MAX_LENGTH}
                        disabled={!canEditSelectedNote || modalBusy}
                        required
                      />
                    </label>
                  </div>

                  <div className="nota-modal__texts">
                    <label className="field">
                      <span>Transcrição integral *</span>
                      <textarea
                        className="textarea"
                        rows={5}
                        value={editTranscription}
                        onChange={(e) => setEditTranscription(e.target.value)}
                        disabled={!canEditSelectedNote || modalBusy}
                        required
                      />
                    </label>

                    <div className="field">
                      <div className="nota-modal__summary-head">
                        <label
                          htmlFor="edit-note-summary"
                          style={{
                            fontSize: "var(--fs-xs)",
                            fontWeight: 600,
                            color: "var(--muted)",
                          }}
                        >
                          Resumo
                        </label>
                        {canEditSelectedNote ? (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={handleGenerateEditSummary}
                            disabled={!editTranscription.trim() || modalBusy}
                          >
                            <svg
                              className="ico"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
                            </svg>
                            <span>
                              {summarizingEdit ? "Resumindo..." : "Gerar resumo"}
                            </span>
                          </button>
                        ) : null}
                      </div>
                      <textarea
                        id="edit-note-summary"
                        className="textarea"
                        rows={5}
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        disabled={!canEditSelectedNote || modalBusy}
                        placeholder={
                          canEditSelectedNote
                            ? "Clique em Gerar resumo para sintetizar automaticamente ou edite manualmente..."
                            : "Sem resumo registrado."
                        }
                      />
                    </div>
                  </div>
                </div>

                <div
                  className={`modal__foot nota-modal__foot${
                    canDeleteSelectedNote ? " nota-modal__foot--split" : ""
                  }`}
                >
                  {canDeleteSelectedNote ? (
                    <div className="nota-modal__foot-group">
                      {!confirmingDelete ? (
                        <button
                          type="button"
                          className="btn btn--danger btn--sm"
                          disabled={modalBusy}
                          onClick={() => setConfirmingDelete(true)}
                        >
                          Excluir nota
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            disabled={modalBusy}
                            onClick={handleDeleteFromModal}
                          >
                            {deletingEdit ? "Excluindo..." : "Confirmar exclusão"}
                          </button>
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={modalBusy}
                            onClick={() => setConfirmingDelete(false)}
                          >
                            Voltar
                          </button>
                        </>
                      )}
                    </div>
                  ) : null}

                  <div className="nota-modal__foot-group">
                    <button
                      type="button"
                      className="btn"
                      disabled={modalBusy}
                      onClick={closeNoteModal}
                    >
                      {canEditSelectedNote ? "Cancelar" : "Fechar"}
                    </button>
                    {canEditSelectedNote ? (
                      <button
                        type="submit"
                        className="btn btn--primary"
                        disabled={
                          modalBusy ||
                          !editClientId ||
                          !editTitle.trim() ||
                          !editTranscription.trim()
                        }
                      >
                        {savingEdit ? "Salvando..." : "Salvar alterações"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </form>
            </div>
          </div>
        </>
      ) : null}

      {toast ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className={`toast ${toast.warn ? "is-warn" : ""}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </>
  );
}
