export type Role = 'admin' | 'trainer' | 'reception' | 'client'
export type BookingStatus = 'booked' | 'waitlist' | 'cancelled' | 'attended' | 'no_show'
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'other'

export interface Profile {
  id: string
  role: Role
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  birth_date: string | null
  gender: string | null
  avatar_url: string | null
  trainer_id: string | null
  qr_token: string
  consent_privacy: boolean
  consent_marketing: boolean
  consent_photos: boolean
  consent_at: string | null
  referral_code: string | null
  referred_by: string | null
  is_active: boolean
  approval_status: 'pending' | 'approved' | 'rejected'
  /** cliente segnato dallo staff senza accesso all'app (0023) */
  offline: boolean
  approved_at: string | null
  rejection_reason: string | null
  rules_version: number | null
  privacy_version: number | null
  rules_accepted_at: string | null
  consent_health: boolean
  consent_health_at: string | null
  guardian_name: string | null
  guardian_phone: string | null
  guardian_email: string | null
  guardian_verified_at: string | null
  created_at: string
}

export interface GymSettings {
  id: number
  name: string
  tagline: string | null
  address: string | null
  phone: string | null
  whatsapp: string | null
  email: string | null
  instagram: string | null
  opening_hours: { day: number; label: string; open: string | null; close: string | null }[]
  cancel_hours: number
  max_capacity: number
  inactivity_days: number
  plan_change_weeks: number
  block_without_certificate: boolean
  rules_text: string
  rules_version: number
  privacy_version: number
  min_age: number
  adult_age: number
  require_photo_for_approval: boolean
}

export interface Plan {
  id: string
  name: string
  description: string | null
  kind: 'time' | 'entries'
  duration_days: number | null
  entries: number | null
  price_cents: number
  highlight: boolean
  features: string[]
  is_active: boolean
  sort: number
}

export interface Membership {
  id: string
  user_id: string
  plan_id: string | null
  plan_name: string
  start_date: string
  end_date: string | null
  entries_left: number | null
  /** giorni di validità dall'inizio: end_date la ricalcola il server con chiusure e sospensioni */
  valid_days?: number | null
  status: 'active' | 'suspended' | 'expired' | 'cancelled'
  suspended_from: string | null
  suspended_to: string | null
  price_cents: number
  discount_code: string | null
  notes: string | null
  created_at: string
}

export interface Payment {
  id: string
  user_id: string
  membership_id: string | null
  description: string
  amount_cents: number
  method: PaymentMethod
  status: 'paid' | 'pending'
  due_date: string | null
  paid_at: string | null
  receipt_number: number
  created_at: string
  /** annullato (storno): resta nello storico ma non conta negli incassi */
  voided_at?: string | null
  void_reason?: string | null
}

export interface Certificate {
  id: string
  user_id: string
  kind: string
  issued_on: string | null
  expires_on: string
  file_path: string | null
  verified: boolean
}

export interface Course {
  id: string
  name: string
  description: string | null
  color: string
  level: string | null
  duration_min: number
  capacity: number
  trainer_id: string | null
  image_url: string | null
  is_active: boolean
}

export interface SessionRow {
  id: string
  course_id: string | null
  kind: 'course' | 'event' | 'open' | 'personal'
  title: string
  description: string | null
  starts_at: string
  ends_at: string
  capacity: number
  room: string | null
  is_cancelled: boolean
  trainer_id: string | null
  trainer_name: string | null
  color: string
  booked_count: number
  waitlist_count: number
  my_status: BookingStatus | null
}

export interface Exercise {
  id: string
  name: string
  muscle_group: string
  equipment: string | null
  description: string | null
  video_url: string | null
  image_url: string | null
  images: string[]
}

export type ExerciseMedia = Pick<Exercise, 'images' | 'video_url' | 'description' | 'equipment'>

export type PlanPeriod = 'settimanale' | 'bisettimanale' | 'mensile' | 'bimestrale' | 'trimestrale'

