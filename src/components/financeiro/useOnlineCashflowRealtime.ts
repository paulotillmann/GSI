"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { OnlineCashflowSource } from "@/lib/financeiro/online-types";

export interface OnlineCashflowChangeEvent {
  op: "insert" | "update" | "delete";
  ownerUserId: string | null;
  source: OnlineCashflowSource | null;
}

/** Tópico do canal privado publicado pelo trigger da migration 0031. */
export function onlineCashflowRealtimeTopic(organizationId: string): string {
  return `financeiro:online:${organizationId}`;
}

/** Só interessa à tela o que ela pode exibir: lançamentos próprios, ou todos para o administrador. */
export function isRelevantOnlineCashflowChange(
  event: OnlineCashflowChangeEvent,
  viewer: { userId: string; isAdmin: boolean },
): boolean {
  if (viewer.isAdmin) return true;
  return event.ownerUserId === null || event.ownerUserId === viewer.userId;
}

export function parseOnlineCashflowChange(
  payload: unknown,
): OnlineCashflowChangeEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const op = body.op;
  if (op !== "insert" && op !== "update" && op !== "delete") return null;
  const source = body.source;
  return {
    op,
    ownerUserId:
      typeof body.owner_user_id === "string" ? body.owner_user_id : null,
    source: source === "manual" || source === "whatsapp" ? source : null,
  };
}

const REFRESH_DEBOUNCE_MS = 700;
const FALLBACK_POLL_MS = 30_000;

/**
 * Mantém o Fluxo de Caixa Online sincronizado com lançamentos feitos fora da tela
 * (WhatsApp/N8N, outra aba, outro usuário). Escuta o canal privado da organização;
 * se o canal cair, recarrega a cada 30 s até reconectar. Também recarrega ao voltar
 * para a aba, cobrindo avisos perdidos enquanto ela estava em segundo plano.
 */
export function useOnlineCashflowRealtime(options: {
  organizationId: string;
  userId: string;
  isAdmin: boolean;
  onRefresh: () => void;
  onChange?: (event: OnlineCashflowChangeEvent) => void;
}) {
  const { organizationId, userId, isAdmin } = options;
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
      // Canal privado: o Realtime autoriza pelo JWT da sessão (policy em realtime.messages).
      await supabase.realtime.setAuth();
      if (disposed) return;

      channel = supabase
        .channel(onlineCashflowRealtimeTopic(organizationId), {
          config: { private: true },
        })
        .on("broadcast", { event: "entry_changed" }, (message) => {
          const event = parseOnlineCashflowChange(message.payload);
          if (!event || !isRelevantOnlineCashflowChange(event, { userId, isAdmin })) {
            return;
          }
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
  }, [organizationId, userId, isAdmin]);
}
