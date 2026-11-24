export type ClientNoteSource = "web" | "whatsapp";

export const NOTE_SOURCE_LABELS: Record<ClientNoteSource, string> = {
  web: "Web",
  whatsapp: "WhatsApp",
};

export interface ClientNoteView {
  id: string;
  clientId: string;
  clientName: string;
  authorId: string;
  authorName: string;
  source: ClientNoteSource;
  title: string;
  transcriptionText: string;
  summaryText: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotasDashboardData {
  notes: ClientNoteView[];
  counts: {
    total: number;
    web: number;
    whatsapp: number;
  };
}

