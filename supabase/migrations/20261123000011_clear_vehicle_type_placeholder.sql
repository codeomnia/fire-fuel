-- Убираем служебную заглушку «не указан» из типа техники (в названии она не нужна)
UPDATE vehicles SET vehicle_type = '' WHERE vehicle_type = 'не указан';
