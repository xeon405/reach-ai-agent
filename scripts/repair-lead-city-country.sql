-- Repair the two Google Maps import bugs that reached live rows.
--
-- 1. `city` / `country`. parseCityCountry assumed every formattedAddress has a
--    country part. A three-part address ("2501 E 11th St, Austin, TX 78702")
--    therefore stored the street in `city` and "tx 78702" in `country`. `city`
--    is fed to the cold-email writer as a lead fact, so this reached the mail.
--    The city is the second comma part for every affected row (checked below).
--
-- 2. `job_title`. The search phrase ("boutique b2b agencies", "gym") was stored
--    as the contact's job title, so the writer addressed the lead as
--    "Living Proof Creative, boutique b2b agencies at Living Proof Creative".
--    Every such row is a business lead (name = company); no real person title
--    exists in this table, so the field is cleared there.
--
-- Idempotent: both predicates are false after a successful run.

-- 1. city/country
UPDATE public.leads
SET city = initcap(trim(split_part(address, ',', 2))),
    country = 'usa'
WHERE country ~ '^[a-z]{2} [0-9]{5}(-[0-9]{4})?$'
  AND city ~ '^[0-9]'
  AND address LIKE '%,%,%';

-- 2. job_title
UPDATE public.leads
SET job_title = NULL
WHERE job_title IS NOT NULL
  AND job_title <> ''
  AND lower(name) = lower(coalesce(company, ''));
