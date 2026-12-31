"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ServiceNoteItemView } from "@/lib/anotacoes-servicos/types";
import {
  SERVICE_NOTE_DESCRIPTION_MAX_LENGTH,
  ServiceNoteValidationError,
  appendTranscribedText,
  validateCreateServiceNoteInput,
  validateUpdateServiceNoteInput,
} from "@/lib/anotacoes-servicos/validators";

type InputMode = "text" | "audio";

interface ServiceNoteFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialItem?: ServiceNoteItemView | null;
  onClose: () => void;
  onSaved: (item: ServiceNoteItemView, mode: "create" | "edit") => void;
}

export function ServiceNoteFormModal(props: ServiceNoteFormModalProps) {
  if (!props.open) return null;
  const dialogKey =
    props.mode === "edit" && props.initialItem
      ? `edit-service-note-${props.initialItem.id}`
      : "create-service-note";
  return <ServiceNoteFormDialog key={dialogKey} {...props} />;
}

function formatRecordingTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function ServiceNoteFormDialog({
  mode,
  initialItem,
  onClose,
  onSaved,
}: ServiceNoteFormModalProps) {
  const editing = mode === "edit" ? initialItem : null;

  const [inputMode, setInputMode] = useState<InputMode>("text");
  const [description, setDescription] = useState(
    () => editing?.description ?? "",
  );
  const [isCompleted, setIsCompleted] = useState(
    () => editing?.isCompleted ?? false,
  );

  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const cancelRecordingRef = useRef(false);

  const busy = submitting || transcribing;

  function cleanupMedia() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRecordingRef.current = true;
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignora falha ao encerrar gravador no unmount
        }
      }
      cleanupMedia();
    };
  }, []);

  useEffect(() => {
    if (inputMode === "text") {
      textareaRef.current?.focus();
    }
  }, [inputMode]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy && !recording) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, recording, onClose]);

  async function transcribeAudio(blob: Blob) {
    if (!mountedRef.current) return;
    setTranscribing(true);
    setAudioError(null);
    setFormError(null);

    try {
      const ext =
        blob.type.includes("mp4") || blob.type.includes("m4a")
          ? "m4a"
          : blob.type.includes("ogg")
            ? "ogg"
            : blob.type.includes("wav")
              ? "wav"
              : "webm";

      const formData = new FormData();
      formData.append("audio", blob, `servico.${ext}`);

      const res = await fetch("/api/anotacoes-servicos/transcribe", {
        method: "POST",
        body: formData,
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        transcriptionText?: string;
        error?: { message?: string };
      };

      if (!mountedRef.current) return;

      if (!res.ok || !payload.ok) {
        setAudioError(
          payload.error?.message ??
            "Não foi possível transcrever o áudio. Tente novamente ou digite o serviço.",
        );
        return;
      }

      const text = (payload.transcriptionText ?? "").trim();
      if (!text) {
        setAudioError(
          "A transcrição retornou texto vazio. Tente falar mais próximo ao microfone.",
        );
        return;
      }

      setDescription((prev) =>
        appendTranscribedText(prev, text).slice(
          0,
          SERVICE_NOTE_DESCRIPTION_MAX_LENGTH,
        ),
      );
      setFieldError(null);
      setRecordingSeconds(0);
      setInputMode("text");
    } catch {
      if (!mountedRef.current) return;
      setAudioError(
        "Falha de comunicação ao transcrever o áudio. Tente novamente.",
      );
    } finally {
      if (mountedRef.current) {
        setTranscribing(false);
      }
    }
  }

  async function handleStartRecording() {
    setAudioError(null);
    setFormError(null);

    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setAudioError(
        "Seu navegador não suporta gravação de áudio. Use a opção Digitar ou um navegador compatível.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      mediaStreamRef.current = stream;
      chunksRef.current = [];
      cancelRecordingRef.current = false;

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
        const wasCancelled = cancelRecordingRef.current;
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        chunksRef.current = [];
        cleanupMedia();

        if (!mountedRef.current || wasCancelled) return;

        if (blob.size > 0) {
          void transcribeAudio(blob);
        } else {
          setAudioError("Nenhum áudio foi capturado. Tente gravar novamente.");
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      setRecording(true);
      recorder.start(250);

      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      cleanupMedia();
      setRecording(false);
      setAudioError(
        "Permissão do microfone negada ou dispositivo indisponível. Libere o microfone ou use a opção Digitar.",
      );
    }
  }

  function handleStopRecording() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      cleanupMedia();
    }
  }

  function handleCancelAndClose() {
    if (busy) return;
    if (recording) {
      cancelRecordingRef.current = true;
      handleStopRecording();
    }
    onClose();
  }

  function handleSwitchMode(nextMode: InputMode) {
    if (busy || recording) return;
    setAudioError(null);
    setInputMode(nextMode);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || recording) return;

    setFieldError(null);
    setFormError(null);

    try {
      if (mode === "edit" && editing) {
        const input = validateUpdateServiceNoteInput({
          description,
          isCompleted,
        });
        setSubmitting(true);
        const res = await fetch(
          `/api/anotacoes-servicos/${encodeURIComponent(editing.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          },
        );
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          item?: ServiceNoteItemView;
          error?: { message?: string; fieldErrors?: Record<string, string> };
        };
        if (!res.ok || !payload.ok || !payload.item) {
          setFieldError(payload.error?.fieldErrors?.description ?? null);
          setFormError(
            payload.error?.message ??
              "Não foi possível atualizar a anotação de serviço.",
          );
          return;
        }
        onSaved(payload.item, "edit");
      } else {
        const input = validateCreateServiceNoteInput({
          description,
          isCompleted,
        });
        setSubmitting(true);
        const res = await fetch("/api/anotacoes-servicos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          item?: ServiceNoteItemView;
          error?: { message?: string; fieldErrors?: Record<string, string> };
        };
        if (!res.ok || !payload.ok || !payload.item) {
          setFieldError(payload.error?.fieldErrors?.description ?? null);
          setFormError(
            payload.error?.message ??
              "Não foi possível salvar a anotação de serviço.",
          );
          return;
        }
        onSaved(payload.item, "create");
      }
    } catch (err) {
      if (err instanceof ServiceNoteValidationError) {
        setFieldError(err.fieldErrors.description ?? err.message);
        setInputMode("text");
      } else {
        setFormError(
          "Erro de rede ao salvar a anotação de serviço. Tente novamente.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="scrim task-modal-scrim"
        onClick={handleCancelAndClose}
      />
      <div className="modal-wrap task-modal-wrap">
        <div
          className="modal task-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-note-modal-title"
          style={{ width: "min(560px, 100%)" }}
        >
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="service-note-modal-title">
                {mode === "edit" ? "Editar serviço" : "Novo serviço"}
              </h2>
              <p>
                Descreva o serviço digitando ou grave um áudio para transcrição
                automática com IA.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              aria-label="Fechar modal"
              onClick={handleCancelAndClose}
              disabled={busy}
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__body" style={{ display: "grid", gap: 16 }}>
              {formError ? (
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
                  {formError}
                </div>
              ) : null}

              <div
                className="chips"
                role="group"
                aria-label="Modo de entrada do serviço"
              >
                <button
                  type="button"
                  className="chip"
                  aria-pressed={inputMode === "text"}
                  onClick={() => handleSwitchMode("text")}
                  disabled={busy || recording}
                >
                  <svg
                    className="ico"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    style={{ width: 15, height: 15 }}
                  >
                    <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                    <path d="m13.5 6.5 4 4" />
                  </svg>
                  <span>Digitar</span>
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={inputMode === "audio"}
                  onClick={() => handleSwitchMode("audio")}
                  disabled={busy}
                >
                  <svg
                    className="ico"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    style={{ width: 15, height: 15 }}
                  >
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v3M8 21h8" />
                  </svg>
                  <span>Áudio</span>
                </button>
              </div>

              {inputMode === "text" ? (
                <label className="field">
                  <span>Serviço *</span>
                  <textarea
                    ref={textareaRef}
                    className={`textarea ${fieldError ? "is-bad" : ""}`}
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      if (fieldError) setFieldError(null);
                    }}
                    placeholder="Descreva o serviço..."
                    rows={5}
                    maxLength={SERVICE_NOTE_DESCRIPTION_MAX_LENGTH}
                    disabled={busy}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      fontSize: "var(--fs-xs)",
                    }}
                  >
                    {fieldError ? (
                      <small className="bad">{fieldError}</small>
                    ) : (
                      <span style={{ color: "var(--muted)" }}>
                        Você também pode usar a aba Áudio para ditar e acrescentar
                        texto.
                      </span>
                    )}
                    <span style={{ color: "var(--muted)", flexShrink: 0 }}>
                      {description.length}/{SERVICE_NOTE_DESCRIPTION_MAX_LENGTH}
                    </span>
                  </div>
                </label>
              ) : (
                <div className="task-mic-stage">
                  <div
                    className={`task-mic-waves ${recording ? "is-recording" : ""} ${transcribing ? "is-processing" : ""}`}
                  >
                    <span
                      className="task-mic-ring task-mic-ring--1"
                      aria-hidden="true"
                    />
                    <span
                      className="task-mic-ring task-mic-ring--2"
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      className={`task-mic-btn ${recording ? "is-recording" : ""} ${transcribing ? "is-processing" : ""}`}
                      onClick={
                        recording
                          ? handleStopRecording
                          : () => void handleStartRecording()
                      }
                      disabled={transcribing || submitting}
                      aria-label={
                        transcribing
                          ? "Transcrevendo áudio"
                          : recording
                            ? "Parar gravação e transcrever"
                            : "Iniciar gravação de áudio"
                      }
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
                        <path d="M5 10.5v1a7 7 0 0 0 14 0v-1" />
                        <path d="M12 18.5v3" />
                        <path d="M8.5 21.5h7" />
                      </svg>
                    </button>
                  </div>

                  <div className="task-mic-status">
                    {transcribing ? (
                      <>
                        <strong>Transcrevendo áudio com IA...</strong>
                        <span>
                          Aguarde um instante. O texto será adicionado ao serviço.
                        </span>
                      </>
                    ) : recording ? (
                      <>
                        <strong style={{ color: "var(--bad)" }}>
                          Gravando • {formatRecordingTimer(recordingSeconds)}
                        </strong>
                        <span>
                          Clique no microfone para parar e converter em texto.
                        </span>
                      </>
                    ) : (
                      <>
                        <strong>Toque no microfone para gravar</strong>
                        <span>
                          O áudio será transcrito com a mesma IA do Bloco de
                          Notas e acrescentado ao texto.
                        </span>
                      </>
                    )}
                  </div>

                  {audioError ? (
                    <div
                      role="alert"
                      className="card--well"
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: "11px",
                        color: "var(--bad)",
                        fontSize: "var(--fs-xs)",
                        fontWeight: 600,
                        textAlign: "center",
                      }}
                    >
                      {audioError}
                    </div>
                  ) : null}

                  {description.trim() ? (
                    <p className="task-mic-hint">
                      Já existe texto digitado — a transcrição será acrescentada
                      ao final.
                    </p>
                  ) : null}
                </div>
              )}

              <div className="task-modal-checks">
                <label className="task-modal-check">
                  <input
                    type="checkbox"
                    checked={isCompleted}
                    onChange={(e) => setIsCompleted(e.target.checked)}
                    disabled={busy || recording}
                  />
                  <span>Serviço concluído</span>
                </label>
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={handleCancelAndClose}
                disabled={busy}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={busy || recording}
              >
                {submitting
                  ? "Salvando..."
                  : mode === "edit"
                    ? "Salvar alterações"
                    : "Salvar serviço"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
