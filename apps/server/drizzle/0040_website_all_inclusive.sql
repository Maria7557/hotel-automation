-- Correct the stored selection for existing open website requests without an offer.
UPDATE inquiries AS inquiry
SET meal_plan = 'FB',
    source = jsonb_set(source, '{automationIssues}',
      jsonb_path_query_array(source, '$.automationIssues[*] ? (@.type != "meal_plan_needed")'))
WHERE meal_plan IS NULL
  AND closed_at IS NULL
  AND source @> '{"type":"existing_form","adapter":"multipart"}'
  AND lower(btrim(regexp_replace(source #>> '{enquiryDetails,requestedMealPlan}', '[[:space:]]+', ' ', 'g'))) = 'all inclusive'
  AND NOT EXISTS (SELECT 1 FROM offer_versions WHERE inquiry_id = inquiry.id);
