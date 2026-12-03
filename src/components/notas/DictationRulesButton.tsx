"use client";

import { useEffect, useState } from "react";
import { DICTATION_GUIDE } from "@/lib/notas/dictation-guide";

export function DictationRulesButton() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="btn btn--info"
        onClick={() => setOpen(true)}
      >
        <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4" />
          <path d="M12 8h.01" />
        </svg>
        <span>Regras de ditado</span>
      </button>

      {open ? (
        <>
          <div className="scrim" onClick={() => setOpen(false)} />
          <div className="modal-wrap">
            <div
              className="modal dictation-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="dictation-modal-title"
            >
              <div className="modal__head">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 id="dictation-modal-title">Regras de ditado</h2>
                  <p>
                    Selecione o cliente e o título. Clique em Transcrever com IA
                    para gravar; ao parar, o resumo é colado onde estiver o
                    cursor no campo Resumo. Revise e salve. O áudio nunca é
                    armazenado.
                  </p>
                  <p>
                    As regras abaixo valem para Transcrever com IA e Gerar
                    resumo. Fale o comando no meio da frase; a palavra não
                    aparece no texto final.
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar modal"
                  onClick={() => setOpen(false)}
                >
                  ✕
                </button>
              </div>

              <div className="modal__body">
                {DICTATION_GUIDE.map((section) => (
                  <section key={section.title} className="dictation-modal__section">
                    <h3>{section.title}</h3>
                    <ul className="dictation-modal__list">
                      {section.rules.map((item) => (
                        <li key={item.rule} className="dictation-modal__row">
                          <strong>{item.rule}</strong>
                          <span className="dictation-modal__example">
                            <span className="dictation-modal__label">Você fala</span>
                            <q>{item.spoken}</q>
                          </span>
                          <span className="dictation-modal__example">
                            <span className="dictation-modal__label">Resultado</span>
                            <code>{item.written}</code>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>

              <div className="modal__foot">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setOpen(false)}
                >
                  Entendi
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
