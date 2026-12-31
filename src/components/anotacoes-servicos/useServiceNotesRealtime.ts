"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface ServiceNoteChangeEvent {
  op: "insert" | "update" | "delete";
  serviceNoteId: string | null;
}

/** Tópico do canal privado publicado pelo trigger da migration 0041. */
export function serviceNotesRealtimeTopic(organizationId: string): string {
  return `anotacoes_servicos:${organizationId}`;
}

export function parseServiceNoteChange(
  payload: unknown,
): ServiceNoteChangeEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const op = body.op;
  if (op !== "insert" && op !== "update" && op !== "delete") return null;
  return {
    op,
    serviceNoteId:
      typeof body.service_note_id === "string" ? body.service_note_id : null,
  };
}

const REFRESH_DEBOUNCE_MS = 500;
const FALLBACK_POLL_MS = 30_000;

/**
 * Sincroniza Anotações de Serviços entre usuários/abas da mesma organização
 * usando Realtime Broadcast privado (com fallback leve de polling).
 */
export function useServiceNotesRealtime(options: {
  organizationId: string;
  onRefresh: () => void;
}) {
  const { organizationId } = options;
  const onRefreshRef = useRef(options.onRefresh);

  useEffect(() => {
    onRefreshRef.current = options.onRefresh;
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
        .channel(serviceNotesRealtimeTopic(organizationId), {
          config: { private: true },
        })
        .on("broadcast", { event: "service_note_changed" }, (message) => {
          const event = parseServiceNoteChange(message.payload);
          if (!event) return;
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
