ALTER TABLE "inquiries" ADD COLUMN "website_meal_plan" varchar(2) GENERATED ALWAYS AS (
      case when meal_plan is null and source @> '{"type":"existing_form","adapter":"multipart"}'
        and lower(btrim(regexp_replace(source #>> '{enquiryDetails,requestedMealPlan}', '[[:space:]]+', ' ', 'g'))) = 'all inclusive'
      then 'FB' end
    ) STORED;