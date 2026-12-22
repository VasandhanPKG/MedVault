-- ==============================================================================
-- 🏥 MedVault — Supabase PostgreSQL Database Schema
-- Run this SQL in your Supabase Project Dashboard -> SQL Editor -> New Query
-- ==============================================================================

-- 1. Create Users & Patient Profiles Table
CREATE TABLE IF NOT EXISTS public.users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    dob TEXT,
    gender TEXT,
    blood_group TEXT DEFAULT 'Not set',
    phone TEXT,
    height TEXT,
    weight TEXT,
    allergies JSONB DEFAULT '[]'::jsonb,
    conditions JSONB DEFAULT '[]'::jsonb,
    emergency_contact JSONB DEFAULT '{"name":"","relation":"","phone":""}'::jsonb,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Create Medical Records Table
CREATE TABLE IF NOT EXISTS public.medical_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    date TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'PDF',
    category TEXT NOT NULL DEFAULT 'Lab Report',
    status TEXT NOT NULL DEFAULT 'processed',
    size TEXT NOT NULL DEFAULT '0 KB',
    summary TEXT,
    file_url TEXT,
    extracted_markers JSONB DEFAULT '[]'::jsonb,
    raw_text TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Create Vitals Table
CREATE TABLE IF NOT EXISTS public.vitals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    systolic INTEGER NOT NULL,
    diastolic INTEGER NOT NULL,
    heart_rate INTEGER NOT NULL,
    blood_glucose INTEGER NOT NULL,
    weight_kg NUMERIC(5,2) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Create Emergency Access Tokens Table
CREATE TABLE IF NOT EXISTS public.emergency_access (
    token TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    patient_name TEXT NOT NULL,
    blood_group TEXT NOT NULL,
    allergies JSONB DEFAULT '[]'::jsonb,
    conditions JSONB DEFAULT '[]'::jsonb,
    emergency_contact JSONB NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    type TEXT NOT NULL DEFAULT 'emergency',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. Create AI Chat History Table
CREATE TABLE IF NOT EXISTS public.ai_chat (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    sources JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- Indexes for High Performance
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_medical_records_user_id ON public.medical_records(user_id);
CREATE INDEX IF NOT EXISTS idx_medical_records_date ON public.medical_records(date DESC);
CREATE INDEX IF NOT EXISTS idx_vitals_user_id ON public.vitals(user_id);
CREATE INDEX IF NOT EXISTS idx_vitals_date ON public.vitals(date ASC);
CREATE INDEX IF NOT EXISTS idx_emergency_access_token ON public.emergency_access(token);
CREATE INDEX IF NOT EXISTS idx_emergency_access_expires ON public.emergency_access(expires_at);

-- 6. Create Clinical Interviews Table (Department-Specific Adaptive AI Intake)
CREATE TABLE IF NOT EXISTS public.clinical_interviews (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    department_id TEXT NOT NULL,
    department_name TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'en',
    status TEXT NOT NULL DEFAULT 'in_progress',
    conversation JSONB DEFAULT '[]'::jsonb,
    structured_data JSONB DEFAULT '{}'::jsonb,
    summary JSONB DEFAULT '{}'::jsonb,
    red_flags JSONB DEFAULT '[]'::jsonb,
    doctor_notes TEXT,
    verified_by TEXT,
    verified_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clinical_interviews_user_id ON public.clinical_interviews(user_id);
CREATE INDEX IF NOT EXISTS idx_clinical_interviews_dept ON public.clinical_interviews(department_id);

-- 7. Health Conditions Table (patient illness timeline; columns match backend/src/services/database.ts)
CREATE TABLE IF NOT EXISTS public.health_conditions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    start_date TEXT NOT NULL,
    end_date TEXT,
    is_ongoing BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'active',
    severity TEXT NOT NULL DEFAULT 'mild',
    symptoms JSONB DEFAULT '[]'::jsonb,
    diagnosis TEXT,
    treating_doctor TEXT,
    hospital TEXT,
    outcome TEXT,
    linked_record_ids JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_health_conditions_user_id ON public.health_conditions(user_id);

-- 8. Vaccinations Table (columns match backend/src/services/database.ts)
CREATE TABLE IF NOT EXISTS public.vaccinations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    vaccine_name TEXT NOT NULL,
    target_disease TEXT,
    dose_number INTEGER NOT NULL DEFAULT 1,
    total_doses INTEGER NOT NULL DEFAULT 1,
    date_administered TEXT NOT NULL,
    next_due_date TEXT,
    manufacturer TEXT,
    batch_number TEXT,
    clinic TEXT,
    status TEXT NOT NULL DEFAULT 'completed',
    certificate_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vaccinations_user_id ON public.vaccinations(user_id);

-- ==============================================================================
-- Access control: default deny for browser roles
--
-- The frontend uses Supabase only for sign-in. All data access goes through the
-- MedVault backend with the secret key (service_role, which bypasses RLS).
-- anon / authenticated get RLS with no policies and no privileges, so the
-- publishable key in the frontend bundle cannot read or write any table.
-- Existing projects: run supabase/migrations/20261222000000_lock_down_public_tables.sql
-- ==============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_chat ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_conditions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vaccinations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;

-- ==============================================================================
-- Seed Demo User for Initial Testing
-- ==============================================================================
INSERT INTO public.users (
    id, name, email, dob, gender, blood_group, phone, height, weight,
    allergies, conditions, emergency_contact, password_hash
) VALUES (
    'usr-1',
    'Aarav Sharma',
    'aarav.sharma@example.com',
    '1992-04-18',
    'Male',
    'O+',
    '+91 98200 41122',
    '178 cm',
    '76 kg',
    '["Penicillin", "Dust mite"]'::jsonb,
    '["Pre-diabetes", "Vitamin D deficiency"]'::jsonb,
    '{"name": "Meera Sharma", "relation": "Spouse", "phone": "+91 98111 20034"}'::jsonb,
    '$2a$10$wEkgk5Z3KsmQ7iGjF7O01.f4aN5v9Bsmc8t2L2M8.1Y1q9m0.2N3y' -- Placeholder hash: no known password; demo account cannot log in until a password is set
) ON CONFLICT (id) DO NOTHING;
