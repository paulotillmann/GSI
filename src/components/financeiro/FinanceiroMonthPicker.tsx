"use client";

import { useEffect, useRef, useState } from "react";

const MONTHS: Array<{ num: string; short: string }> = [
  { num: "01", short: "Jan" },
  { num: "02", short: "Fev" },
  { num: "03", short: "Mar" },
  { num: "04", short: "Abr" },
  { num: "05", short: "Mai" },
  { num: "06", short: "Jun" },
  { num: "07", short: "Jul" },
  { num: "08", short: "Ago" },
  { num: "09", short: "Set" },
  { num: "10", short: "Out" },
  { num: "11", short: "Nov" },
  { num: "12", short: "Dez" },
];

function formatMonthRangeLabel(monthKey: string): string {
  if (monthKey === "all") {
    return "Todos os Períodos";
  }

  const parts = monthKey.split("-");
  if (parts.length < 2) return monthKey;

  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (Number.isNaN(year) || Number.isNaN(month)) return monthKey;

  const lastDay = new Date(year, month, 0).getDate();
  const lastDayStr = String(lastDay).padStart(2, "0");
  const monthItem = MONTHS[month - 1];
  const shortName = monthItem?.short ?? parts[1];

  return `01 - ${lastDayStr} ${shortName} ${year}`;
}

interface FinanceiroMonthPickerProps {
  monthKey: string;
  onSelectMonth: (monthKey: string) => void;
}

export function FinanceiroMonthPicker({
  monthKey,
  onSelectMonth,
}: FinanceiroMonthPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const parsedYear =
    monthKey && monthKey !== "all"
      ? parseInt(monthKey.slice(0, 4), 10)
      : new Date().getFullYear();

  const [viewingYear, setViewingYear] = useState<number>(
    Number.isNaN(parsedYear) ? new Date().getFullYear() : parsedYear,
  );
  const [prevMonthKey, setPrevMonthKey] = useState<string>(monthKey);

  if (monthKey !== prevMonthKey) {
    setPrevMonthKey(monthKey);
    if (monthKey && monthKey !== "all") {
      const y = parseInt(monthKey.slice(0, 4), 10);
      if (!Number.isNaN(y) && y !== viewingYear) {
        setViewingYear(y);
      }
    }
  }

  const selectedYear =
    monthKey && monthKey !== "all" ? parseInt(monthKey.slice(0, 4), 10) : null;
  const selectedMonthNum =
    monthKey && monthKey !== "all" ? monthKey.slice(5, 7) : null;

  // Fecha o popover ao clicar fora ou pressionar Escape
  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  function handleSelect(mNum: string) {
    const nextKey = `${viewingYear}-${mNum}`;
    onSelectMonth(nextKey);
    setIsOpen(false);
  }

  function handleSelectAll() {
    onSelectMonth("all");
    setIsOpen(false);
  }

  return (
    <div
      ref={containerRef}
      className="fin-monthpicker"
      role="group"
      aria-label="Selecionar mês"
    >
      <button
        type="button"
        className="fin-monthpicker__trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
      >
        <svg
          className="ico ico--sm fin-monthpicker__cal-icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="M8 2v4" />
          <path d="M16 2v4" />
          <rect width="18" height="18" x="3" y="4" rx="3" />
          <path d="M3 10h18" />
        </svg>

        <span className="fin-monthpicker__trigger-label">
          {formatMonthRangeLabel(monthKey)}
        </span>

        <svg
          className={`ico ico--sm fin-monthpicker__chevron ${
            isOpen ? "is-open" : ""
          }`}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {isOpen && (
        <div
          className="fin-monthpicker__popover pop"
          role="dialog"
          aria-label="Calendário de seleção de competência"
        >
          <header className="fin-monthpicker__header">
            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              onClick={() => setViewingYear((y) => y - 1)}
              aria-label="Ano anterior"
              title="Ano anterior"
            >
              <svg className="ico ico--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <span className="fin-monthpicker__year">{viewingYear}</span>

            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              onClick={() => setViewingYear((y) => y + 1)}
              aria-label="Próximo ano"
              title="Próximo ano"
            >
              <svg className="ico ico--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </header>

          <div className="fin-monthpicker__divider" />

          <div className="fin-monthpicker__grid">
            {MONTHS.map((m) => {
              const isSelected =
                monthKey !== "all" &&
                viewingYear === selectedYear &&
                m.num === selectedMonthNum;

              return (
                <button
                  key={m.num}
                  type="button"
                  className={`fin-monthpicker__monthbtn ${
                    isSelected
                      ? "is-active fin-monthpicker__monthbtn--selected"
                      : ""
                  }`}
                  onClick={() => handleSelect(m.num)}
                >
                  {m.short}
                </button>
              );
            })}
          </div>

          <div className="fin-monthpicker__divider" />

          <button
            type="button"
            className={`fin-monthpicker__allbtn ${
              monthKey === "all"
                ? "is-active fin-monthpicker__allbtn--selected"
                : ""
            }`}
            onClick={handleSelectAll}
          >
            Todos os Períodos
          </button>
        </div>
      )}
    </div>
  );
}
