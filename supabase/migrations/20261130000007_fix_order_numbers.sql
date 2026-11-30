-- Исправление номеров приказов: убрать заглушку «(номер приказа уточнить)»
UPDATE fuel_orders
SET order_number = '2026-ЗИМА'
WHERE order_number = '2026-ЗИМА (номер приказа уточнить)';

UPDATE fuel_orders
SET order_number = '2026-ЛЕТО'
WHERE order_number = '2026-ЛЕТО (номер приказа уточнить)';
