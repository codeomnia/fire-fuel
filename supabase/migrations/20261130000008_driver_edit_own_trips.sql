-- ============================================================
-- Водитель редактирует только свои выезды (created_by = auth.uid())
-- Начальник/admin — любые выезды своего подразделения (как раньше)
-- Закрытый период по-прежнему блокирует правку (кроме admin)
-- ============================================================

DROP POLICY IF EXISTS "trips_update" ON trips;

CREATE POLICY "trips_update" ON trips
FOR UPDATE TO authenticated
USING (
    -- период не закрыт (admin может править всегда)
    (is_admin() OR NOT is_period_closed(
        (SELECT unit_id FROM vehicles WHERE id = trips.vehicle_id),
        trips.trip_date
    ))
    AND (
        is_admin()
        OR is_chief_or_admin()
           AND EXISTS (
               SELECT 1 FROM vehicles v
               WHERE v.id = trips.vehicle_id AND can_access_unit(v.unit_id)
           )
        OR (
            -- водитель: только свои записи своего подразделения
            trips.created_by = auth.uid()
            AND EXISTS (
                SELECT 1 FROM vehicles v
                WHERE v.id = trips.vehicle_id AND can_access_unit(v.unit_id)
            )
        )
    )
)
WITH CHECK (
    (is_admin() OR NOT is_period_closed(
        (SELECT unit_id FROM vehicles WHERE id = vehicle_id),
        trip_date
    ))
    AND (
        is_admin()
        OR is_chief_or_admin()
           AND EXISTS (
               SELECT 1 FROM vehicles v
               WHERE v.id = vehicle_id AND can_access_unit(v.unit_id)
           )
        OR (
            created_by = auth.uid()
            AND EXISTS (
                SELECT 1 FROM vehicles v
                WHERE v.id = vehicle_id AND can_access_unit(v.unit_id)
            )
        )
    )
);