export interface WorkoutPlan {
  id: string
  user_id: string | null
  title: string
  goal: string | null
  notes: string | null
  is_template: boolean
  is_active: boolean
  starts_on: string | null
  ends_on: string | null
  created_by: string | null
  created_at: string
  /** giorni della scheda in ordine (anche senza esercizi) */
  days: string[]
  period: PlanPeriod | null
  /** il foglio scritto dal trainer: griglie libere (null nelle schede create prima del foglio) */
  sheet: PlanSheet | null
  workout_plan_items?: WorkoutItem[]
}

/** Una griglia del foglio: la prima riga è l'intestazione, il resto lo scrive il trainer come vuole. */
export interface SheetGrid {
  id: string
  title: string
  cells: string[][]
  /** grandezza della griglia nella stampa e nel PDF, in percentuale (100 = normale) */
  size?: number
}

export interface PlanSheet {
  grids: SheetGrid[]
  /** foto degli esercizi della libreria nella scheda */
  photos?: boolean
}

export interface WorkoutItem {
  id: string
  plan_id: string
  day_label: string
  exercise_id: string | null
  exercise_name: string
  sets: number
  reps: string
  rest_sec: number | null
  load_note: string | null
  notes: string | null
  sort: number
  /** se false la foto dell'esercizio non compare nella scheda */
  show_photo: boolean
  exercises?: ExerciseMedia | null
}

export interface WorkoutLog {
  id: string
  user_id: string
  plan_item_id: string | null
  exercise_name: string
  performed_on: string
  set_number: number
  weight_kg: number | null
  reps: number | null
  note: string | null
}

export interface Measurement {
  id: string
  user_id: string
  measured_on: string
  weight_kg: number | null
  height_cm: number | null
  body_fat_pct: number | null
  muscle_mass_kg: number | null
  chest_cm: number | null
  waist_cm: number | null
  hips_cm: number | null
  arm_cm: number | null
  thigh_cm: number | null
  notes: string | null
  created_by?: string | null
}

export interface Goal {
  id: string
  user_id: string
  title: string
  target_value: number | null
  unit: string | null
  due_on: string | null
  is_done: boolean
}

export interface Announcement {
  id: string
  title: string
  body: string
  category: string
  image_url: string | null
  is_pinned: boolean
  is_urgent: boolean
  expires_at: string | null
  audience: 'all' | 'clients' | 'staff'
  published_at: string
}

export interface Notification {
  id: string
  user_id: string
  title: string
  body: string | null
  link: string | null
  kind: string
  read_at: string | null
  created_at: string
}

export interface Message {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  read_at: string | null
  created_at: string
}

export interface StaffMember {
  id: string
  first_name: string
  last_name: string
  role: Role
  avatar_url: string | null
}

export interface Lead {
  id: string
  full_name: string
  phone: string | null
  email: string | null
  source: string | null
  status: 'new' | 'contacted' | 'trial' | 'converted' | 'lost'
  trial_date: string | null
  notes: string | null
  created_at: string
}

export interface Product {
  id: string
  name: string
  category: string
  price_cents: number
  stock: number
  is_active: boolean
}

export interface PersonalRecord {
  user_id: string
  exercise_key: string
  exercise_name: string
  weight_kg: number
  previous_kg: number | null
  achieved_on: string
}

export interface UserBadge {
  user_id: string
  code: string
  earned_at: string
}

export interface ProgressPhoto {
  id: string
  user_id: string
  file_path: string
  taken_on: string
  note: string | null
  shared_with_coach: boolean
  created_at?: string
  url?: string | null
}

/** Tessera ingressi di un cliente a mano: griglia libera, pagata o no a prescindere da quando finisce. */
export interface ManualCard {
  id: string
  user_id: string
  title: string
  /** rows: ogni riga è un ingresso (prima riga = titoli); boxes: ogni casella è un ingresso */
  layout: 'rows' | 'boxes'
  cells: string[][]
  completed: boolean
  paid: boolean
  paid_on: string | null
  amount_cents: number | null
  notes: string | null
  /** inizio validità; valid_days null = nessuna scadenza; expires_on calcolata dal server (con le chiusure) */
  starts_on: string | null
  valid_days: number | null
  expires_on: string | null
  created_at: string
  updated_at: string
}
