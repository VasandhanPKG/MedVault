-- New profiles must not be given a blood group the patient never entered.
-- Existing rows are not changed: a stored 'O+' may be genuine.
ALTER TABLE public.users ALTER COLUMN blood_group SET DEFAULT 'Not set';
