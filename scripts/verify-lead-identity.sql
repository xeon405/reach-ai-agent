-- Verify the lead identity repair: no corrupt city/country pairs and no
-- business lead still carrying a search phrase as its job title.
SELECT
  (SELECT count(*) FROM public.leads
    WHERE country ~ '^[a-z]{2} [0-9]{5}(-[0-9]{4})?$' AND city ~ '^[0-9]') AS bad_city_country,
  (SELECT count(*) FROM public.leads
    WHERE job_title IS NOT NULL AND job_title <> ''
      AND lower(name) = lower(coalesce(company, ''))) AS phrase_titles,
  (SELECT count(*) FROM public.leads
    WHERE user_id = '78662984-8a17-4b19-a561-a86d76acefc3') AS owner_leads;
