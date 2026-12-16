// Shapes shared by the local database, the form renderer and the sync engine.

export type FieldType = 'choice' | 'multi_choice' | 'number' | 'integer' | 'text' | 'boolean';
export type FormKind = 'survey' | 'bird';

export interface FieldOption {
  value: string;
  label: string;
  retired?: boolean;
}

export interface DependsOn {
  key: string;
  in?: unknown[];
  not_in?: unknown[];
}

export interface FormField {
  protocol_version_id: string;
  form: FormKind;
  key: string;
  label: string;
  field_type: FieldType;
  options: FieldOption[] | null;
  units: string | null;
  help_text: string | null;
  required: boolean;
  depends_on: DependsOn | null;
  min_value: number | null;
  max_value: number | null;
  max_length: number | null;
  section: string | null;
  sort_order: number;
}

export type FormValue = string | number | boolean | string[] | null | undefined;
export type FormData = Record<string, FormValue>;

export interface Beach {
  id: string;
  name: string;
  town: string | null;
  ownership: 'public' | 'private';
  refuge: string | null;
  center_lat: number;
  center_lng: number;
}

export interface Species {
  id: string;
  common_name: string;
  scientific_name: string | null;
  alpha_code: string | null;
  family: string | null;
  foot_type: string | null;
  alt_names: string[];
  is_group: boolean;
  sort_order: number;
}

export type PhotoView = 'dorsal' | 'ventral' | 'closeup';

export type OutboxStatus = 'draft' | 'waiting' | 'uploading' | 'uploaded' | 'failed';

export interface LocalSurvey {
  id: string;
  beach_id: string | null;
  protocol_version_id: string;
  survey_date: string; // YYYY-MM-DD, local date
  started_at: string; // ISO
  turnaround_at: string | null;
  ended_at: string | null;
  participant_names: string[];
  data: FormData;
  status: OutboxStatus;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  client_created_at: string;
  submitted_at: string | null;
  uploaded_at: string | null;
}

export interface LocalBird {
  id: string;
  survey_id: string;
  bird_number: number;
  refound: boolean;
  tag_number: string | null;
  tag_body_part: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  gps_accuracy_m: number | null;
  gps_captured_at: string | null;
  lat: number | null;
  lng: number | null;
  species_id: string | null;
  species_confident: boolean;
  photo_only: boolean;
  photo_exception: string | null; // why fewer photos; null = usual back + belly rule
  data: FormData;
  created_at: string;
}

export interface LocalPhoto {
  id: string;
  bird_id: string;
  view: PhotoView;
  file_uri: string; // compressed JPEG, metadata stripped (this is what uploads)
  original_uri: string | null; // full resolution, kept until upload succeeds
  uploaded: boolean;
  created_at: string;
}
