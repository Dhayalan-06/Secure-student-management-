BEGIN;

LOCK TABLE public.students IN SHARE ROW EXCLUSIVE MODE;

-- A single counter row serializes allocations and keeps deleted numbers retired.
CREATE TABLE IF NOT EXISTS public.student_registration_counter (
  singleton boolean PRIMARY KEY CHECK (singleton),
  last_number numeric(64,0) NOT NULL
);

INSERT INTO public.student_registration_counter (singleton, last_number)
SELECT true, COALESCE(MAX(registration_number::numeric), 0)
FROM public.students WHERE registration_number ~ '^[0-9]+$'
ON CONFLICT (singleton) DO UPDATE
SET last_number = GREATEST(student_registration_counter.last_number, EXCLUDED.last_number);

CREATE OR REPLACE FUNCTION public.assign_student_registration_number()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NULLIF(btrim(NEW.registration_number), '') IS NULL THEN
    IF TG_OP = 'UPDATE' AND NULLIF(btrim(OLD.registration_number), '') IS NOT NULL THEN
      NEW.registration_number := OLD.registration_number;
    ELSE
      UPDATE public.student_registration_counter SET last_number = last_number + 1
      WHERE singleton RETURNING last_number::text INTO STRICT NEW.registration_number;
    END IF;
  ELSIF NEW.registration_number ~ '^[0-9]+$' THEN
    UPDATE public.student_registration_counter
    SET last_number = GREATEST(last_number, NEW.registration_number::numeric)
    WHERE singleton;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER assign_student_registration_number
BEFORE INSERT OR UPDATE OF registration_number ON public.students
FOR EACH ROW EXECUTE FUNCTION public.assign_student_registration_number();

DO $$
DECLARE missing_id integer;
BEGIN
  FOR missing_id IN SELECT id FROM public.students
    WHERE NULLIF(btrim(registration_number), '') IS NULL ORDER BY id
  LOOP
    UPDATE public.students SET registration_number = NULL WHERE id = missing_id;
  END LOOP;
END;
$$;

COMMIT;
