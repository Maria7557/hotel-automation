# Physical room numbers

Each entry in `roomNumbers` identifies one physical room in a hotel. Send an array of individual strings such as `["028", "28", "32A"]`. Numbers allow 1–24 ASCII letters and digits. Leading zeros matter. Capitalization does not affect uniqueness. Categories without numbers use the manually supplied room count.

## Availability

Use the stable `room_units.id` for future room assignments. Match the hotel and category and exclude archived or inactive categories. An unassigned unit has a null `room_id`. Moving a number to a different category in the same hotel reuses that unit's ID. A new number creates a new identity. The presence of a unit alone says nothing about whether it is booked for specific dates.

## Migration and rollback

Migration `0031_room_units` creates a table and fills it from the ordered arrays on non-archived categories. The existing arrays remain intact. A trigger keeps the units synchronized when a category changes, including writes from the previous app version. Write numbers through the room API.

The migration runs inside the release transaction after the verified backup. A malformed number or duplicate assignment aborts the transaction. If that happens, use the following read-only query to locate affected categories and resolve conflicts with the hotel before retrying. Never infer a new number from punctuation.

```sql
WITH inventory AS (
  SELECT r.hotel_id, r.id, n.number,
         count(*) OVER (PARTITION BY r.hotel_id, lower(n.number COLLATE "C")) AS assignments
  FROM rooms r CROSS JOIN LATERAL jsonb_array_elements_text(r.room_numbers) AS n(number)
  WHERE r.deleted_at IS NULL
)
SELECT hotel_id, id, number FROM inventory
WHERE assignments > 1 OR number IS NULL OR number COLLATE "C" !~ '^[A-Za-z0-9]{1,24}$';
```

For an application rollback, restore the previous application and web assets using the release workflow. Leave the additive table and trigger in place so the old API still writes the same inventory and each number keeps its identity.
