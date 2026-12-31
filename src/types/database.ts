/**
 * Tipagem do schema Supabase — atualizada na SPEC-01 para refletir
 * `supabase/migrations/0001_init_auth_org_rbac.sql`.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          timezone: string;
          ui_font: "urbanist" | "inter" | "plus-jakarta-sans" | "dm-sans";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          timezone?: string;
          ui_font?: "urbanist" | "inter" | "plus-jakarta-sans" | "dm-sans";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          timezone?: string;
          ui_font?: "urbanist" | "inter" | "plus-jakarta-sans" | "dm-sans";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          user_id: string;
          organization_id: string;
          name: string;
          email: string;
          phone: string | null;
          role: "administrador" | "usuario";
          status: "pending" | "active" | "disabled";
          invited_at: string | null;
          activated_at: string | null;
          disabled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          organization_id: string;
          name: string;
          email: string;
          phone?: string | null;
          role: "administrador" | "usuario";
          status?: "pending" | "active" | "disabled";
          invited_at?: string | null;
          activated_at?: string | null;
          disabled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          organization_id?: string;
          name?: string;
          email?: string;
          phone?: string | null;
          role?: "administrador" | "usuario";
          status?: "pending" | "active" | "disabled";
          invited_at?: string | null;
          activated_at?: string | null;
          disabled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      module_permissions: {
        Row: {
          user_id: string;
          organization_id: string;
          module_key: string;
          can_view: boolean;
          can_create: boolean;
          can_edit: boolean;
          can_delete: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          organization_id: string;
          module_key: string;
          can_view?: boolean;
          can_create?: boolean;
          can_edit?: boolean;
          can_delete?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          organization_id?: string;
          module_key?: string;
          can_view?: boolean;
          can_create?: boolean;
          can_edit?: boolean;
          can_delete?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "module_permissions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
      audit_events: {
        Row: {
          id: string;
          organization_id: string;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          metadata_sanitized: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          actor_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          metadata_sanitized?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          actor_id?: string | null;
          action?: string;
          entity_type?: string;
          entity_id?: string | null;
          metadata_sanitized?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      evolution_settings: {
        Row: {
          organization_id: string;
          base_url: string;
          instance_name: string;
          api_key: string;
          webhook_secret: string;
          api_version: "v1" | "v2";
          allowed_origins: string[];
          is_active: boolean;
          last_tested_at: string | null;
          last_test_status: "connected" | "disconnected" | "error" | null;
          last_test_message: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          base_url?: string;
          instance_name?: string;
          api_key?: string;
          webhook_secret?: string;
          api_version?: "v1" | "v2";
          allowed_origins?: string[];
          is_active?: boolean;
          last_tested_at?: string | null;
          last_test_status?: "connected" | "disconnected" | "error" | null;
          last_test_message?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          base_url?: string;
          instance_name?: string;
          api_key?: string;
          webhook_secret?: string;
          api_version?: "v1" | "v2";
          allowed_origins?: string[];
          is_active?: boolean;
          last_tested_at?: string | null;
          last_test_status?: "connected" | "disconnected" | "error" | null;
          last_test_message?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "evolution_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      clients: {
        Row: {
          id: string;
          organization_id: string;
          kind: "pf" | "pj";
          display_name: string;
          legal_name: string | null;
          document: string | null;
          state_registration: string | null;
          municipal_registration: string | null;
          contact_name: string;
          business_phone: string | null;
          whatsapp: string | null;
          email: string | null;
          zip_code: string | null;
          street: string | null;
          number: string | null;
          complement: string | null;
          district: string | null;
          city: string | null;
          state: string | null;
          notes: string | null;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          kind: "pf" | "pj";
          display_name: string;
          legal_name?: string | null;
          document?: string | null;
          state_registration?: string | null;
          municipal_registration?: string | null;
          contact_name: string;
          business_phone?: string | null;
          whatsapp?: string | null;
          email?: string | null;
          zip_code?: string | null;
          street?: string | null;
          number?: string | null;
          complement?: string | null;
          district?: string | null;
          city?: string | null;
          state?: string | null;
          notes?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          kind?: "pf" | "pj";
          display_name?: string;
          legal_name?: string | null;
          document?: string | null;
          state_registration?: string | null;
          municipal_registration?: string | null;
          contact_name?: string;
          business_phone?: string | null;
          whatsapp?: string | null;
          email?: string | null;
          zip_code?: string | null;
          street?: string | null;
          number?: string | null;
          complement?: string | null;
          district?: string | null;
          city?: string | null;
          state?: string | null;
          notes?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clients_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_interactions: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          actor_id: string | null;
          kind: "whatsapp" | "telefone" | "email" | "visita" | "reuniao";
          origin: "manual" | "system";
          occurred_at: string;
          description: string;
          outcome: string;
          next_contact_at: string | null;
          external_message_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          actor_id?: string | null;
          kind: "whatsapp" | "telefone" | "email" | "visita" | "reuniao";
          origin?: "manual" | "system";
          occurred_at?: string;
          description: string;
          outcome: string;
          next_contact_at?: string | null;
          external_message_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          client_id?: string;
          actor_id?: string | null;
          kind?: "whatsapp" | "telefone" | "email" | "visita" | "reuniao";
          origin?: "manual" | "system";
          occurred_at?: string;
          description?: string;
          outcome?: string;
          next_contact_at?: string | null;
          external_message_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_interactions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_interactions_client_org_fkey";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      appointments: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string | null;
          client_label: string | null;
          title: string;
          kind: "visita" | "instalacao" | "manutencao" | "reuniao" | "outro";
          starts_at: string;
          ends_at: string | null;
          address: string | null;
          description: string | null;
          creator_id: string | null;
          updated_by: string | null;
          status: "scheduled" | "completed" | "cancelled";
          cancelled_at: string | null;
          cancel_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          client_id?: string | null;
          client_label?: string | null;
          title: string;
          kind?: "visita" | "instalacao" | "manutencao" | "reuniao" | "outro";
          starts_at: string;
          ends_at?: string | null;
          address?: string | null;
          description?: string | null;
          creator_id?: string | null;
          updated_by?: string | null;
          status?: "scheduled" | "completed" | "cancelled";
          cancelled_at?: string | null;
          cancel_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          client_id?: string | null;
          client_label?: string | null;
          title?: string;
          kind?: "visita" | "instalacao" | "manutencao" | "reuniao" | "outro";
          starts_at?: string;
          ends_at?: string | null;
          address?: string | null;
          description?: string | null;
          creator_id?: string | null;
          updated_by?: string | null;
          status?: "scheduled" | "completed" | "cancelled";
          cancelled_at?: string | null;
          cancel_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "appointments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appointments_client_org_fkey";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      appointment_assignees: {
        Row: {
          appointment_id: string;
          user_id: string;
          organization_id: string;
          assigned_by: string | null;
          created_at: string;
        };
        Insert: {
          appointment_id: string;
          user_id: string;
          organization_id: string;
          assigned_by?: string | null;
          created_at?: string;
        };
        Update: {
          appointment_id?: string;
          user_id?: string;
          organization_id?: string;
          assigned_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "appointment_assignees_appt_org_fkey";
            columns: ["appointment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "appointments";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "appointment_assignees_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
      appointment_history: {
        Row: {
          id: string;
          organization_id: string;
          appointment_id: string;
          actor_id: string | null;
          event_type:
            | "created"
            | "updated"
            | "assignees_changed"
            | "cancelled"
            | "reopened"
            | "completed"
            | "notification_queued";
          authorization_scope: "admin_team" | "creator" | "assignee" | "system";
          summary: string;
          changes: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          appointment_id: string;
          actor_id?: string | null;
          event_type:
            | "created"
            | "updated"
            | "assignees_changed"
            | "cancelled"
            | "reopened"
            | "completed"
            | "notification_queued";
          authorization_scope?: "admin_team" | "creator" | "assignee" | "system";
          summary: string;
          changes?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          appointment_id?: string;
          actor_id?: string | null;
          event_type?:
            | "created"
            | "updated"
            | "assignees_changed"
            | "cancelled"
            | "reopened"
            | "completed"
            | "notification_queued";
          authorization_scope?: "admin_team" | "creator" | "assignee" | "system";
          summary?: string;
          changes?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "appointment_history_appt_org_fkey";
            columns: ["appointment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "appointments";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      notification_outbox: {
        Row: {
          id: string;
          organization_id: string;
          channel: "whatsapp" | "email" | "internal";
          event_type: string;
          entity_type: string;
          entity_id: string;
          recipient_user_id: string | null;
          recipient_phone: string | null;
          recipient_name: string;
          dedupe_key: string;
          payload_hash: string;
          message_text: string;
          metadata: Json;
          status: "pending" | "sent" | "failed" | "skipped_no_phone" | "cancelled";
          attempts: number;
          last_error: string | null;
          external_message_id: string | null;
          scheduled_for: string;
          sent_at: string | null;
          next_retry_at: string | null;
          locked_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          channel?: "whatsapp" | "email" | "internal";
          event_type: string;
          entity_type: string;
          entity_id: string;
          recipient_user_id?: string | null;
          recipient_phone?: string | null;
          recipient_name?: string;
          dedupe_key: string;
          payload_hash: string;
          message_text: string;
          metadata?: Json;
          status?: "pending" | "sent" | "failed" | "skipped_no_phone" | "cancelled";
          attempts?: number;
          last_error?: string | null;
          external_message_id?: string | null;
          scheduled_for?: string;
          sent_at?: string | null;
          next_retry_at?: string | null;
          locked_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          channel?: "whatsapp" | "email" | "internal";
          event_type?: string;
          entity_type?: string;
          entity_id?: string;
          recipient_user_id?: string | null;
          recipient_phone?: string | null;
          recipient_name?: string;
          dedupe_key?: string;
          payload_hash?: string;
          message_text?: string;
          metadata?: Json;
          status?: "pending" | "sent" | "failed" | "skipped_no_phone" | "cancelled";
          attempts?: number;
          last_error?: string | null;
          external_message_id?: string | null;
          scheduled_for?: string;
          sent_at?: string | null;
          next_retry_at?: string | null;
          locked_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      whatsapp_agent_authorizations: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          phone_e164: string;
          label: string;
          is_active: boolean;
          receives_financial_alerts: boolean;
          receives_task_alerts: boolean;
          receives_service_note_alerts: boolean;
          verified_at: string | null;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          phone_e164: string;
          label?: string;
          is_active?: boolean;
          receives_financial_alerts?: boolean;
          receives_task_alerts?: boolean;
          receives_service_note_alerts?: boolean;
          verified_at?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          phone_e164?: string;
          label?: string;
          is_active?: boolean;
          receives_financial_alerts?: boolean;
          receives_task_alerts?: boolean;
          receives_service_note_alerts?: boolean;
          verified_at?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      whatsapp_webhook_events: {
        Row: {
          id: string;
          organization_id: string;
          external_event_id: string;
          event_type: string;
          instance_name: string;
          sender_phone_hash: string;
          sender_phone_masked: string;
          authorized_user_id: string | null;
          message_kind: "text" | "audio" | "unsupported" | "ignored";
          status:
            | "received"
            | "ignored_unauthorized"
            | "ignored_event"
            | "rate_limited"
            | "needs_clarification"
            | "processed"
            | "failed";
          sanitized_error: string | null;
          related_entity_type: string | null;
          related_entity_id: string | null;
          attempts: number;
          received_at: string;
          processed_at: string | null;
          expires_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          external_event_id: string;
          event_type: string;
          instance_name?: string;
          sender_phone_hash: string;
          sender_phone_masked?: string;
          authorized_user_id?: string | null;
          message_kind: "text" | "audio" | "unsupported" | "ignored";
          status:
            | "received"
            | "ignored_unauthorized"
            | "ignored_event"
            | "rate_limited"
            | "needs_clarification"
            | "processed"
            | "failed";
          sanitized_error?: string | null;
          related_entity_type?: string | null;
          related_entity_id?: string | null;
          attempts?: number;
          received_at?: string;
          processed_at?: string | null;
          expires_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          external_event_id?: string;
          event_type?: string;
          instance_name?: string;
          sender_phone_hash?: string;
          sender_phone_masked?: string;
          authorized_user_id?: string | null;
          message_kind?: "text" | "audio" | "unsupported" | "ignored";
          status?:
            | "received"
            | "ignored_unauthorized"
            | "ignored_event"
            | "rate_limited"
            | "needs_clarification"
            | "processed"
            | "failed";
          sanitized_error?: string | null;
          related_entity_type?: string | null;
          related_entity_id?: string | null;
          attempts?: number;
          received_at?: string;
          processed_at?: string | null;
          expires_at?: string;
        };
        Relationships: [];
      };
      whatsapp_agent_sessions: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          phone_e164: string;
          pending_intent: Json;
          missing_fields: string[];
          expires_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          phone_e164: string;
          pending_intent?: Json;
          missing_fields?: string[];
          expires_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          phone_e164?: string;
          pending_intent?: Json;
          missing_fields?: string[];
          expires_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      client_notes: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          author_id: string;
          source: "web" | "whatsapp";
          title: string;
          transcription_text: string;
          summary_text: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          author_id: string;
          source: "web" | "whatsapp";
          title: string;
          transcription_text: string;
          summary_text?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          client_id?: string;
          author_id?: string;
          source?: "web" | "whatsapp";
          title?: string;
          transcription_text?: string;
          summary_text?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      item_categories: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "item_categories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      catalog_items: {
        Row: {
          id: string;
          organization_id: string;
          item_type: "produto" | "servico";
          category_id: string | null;
          name: string;
          description: string | null;
          unit: string;
          base_price: number;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          item_type: "produto" | "servico";
          category_id?: string | null;
          name: string;
          description?: string | null;
          unit: string;
          base_price: number | string;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          item_type?: "produto" | "servico";
          category_id?: string | null;
          name?: string;
          description?: string | null;
          unit?: string;
          base_price?: number | string;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "catalog_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "catalog_items_category_org_fkey";
            columns: ["category_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "item_categories";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      document_sequences: {
        Row: {
          organization_id: string;
          document_type: "quote" | "order";
          next_value: number;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          document_type: "quote" | "order";
          next_value?: number;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          document_type?: "quote" | "order";
          next_value?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      quotes: {
        Row: {
          id: string;
          organization_id: string;
          sequential_number: number;
          client_id: string;
          status:
            | "rascunho"
            | "enviado"
            | "aprovado"
            | "recusado"
            | "cancelado";
          valid_until: string;
          notes: string | null;
          subtotal: number | string;
          item_discount_total: number | string;
          overall_discount: number | string;
          total: number | string;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          sequential_number: number;
          client_id: string;
          status?:
            | "rascunho"
            | "enviado"
            | "aprovado"
            | "recusado"
            | "cancelado";
          valid_until: string;
          notes?: string | null;
          subtotal: number | string;
          item_discount_total?: number | string;
          overall_discount?: number | string;
          total: number | string;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          sequential_number?: number;
          client_id?: string;
          status?:
            | "rascunho"
            | "enviado"
            | "aprovado"
            | "recusado"
            | "cancelado";
          valid_until?: string;
          notes?: string | null;
          subtotal?: number | string;
          item_discount_total?: number | string;
          overall_discount?: number | string;
          total?: number | string;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quotes_client_org_fkey";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      quote_items: {
        Row: {
          id: string;
          organization_id: string;
          quote_id: string;
          sort_order: number;
          catalog_item_id: string | null;
          item_type: "produto" | "servico";
          description_snapshot: string;
          unit_snapshot: string;
          qty: number | string;
          suggested_unit_price: number | string | null;
          unit_price: number | string;
          item_discount: number | string;
          line_total: number | string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          quote_id: string;
          sort_order?: number;
          catalog_item_id?: string | null;
          item_type: "produto" | "servico";
          description_snapshot: string;
          unit_snapshot: string;
          qty: number | string;
          suggested_unit_price?: number | string | null;
          unit_price: number | string;
          item_discount?: number | string;
          line_total: number | string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          quote_id?: string;
          sort_order?: number;
          catalog_item_id?: string | null;
          item_type?: "produto" | "servico";
          description_snapshot?: string;
          unit_snapshot?: string;
          qty?: number | string;
          suggested_unit_price?: number | string | null;
          unit_price?: number | string;
          item_discount?: number | string;
          line_total?: number | string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quote_items_quote_org_fkey";
            columns: ["quote_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "quotes";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      orders: {
        Row: {
          id: string;
          organization_id: string;
          sequential_number: number;
          source_quote_id: string;
          client_id: string;
          status: "confirmado" | "em_execucao" | "concluido" | "cancelado";
          confirmed_at: string;
          notes: string | null;
          subtotal: number | string;
          item_discount_total: number | string;
          overall_discount: number | string;
          total: number | string;
          payment_terms: Json;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          sequential_number: number;
          source_quote_id: string;
          client_id: string;
          status?: "confirmado" | "em_execucao" | "concluido" | "cancelado";
          confirmed_at?: string;
          notes?: string | null;
          subtotal: number | string;
          item_discount_total?: number | string;
          overall_discount?: number | string;
          total: number | string;
          payment_terms?: Json;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          sequential_number?: number;
          source_quote_id?: string;
          client_id?: string;
          status?: "confirmado" | "em_execucao" | "concluido" | "cancelado";
          confirmed_at?: string;
          notes?: string | null;
          subtotal?: number | string;
          item_discount_total?: number | string;
          overall_discount?: number | string;
          total?: number | string;
          payment_terms?: Json;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "orders_source_quote_org_fkey";
            columns: ["source_quote_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "quotes";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "orders_client_org_fkey";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      order_items: {
        Row: {
          id: string;
          organization_id: string;
          order_id: string;
          sort_order: number;
          catalog_item_id: string | null;
          item_type: "produto" | "servico";
          description_snapshot: string;
          unit_snapshot: string;
          qty: number | string;
          suggested_unit_price: number | string | null;
          unit_price: number | string;
          item_discount: number | string;
          line_total: number | string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          order_id: string;
          sort_order?: number;
          catalog_item_id?: string | null;
          item_type: "produto" | "servico";
          description_snapshot: string;
          unit_snapshot: string;
          qty: number | string;
          suggested_unit_price?: number | string | null;
          unit_price: number | string;
          item_discount?: number | string;
          line_total: number | string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          order_id?: string;
          sort_order?: number;
          catalog_item_id?: string | null;
          item_type?: "produto" | "servico";
          description_snapshot?: string;
          unit_snapshot?: string;
          qty?: number | string;
          suggested_unit_price?: number | string | null;
          unit_price?: number | string;
          item_discount?: number | string;
          line_total?: number | string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_order_org_fkey";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      commercial_status_history: {
        Row: {
          id: string;
          organization_id: string;
          entity_type: "quote" | "order";
          quote_id: string | null;
          order_id: string | null;
          event_type:
            | "quote_created"
            | "quote_updated"
            | "quote_status_changed"
            | "quote_sent_whatsapp"
            | "manual_price_override"
            | "quote_converted_to_order"
            | "order_created"
            | "order_status_changed";
          from_status: string | null;
          to_status: string | null;
          note: string | null;
          metadata: Json;
          actor_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          entity_type: "quote" | "order";
          quote_id?: string | null;
          order_id?: string | null;
          event_type:
            | "quote_created"
            | "quote_updated"
            | "quote_status_changed"
            | "quote_sent_whatsapp"
            | "manual_price_override"
            | "quote_converted_to_order"
            | "order_created"
            | "order_status_changed";
          from_status?: string | null;
          to_status?: string | null;
          note?: string | null;
          metadata?: Json;
          actor_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          entity_type?: "quote" | "order";
          quote_id?: string | null;
          order_id?: string | null;
          event_type?:
            | "quote_created"
            | "quote_updated"
            | "quote_status_changed"
            | "quote_sent_whatsapp"
            | "manual_price_override"
            | "quote_converted_to_order"
            | "order_created"
            | "order_status_changed";
          from_status?: string | null;
          to_status?: string | null;
          note?: string | null;
          metadata?: Json;
          actor_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      reminders: {
        Row: {
          id: string;
          organization_id: string;
          owner_user_id: string;
          client_id: string | null;
          client_label: string | null;
          source_type:
            | "manual"
            | "appointment"
            | "crm_next_contact"
            | "quote"
            | "agent_whatsapp";
          source_id: string | null;
          title: string;
          description: string | null;
          due_at: string;
          status: "pending" | "done" | "cancelled";
          origin: "web" | "system" | "whatsapp_agent";
          completed_at: string | null;
          whatsapp_notify: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          owner_user_id: string;
          client_id?: string | null;
          client_label?: string | null;
          source_type?:
            | "manual"
            | "appointment"
            | "crm_next_contact"
            | "quote"
            | "agent_whatsapp";
          source_id?: string | null;
          title: string;
          description?: string | null;
          due_at: string;
          status?: "pending" | "done" | "cancelled";
          origin?: "web" | "system" | "whatsapp_agent";
          completed_at?: string | null;
          whatsapp_notify?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          owner_user_id?: string;
          client_id?: string | null;
          client_label?: string | null;
          source_type?:
            | "manual"
            | "appointment"
            | "crm_next_contact"
            | "quote"
            | "agent_whatsapp";
          source_id?: string | null;
          title?: string;
          description?: string | null;
          due_at?: string;
          status?: "pending" | "done" | "cancelled";
          origin?: "web" | "system" | "whatsapp_agent";
          completed_at?: string | null;
          whatsapp_notify?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_preferences: {
        Row: {
          user_id: string;
          organization_id: string;
          daily_summary_enabled: boolean;
          daily_summary_time: string;
          timezone: string;
          quote_reminders_enabled: boolean;
          whatsapp_notifications_enabled: boolean;
          reminder_lead_minutes: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          organization_id: string;
          daily_summary_enabled?: boolean;
          daily_summary_time?: string;
          timezone?: string;
          quote_reminders_enabled?: boolean;
          whatsapp_notifications_enabled?: boolean;
          reminder_lead_minutes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          organization_id?: string;
          daily_summary_enabled?: boolean;
          daily_summary_time?: string;
          timezone?: string;
          quote_reminders_enabled?: boolean;
          whatsapp_notifications_enabled?: boolean;
          reminder_lead_minutes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      financial_categories: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          movement_type: "receita" | "despesa";
          is_system_default: boolean;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          movement_type: "receita" | "despesa";
          is_system_default?: boolean;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          movement_type?: "receita" | "despesa";
          is_system_default?: boolean;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "financial_categories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      cash_movements: {
        Row: {
          id: string;
          organization_id: string;
          movement_type: "receita" | "despesa";
          category_id: string;
          effective_at: string;
          description: string;
          amount: number | string;
          method: "pix" | "dinheiro" | "cartao" | "outros";
          source_type: "manual" | "settlement";
          source_id: string | null;
          status: "realizado" | "cancelado" | "estornado";
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancel_reason: string | null;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          movement_type: "receita" | "despesa";
          category_id: string;
          effective_at: string;
          description: string;
          amount: number | string;
          method: "pix" | "dinheiro" | "cartao" | "outros";
          source_type?: "manual" | "settlement";
          source_id?: string | null;
          status?: "realizado" | "cancelado" | "estornado";
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancel_reason?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          movement_type?: "receita" | "despesa";
          category_id?: string;
          effective_at?: string;
          description?: string;
          amount?: number | string;
          method?: "pix" | "dinheiro" | "cartao" | "outros";
          source_type?: "manual" | "settlement";
          source_id?: string | null;
          status?: "realizado" | "cancelado" | "estornado";
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancel_reason?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cash_movements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_movements_category_org_type_fkey";
            columns: ["category_id", "organization_id", "movement_type"];
            isOneToOne: false;
            referencedRelation: "financial_categories";
            referencedColumns: ["id", "organization_id", "movement_type"];
          },
        ];
      };
      movement_attachments: {
        Row: {
          id: string;
          organization_id: string;
          movement_id: string;
          private_storage_path: string;
          file_name: string;
          content_type:
            | "application/pdf"
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          file_size_bytes: number;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          movement_id: string;
          private_storage_path: string;
          file_name: string;
          content_type:
            | "application/pdf"
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          file_size_bytes?: number;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          movement_id?: string;
          private_storage_path?: string;
          file_name?: string;
          content_type?:
            | "application/pdf"
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          file_size_bytes?: number;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "movement_attachments_movement_org_fkey";
            columns: ["movement_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "cash_movements";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      payables: {
        Row: {
          id: string;
          organization_id: string;
          supplier_name: string;
          category_id: string;
          description: string;
          issue_date: string;
          total_amount: number | string;
          status: "aberto" | "parcial" | "quitado" | "cancelado";
          notes: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancel_reason: string | null;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          supplier_name: string;
          category_id: string;
          description: string;
          issue_date?: string;
          total_amount: number | string;
          status?: "aberto" | "parcial" | "quitado" | "cancelado";
          notes?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancel_reason?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          supplier_name?: string;
          category_id?: string;
          description?: string;
          issue_date?: string;
          total_amount?: number | string;
          status?: "aberto" | "parcial" | "quitado" | "cancelado";
          notes?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancel_reason?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payable_attachments: {
        Row: {
          id: string;
          organization_id: string;
          payable_id: string;
          private_storage_path: string;
          file_name: string;
          content_type:
            | "application/pdf"
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          file_size_bytes: number;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          payable_id: string;
          private_storage_path: string;
          file_name: string;
          content_type:
            | "application/pdf"
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          file_size_bytes?: number;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          payable_id?: string;
          private_storage_path?: string;
          file_name?: string;
          content_type?:
            | "application/pdf"
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          file_size_bytes?: number;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      receivables: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          source_order_id: string | null;
          category_id: string;
          description: string;
          issue_date: string;
          total_amount: number | string;
          payment_terms: Json;
          status: "aberto" | "parcial" | "quitado" | "cancelado";
          notes: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancel_reason: string | null;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          source_order_id?: string | null;
          category_id: string;
          description: string;
          issue_date?: string;
          total_amount: number | string;
          payment_terms?: Json;
          status?: "aberto" | "parcial" | "quitado" | "cancelado";
          notes?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancel_reason?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          client_id?: string;
          source_order_id?: string | null;
          category_id?: string;
          description?: string;
          issue_date?: string;
          total_amount?: number | string;
          payment_terms?: Json;
          status?: "aberto" | "parcial" | "quitado" | "cancelado";
          notes?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancel_reason?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      financial_installments: {
        Row: {
          id: string;
          organization_id: string;
          direction: "payable" | "receivable";
          payable_id: string | null;
          receivable_id: string | null;
          installment_no: number;
          kind: "entrada" | "parcela";
          amount: number | string;
          settled_amount: number | string;
          due_date: string;
          status: "aberto" | "parcial" | "quitado" | "cancelado";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          direction: "payable" | "receivable";
          payable_id?: string | null;
          receivable_id?: string | null;
          installment_no: number;
          kind?: "entrada" | "parcela";
          amount: number | string;
          settled_amount?: number | string;
          due_date: string;
          status?: "aberto" | "parcial" | "quitado" | "cancelado";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          direction?: "payable" | "receivable";
          payable_id?: string | null;
          receivable_id?: string | null;
          installment_no?: number;
          kind?: "entrada" | "parcela";
          amount?: number | string;
          settled_amount?: number | string;
          due_date?: string;
          status?: "aberto" | "parcial" | "quitado" | "cancelado";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      settlements: {
        Row: {
          id: string;
          organization_id: string;
          installment_id: string;
          settled_at: string;
          amount: number | string;
          method: "pix" | "dinheiro" | "cartao" | "outros";
          notes: string | null;
          idempotency_key: string | null;
          created_by: string | null;
          reversed_at: string | null;
          reversed_by: string | null;
          reverse_reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          installment_id: string;
          settled_at: string;
          amount: number | string;
          method: "pix" | "dinheiro" | "cartao" | "outros";
          notes?: string | null;
          idempotency_key?: string | null;
          created_by?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          reverse_reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          installment_id?: string;
          settled_at?: string;
          amount?: number | string;
          method?: "pix" | "dinheiro" | "cartao" | "outros";
          notes?: string | null;
          idempotency_key?: string | null;
          created_by?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          reverse_reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      online_cashflow_categories: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          entry_type: "receita" | "despesa";
          is_system_default: boolean;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          entry_type: "receita" | "despesa";
          is_system_default?: boolean;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          entry_type?: "receita" | "despesa";
          is_system_default?: boolean;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      online_cashflow_entries: {
        Row: {
          id: string;
          organization_id: string;
          owner_user_id: string;
          entry_type: "receita" | "despesa";
          category_id: string;
          reference: string;
          recorded_at: string;
          amount: string;
          payment_method:
            | "pix"
            | "dinheiro"
            | "deposito"
            | "cartao_credito"
            | "cartao_debito"
            | "cheque"
            | "outros";
          source: "manual" | "whatsapp";
          external_event_id: string | null;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          owner_user_id: string;
          entry_type: "receita" | "despesa";
          category_id: string;
          reference: string;
          recorded_at?: string;
          amount: number | string;
          payment_method?:
            | "pix"
            | "dinheiro"
            | "deposito"
            | "cartao_credito"
            | "cartao_debito"
            | "cheque"
            | "outros";
          source?: "manual" | "whatsapp";
          external_event_id?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          owner_user_id?: string;
          entry_type?: "receita" | "despesa";
          category_id?: string;
          reference?: string;
          recorded_at?: string;
          amount?: number | string;
          payment_method?:
            | "pix"
            | "dinheiro"
            | "deposito"
            | "cartao_credito"
            | "cartao_debito"
            | "cheque"
            | "outros";
          source?: "manual" | "whatsapp";
          external_event_id?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_diary_professionals: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          whatsapp_e164: string;
          cpf: string | null;
          workday_start_time: string | null;
          workday_end_time: string | null;
          workday_break_minutes: number | null;
          hourly_rate: number | string | null;
          overtime_percent: number | string | null;
          holiday_overtime_percent: number | string | null;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          whatsapp_e164: string;
          cpf?: string | null;
          workday_start_time?: string | null;
          workday_end_time?: string | null;
          workday_break_minutes?: number | null;
          hourly_rate?: number | string | null;
          overtime_percent?: number | string | null;
          holiday_overtime_percent?: number | string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          whatsapp_e164?: string;
          cpf?: string | null;
          workday_start_time?: string | null;
          workday_end_time?: string | null;
          workday_break_minutes?: number | null;
          hourly_rate?: number | string | null;
          overtime_percent?: number | string | null;
          holiday_overtime_percent?: number | string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_diary_works: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          start_date: string | null;
          address: string | null;
          latitude: number | null;
          longitude: number | null;
          google_place_id: string | null;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          start_date?: string | null;
          address?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          google_place_id?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          start_date?: string | null;
          address?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          google_place_id?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_diary_entries: {
        Row: {
          id: string;
          organization_id: string;
          professional_id: string;
          work_id: string | null;
          work_date: string;
          start_time: string;
          end_time: string | null;
          description: string;
          entry_type: "work" | "absence";
          is_full_day_absence: boolean;
          overtime_mode: "auto" | "overtime" | "holiday";
          hourly_rate_snapshot: number | string | null;
          overtime_percent_snapshot: number | string | null;
          holiday_overtime_percent_snapshot: number | string | null;
          source: "manual" | "whatsapp";
          external_event_id: string | null;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          professional_id: string;
          work_id?: string | null;
          work_date: string;
          start_time: string;
          end_time?: string | null;
          description?: string;
          entry_type?: "work" | "absence";
          is_full_day_absence?: boolean;
          overtime_mode?: "auto" | "overtime" | "holiday";
          hourly_rate_snapshot?: number | string | null;
          overtime_percent_snapshot?: number | string | null;
          holiday_overtime_percent_snapshot?: number | string | null;
          source?: "manual" | "whatsapp";
          external_event_id?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          professional_id?: string;
          work_id?: string | null;
          work_date?: string;
          start_time?: string;
          end_time?: string | null;
          description?: string;
          entry_type?: "work" | "absence";
          is_full_day_absence?: boolean;
          overtime_mode?: "auto" | "overtime" | "holiday";
          hourly_rate_snapshot?: number | string | null;
          overtime_percent_snapshot?: number | string | null;
          holiday_overtime_percent_snapshot?: number | string | null;
          source?: "manual" | "whatsapp";
          external_event_id?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_diary_entries_professional_org_fkey";
            columns: ["professional_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_diary_professionals";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_diary_entries_work_org_fkey";
            columns: ["work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_diary_works";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_categories: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_categories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_items: {
        Row: {
          id: string;
          organization_id: string;
          item_type: "peca" | "equipamento";
          category_id: string | null;
          name: string;
          quantity: number | string;
          min_quantity: number | string;
          location: string | null;
          notes: string | null;
          is_active: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          item_type: "peca" | "equipamento";
          category_id?: string | null;
          name: string;
          quantity?: number | string;
          min_quantity?: number | string;
          location?: string | null;
          notes?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          item_type?: "peca" | "equipamento";
          category_id?: string | null;
          name?: string;
          quantity?: number | string;
          min_quantity?: number | string;
          location?: string | null;
          notes?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_inventory_items_category_org";
            columns: ["category_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_categories";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          organization_id: string;
          description: string;
          is_completed: boolean;
          is_sent: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          description: string;
          is_completed?: boolean;
          is_sent?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          description?: string;
          is_completed?: boolean;
          is_sent?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      service_notes: {
        Row: {
          id: string;
          organization_id: string;
          description: string;
          is_completed: boolean;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          description: string;
          is_completed?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          description?: string;
          is_completed?: boolean;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      current_org_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      is_active_member: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_org_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      has_module_permission: {
        Args: { p_module: string; p_action?: string };
        Returns: boolean;
      };
      get_my_auth_context: {
        Args: Record<string, never>;
        Returns: Json;
      };
      get_crm_member_names: {
        Args: { p_user_ids?: string[] | null };
        Returns: { user_id: string; name: string }[];
      };
      get_agenda_members: {
        Args: { p_user_ids?: string[] | null };
        Returns: {
          user_id: string;
          name: string;
          role: string;
          status: string;
          has_phone: boolean;
        }[];
      };
      get_agenda_client_options: {
        Args: { p_search?: string | null; p_limit?: number };
        Returns: {
          id: string;
          kind: "pf" | "pj";
          display_name: string;
          legal_name: string | null;
          contact_name: string;
          address_summary: string | null;
          city: string | null;
          state: string | null;
        }[];
      };
      get_agenda_client_labels: {
        Args: { p_client_ids: string[] };
        Returns: {
          id: string;
          kind: "pf" | "pj";
          display_name: string;
          legal_name: string | null;
          contact_name: string;
        }[];
      };
      enqueue_appointment_outbox_batch: {
        Args: { p_appointment_id: string; p_entries: Json };
        Returns: Json;
      };
      get_commercial_client_labels: {
        Args: { p_client_ids: string[] };
        Returns: {
          id: string;
          display_name: string;
          legal_name: string | null;
          contact_name: string;
          whatsapp: string | null;
          business_phone: string | null;
          email: string | null;
          document: string | null;
          kind: "pf" | "pj";
          street: string | null;
          number: string | null;
          complement: string | null;
          district: string | null;
          city: string | null;
          state: string | null;
          zip_code: string | null;
        }[];
      };
      create_commercial_quote: {
        Args: {
          p_client_id: string;
          p_valid_until: string | null;
          p_notes?: string | null;
          p_overall_discount?: number | string;
          p_items?: Json;
        };
        Returns: Json;
      };
      update_commercial_quote: {
        Args: {
          p_quote_id: string;
          p_client_id: string;
          p_valid_until: string | null;
          p_notes?: string | null;
          p_overall_discount?: number | string;
          p_items?: Json;
        };
        Returns: Json;
      };
      transition_quote_status: {
        Args: {
          p_quote_id: string;
          p_next_status: string;
          p_note?: string | null;
        };
        Returns: Json;
      };
      convert_quote_to_order: {
        Args: {
          p_quote_id: string;
          p_notes?: string | null;
          p_overall_discount?: number | string;
          p_items?: Json;
          p_payment_terms?: Json;
        };
        Returns: Json;
      };
      transition_order_status: {
        Args: {
          p_order_id: string;
          p_next_status: string;
          p_note?: string | null;
        };
        Returns: Json;
      };
      sync_system_reminders_for_source: {
        Args: {
          p_source_type: string;
          p_source_id: string;
          p_owner_user_ids: string[];
          p_client_id?: string | null;
          p_title?: string;
          p_description?: string | null;
          p_due_at?: string;
          p_active?: boolean;
        };
        Returns: Json;
      };
      enqueue_lembrete_outbox: {
        Args: {
          p_entity_type: string;
          p_entity_id: string;
          p_event_type: string;
          p_dedupe_key: string;
          p_payload_hash: string;
          p_message_text: string;
          p_scheduled_for?: string;
          p_metadata?: Json;
        };
        Returns: Json;
      };
      get_lembretes_client_labels: {
        Args: { p_client_ids: string[] };
        Returns: {
          id: string;
          display_name: string;
        }[];
      };
      get_financeiro_member_names: {
        Args: { p_user_ids?: string[] | null };
        Returns: {
          user_id: string;
          name: string;
        }[];
      };
      get_financeiro_client_labels: {
        Args: { p_client_ids: string[] };
        Returns: {
          id: string;
          display_name: string;
          document: string | null;
          whatsapp: string | null;
        }[];
      };
      get_financeiro_active_clients: {
        Args: { p_search?: string | null };
        Returns: {
          id: string;
          display_name: string;
          legal_name: string | null;
          document: string | null;
          kind: "pf" | "pj";
        }[];
      };
      get_financeiro_order_labels: {
        Args: { p_order_ids: string[] };
        Returns: {
          id: string;
          sequential_number: number;
          status: string;
          confirmed_at: string;
        }[];
      };
      create_payable_with_installments: {
        Args: {
          p_supplier_name: string;
          p_category_id: string;
          p_description: string;
          p_issue_date?: string | null;
          p_notes?: string | null;
          p_installments?: Json;
        };
        Returns: Json;
      };
      update_payable_with_installments: {
        Args: {
          p_payable_id: string;
          p_supplier_name: string;
          p_category_id: string;
          p_description: string;
          p_issue_date?: string | null;
          p_notes?: string | null;
          p_installments?: Json;
        };
        Returns: Json;
      };
      create_receivable_with_installments: {
        Args: {
          p_client_id: string;
          p_category_id: string;
          p_description: string;
          p_issue_date?: string | null;
          p_notes?: string | null;
          p_installments?: Json;
          p_payment_terms?: Json;
        };
        Returns: Json;
      };
      update_receivable_with_installments: {
        Args: {
          p_receivable_id: string;
          p_client_id: string;
          p_category_id: string;
          p_description: string;
          p_issue_date?: string | null;
          p_notes?: string | null;
          p_installments?: Json;
          p_payment_terms?: Json;
        };
        Returns: Json;
      };
      settle_financial_installment: {
        Args: {
          p_installment_id: string;
          p_amount: number | string;
          p_settled_at?: string | null;
          p_method?: string;
          p_notes?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: Json;
      };
      reverse_financial_settlement: {
        Args: {
          p_settlement_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      cancel_financial_account: {
        Args: {
          p_direction: string;
          p_account_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      get_financial_alert_recipients_status: {
        Args: Record<string, never>;
        Returns: {
          authorization_id: string;
          user_id: string;
          user_name: string;
          user_role: string;
          user_status: string;
          label: string;
          phone_masked: string;
          auth_is_active: boolean;
          receives_financial_alerts: boolean;
          has_financeiro_view: boolean;
          whatsapp_notifications_enabled: boolean;
          is_eligible: boolean;
        }[];
      };
      update_organization_ui_font: {
        Args: {
          p_ui_font: string;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
