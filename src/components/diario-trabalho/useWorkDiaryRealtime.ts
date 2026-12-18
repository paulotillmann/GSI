"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { WorkDiarySource } from "@/lib/diario-trabalho/types";

export interface WorkDiaryChangeEvent {
  op: "insert" | "update" | "delete";
  entity:
    | "work_diary_entries"
    | "work_diary_professionals"
    | "work_diary_works";
  source: WorkDiarySource | null;
}

/** Tópico do canal privado publicado pelo trigger da migration 0032. */
export function workDiaryRealtimeTopic(organizationId: string): string {
  return `diario_trabalho:${organizationId}`;
}

export function parseWorkDiaryChange(
  payload: unknown,
): WorkDiaryChangeEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const op = body.op;
  const entity = body.entity;
  if (op !== "insert" && op !== "update" && op !== "delete") return null;
  if (
    entity !== "work_diary_entries" &&
    entity !== "work_diary_professionals" &&
    entity !== "work_diary_works"
  ) {
    return null;
  }
  const source = body.source;
  return {
    op,
    entity,
    source: source === "manual" || source === "whatsapp" ? source : null,
  };
}

const REFRESH_DEBOUNCE_MS = 700;
const FALLBACK_POLL_MS = 30_000;

/**
 * Mantém o Diário de Trabalho sincronizado com apontamentos feitos fora da tela
 * (WhatsApp/N8N na Etapa 2, outra aba ou outro usuário). Escuta o canal privado
 * da organização; se o canal cair, recorre a polling leve a cada 30 s.
 */
export function useWorkDiaryRealtime(options: {
  organizationId: string;
  onRefresh: () => void;
  onChange?: (event: WorkDiaryChangeEvent) => void;
}) {
  const { organizationId } = options;
  const onRefreshRef = useRef(options.onRefresh);
  const onChangeRef = useRef(options.onChange);

  useEffect(() => {
    onRefreshRef.current = options.onRefresh;
    onChangeRef.current = options.onChange;
  });

  useEffect(() => {
    if (!organizationId) return;

    const supabase = createSupabaseBrowserClient();
    let channel: RealtimeChannel | null = null;
    let disposed = false;
    let debounceTimer: number | null = null;
    let pollTimer: number | null = null;

    const scheduleRefresh = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        onRefreshRef.current();
      }, REFRESH_DEBOUNCE_MS);
    };

    const startPolling = () => {
      if (pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (document.visibilityState === "visible") onRefreshRef.current();
      }, FALLBACK_POLL_MS);
    };

    const stopPolling = () => {
      if (pollTimer === null) return;
      window.clearInterval(pollTimer);
      pollTimer = null;
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") scheduleRefresh();
    };

    void (async () => {
      await supabase.realtime.setAuth();
      if (disposed) return;

      channel = supabase
        .channel(workDiaryRealtimeTopic(organizationId), {
          config: { private: true },
        })
        .on("broadcast", { event: "diary_changed" }, (message) => {
          const event = parseWorkDiaryChange(message.payload);
          if (!event) return;
          onChangeRef.current?.(event);
          scheduleRefresh();
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            stopPolling();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            startPolling();
          }
        });
    })();

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      stopPolling();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [organizationId]);
}

