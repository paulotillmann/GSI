"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface TaskChangeEvent {
  op: "insert" | "update" | "delete";
  taskId: string | null;
}

/** Tópico do canal privado publicado pelo trigger da migration 0040. */
export function tasksRealtimeTopic(organizationId: string): string {
  return `tarefas:${organizationId}`;
}

export function parseTaskChange(payload: unknown): TaskChangeEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const op = body.op;
  if (op !== "insert" && op !== "update" && op !== "delete") return null;
  return {
    op,
    taskId: typeof body.task_id === "string" ? body.task_id : null,
  };
}

const REFRESH_DEBOUNCE_MS = 500;
const FALLBACK_POLL_MS = 30_000;

/**
 * Sincroniza o Bloco de Tarefas entre usuários/abas da mesma organização
 * usando Realtime Broadcast privado (com fallback leve de polling).
 */
export function useTasksRealtime(options: {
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
        .channel(tasksRealtimeTopic(organizationId), {
          config: { private: true },
        })
        .on("broadcast", { event: "task_changed" }, (message) => {
          const event = parseTaskChange(message.payload);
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
