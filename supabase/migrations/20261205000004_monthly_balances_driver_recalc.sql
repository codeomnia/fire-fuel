-- Разрешаем водителям пересчитывать месячный учёт (начальные остаток/спидометр)
-- в пределах своего подразделения. Раньше INSERT/UPDATE были доступны только
-- admin / upo_chief / chief / deputy, поэтому сохранение у водителя падало с RLS.
-- При сохранении срабатывает триггер monthly_balance_recalculate (SECURITY DEFINER),
-- который пересчитывает выезды этого и последующих месяцев.

DROP POLICY IF EXISTS vehicle_monthly_balances_insert ON vehicle_monthly_balances;
CREATE POLICY vehicle_monthly_balances_insert ON vehicle_monthly_balances FOR INSERT TO authenticated
WITH CHECK (
    auth_user_role() IN ('admin', 'upo_chief', 'chief', 'deputy', 'driver')
    AND EXISTS (
        SELECT 1 FROM vehicles v
        WHERE v.id = vehicle_monthly_balances.vehicle_id
          AND can_access_unit(v.unit_id)
    )
);

DROP POLICY IF EXISTS vehicle_monthly_balances_update ON vehicle_monthly_balances;
CREATE POLICY vehicle_monthly_balances_update ON vehicle_monthly_balances FOR UPDATE TO authenticated
USING (
    auth_user_role() IN ('admin', 'upo_chief', 'chief', 'deputy', 'driver')
    AND EXISTS (
        SELECT 1 FROM vehicles v
        WHERE v.id = vehicle_monthly_balances.vehicle_id
          AND can_access_unit(v.unit_id)
    )
)
WITH CHECK (
    auth_user_role() IN ('admin', 'upo_chief', 'chief', 'deputy', 'driver')
    AND EXISTS (
        SELECT 1 FROM vehicles v
        WHERE v.id = vehicle_monthly_balances.vehicle_id
          AND can_access_unit(v.unit_id)
    )
);

-- Права на таблицу уже выданы authenticated (SELECT, INSERT, UPDATE),
-- дополнительных GRANT не требуется.
