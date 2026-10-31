export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      rack_config: {
        Row: {
          config: Json
          id: string
          updated_at: string
        }
        Insert: {
          config?: Json
          id?: string
          updated_at?: string
        }
        Update: {
          config?: Json
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      rack_manual_placements: {
        Row: {
          aisle: string
          area: string | null
          item_position: number
          koli: number | null
          location_type: string
          origin_key: string
          rack: number
          rack_type: string
          shelving: number
          side: string
          sku: string
          updated_at: string
        }
        Insert: {
          aisle: string
          area?: string | null
          item_position: number
          koli?: number | null
          location_type: string
          origin_key: string
          rack: number
          rack_type: string
          shelving: number
          side: string
          sku: string
          updated_at?: string
        }
        Update: {
          aisle?: string
          area?: string | null
          item_position?: number
          koli?: number | null
          location_type?: string
          origin_key?: string
          rack?: number
          rack_type?: string
          shelving?: number
          side?: string
          sku?: string
          updated_at?: string
        }
        Relationships: []
      }
      sku_bundles: {
        Row: {
          bom_barcode: string
          bundle_barcode: string
          sku_name: string
          updated_at: string
        }
        Insert: {
          bom_barcode: string
          bundle_barcode: string
          sku_name?: string
          updated_at?: string
        }
        Update: {
          bom_barcode?: string
          bundle_barcode?: string
          sku_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      sku_combo_dataset: {
        Row: {
          data: Json
          data_gz: string | null
          file_name: string
          id: string
          updated_at: string
        }
        Insert: {
          data: Json
          data_gz?: string | null
          file_name?: string
          id?: string
          updated_at?: string
        }
        Update: {
          data?: Json
          data_gz?: string | null
          file_name?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      sku_koli_sizes: {
        Row: {
          brand: string
          height_cm: number
          length_cm: number
          name: string
          sku: string
          updated_at: string
          width_cm: number
        }
        Insert: {
          brand?: string
          height_cm: number
          length_cm: number
          name?: string
          sku: string
          updated_at?: string
          width_cm: number
        }
        Update: {
          brand?: string
          height_cm?: number
          length_cm?: number
          name?: string
          sku?: string
          updated_at?: string
          width_cm?: number
        }
        Relationships: []
      }
      sku_pack_sizes: {
        Row: {
          brand: string
          name: string
          pcs_per_koli: number
          sku: string
          updated_at: string
        }
        Insert: {
          brand?: string
          name?: string
          pcs_per_koli: number
          sku: string
          updated_at?: string
        }
        Update: {
          brand?: string
          name?: string
          pcs_per_koli?: number
          sku?: string
          updated_at?: string
        }
        Relationships: []
      }
      warehouse_layout_rows: {
        Row: {
          brand: string
          id: number
          item_position: number | null
          location_type: string
          name: string
          qty: number
          rack: number
          shelving: number
          side: string
          sku: string
          updated_at: string
          zone: string
        }
        Insert: {
          brand?: string
          id?: never
          item_position?: number | null
          location_type?: string
          name: string
          qty?: number
          rack: number
          shelving: number
          side: string
          sku: string
          updated_at?: string
          zone: string
        }
        Update: {
          brand?: string
          id?: never
          item_position?: number | null
          location_type?: string
          name?: string
          qty?: number
          rack?: number
          shelving?: number
          side?: string
          sku?: string
          updated_at?: string
          zone?: string
        }
        Relationships: []
      }
      warehouse_rows: {
        Row: {
          brand: string
          id: number
          item_position: number | null
          location_type: string
          name: string
          qty: number
          rack: number
          shelving: number
          side: string
          sku: string
          updated_at: string
          zone: string
        }
        Insert: {
          brand?: string
          id?: never
          item_position?: number | null
          location_type?: string
          name: string
          qty?: number
          rack: number
          shelving: number
          side: string
          sku: string
          updated_at?: string
          zone: string
        }
        Update: {
          brand?: string
          id?: never
          item_position?: number | null
          location_type?: string
          name?: string
          qty?: number
          rack?: number
          shelving?: number
          side?: string
          sku?: string
          updated_at?: string
          zone?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
