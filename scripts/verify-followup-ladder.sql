-- Read-only proof that the database ladder is the 3/7/14 default.
SELECT c.name,
       string_agg(f.step_number || ':' || f.delay_days, ', ' ORDER BY f.step_number) AS ladder
FROM public.campaigns c
LEFT JOIN public.follow_up_sequences f
  ON f.campaign_id = c.id AND f.active = true
WHERE c.followups_enabled IS DISTINCT FROM false
GROUP BY c.id, c.name
ORDER BY c.name;
