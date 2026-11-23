-- ============================================================
-- Сид: подразделения, техника и нормы расхода ГСМ на 2026 год
-- Источник: «РАСЧЁТ расхода топлива на 2026г.» (Приложение к приказу ОМТО УПО ГУпЧС МВД ПМР)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Подразделения
-- ------------------------------------------------------------
INSERT INTO units (name, short_name) VALUES
('OMTO UPO UpChS MVD PMR', 'OMTO'),
('SVPCh-1 po okhrane g. Tiraspolya', 'SVPCh-1'),
('SVPCh-2 po okhrane g. Bender', 'SVPCh-2'),
('SVPCh-3 po okhrane g. Rybnitsy', 'SVPCh-3'),
('SVPCh-6 po okhrane g. Kamenki', 'SVPCh-6'),
('OVPP g. Rybnitsa', 'OVPP Rybnitsa'),
('SVPCh-7 po okhrane g. Dubossar', 'SVPCh-7'),
('SVPCh-8 po okhrane g. Slobodzei', 'SVPCh-8'),
('OVPP p. Pervomaysk', 'OVPP Pervomaysk'),
('OVPP g. Dnestrovsk', 'OVPP Dnestrovsk'),
('SVPCh-9 po okhrane g. Grigoriopolya', 'SVPCh-9')
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- 2. Tekhnika (iz prilozheniya k prikazu na 2026 g.)
-- fuel_type: izvesten tolko dlya chastichno mashin iz ekspluatatsionnykh kartochek SVPCh-1;
-- ostalnye ostavleny NULL — zapolnite vrazumeemo.
-- tank_capacity: net dannykh — zapolnite.
-- ------------------------------------------------------------
WITH u AS (SELECT id, short_name FROM units)
INSERT INTO vehicles (unit_id, brand, vehicle_type, plate, fuel_type, tank_capacity, odometer_start, initial_fuel, is_active, notes)
SELECT u.id, v.brand, v.vehicle_type, v.plate, v.fuel_type, v.tank_capacity, v.odometer_start, v.initial_fuel, TRUE, v.notes
FROM (VALUES
  -- OMTO
  ('OMTO', 'FORD FUSION dv.V=2488 sm.kub. 129 kVt', 'легковой', 'T578MT', NULL, NULL, NULL, NULL, '2014, pr.№3a 11.01.24'),
  ('OMTO', 'Volkswagen Transporter T5 dv.V=2461 sm.kub. 75 kVt', 'микроавтобус', 'T593OV', NULL, NULL, NULL, NULL, '2005, gl.4.1 s.336'),
  ('OMTO', 'GAZ 31021 sh.№ 511188 66 kVt', 'легковой', 'T482OE', NULL, NULL, NULL, NULL, '1996, gl.3.1 s.2424'),
  ('OMTO', 'UAZ 31512 dv. № 417800409979 66 kVt', 'внедорожник', 'MVD 401', NULL, NULL, NULL, NULL, '1990, gl.3.1 s.2482'),
  ('OMTO', 'Volkswagen Caravelle T4 dv.V=2461 sm.kub. 75 kVt', 'микроавтобус', 'MVD 408', NULL, NULL, NULL, NULL, '1990, gl.4.1 s.286'),
  ('OMTO', 'ZIL 431410 dv. № 316256 110 kVt', 'грузовой', 'T 308 EO', NULL, NULL, NULL, NULL, '1989, gl.5.1 s.117'),
  ('OMTO', 'ZIL 131 (benzinovoz) dv. № 904631 110 kVt', 'цистерна', 'T443 MX', NULL, NULL, NULL, NULL, '1975, gl.11.16 s.8'),
  ('OMTO', 'Mercedes 917 KO (evakuator) 125 kVt', 'эвакуатор', 'T 957 MR', NULL, NULL, NULL, NULL, '1999, gl.8.1 s.704'),
  ('OMTO', 'VAZ 21063 dv. № 9301139 47 kVt', 'легковой', 'T 107 MK', NULL, NULL, NULL, NULL, '1986, 3,1-2029'),
  ('OMTO', 'Volkswagen Golf IV dv.V=1595 sm.kub. 55 kVt', 'легковой', 'S 823 SKh', NULL, NULL, NULL, NULL, '1999, gl.3.1 s.2016'),

  -- SVPCh-1
  ('SVPCh-1', 'AA 40 KamAZ 43106 dv. № 845600 164 kVt', 'AA-40', 'MVD 414', NULL, NULL, NULL, NULL, '1991, gl.11.12 s.63'),
  ('SVPCh-1', 'ATS 30 DONGFENG CLW5040GXFSC V=2771 sm.kub. 94 kVt', 'ATS-30', 'MVD 424', NULL, NULL, NULL, NULL, '2024, pr.№1a 15.01.25'),
  ('SVPCh-1', 'ATS 1,8-40/4 (VOLVO FL-6) dv.№ 0000175697 V=5480 184 kVt', 'ATS-1,8-40/4', 'MVD 412', NULL, NULL, NULL, NULL, '2001, gl.8.1 s.1017'),
  ('SVPCh-1', 'ATS 1,8-40/4 (VOLVO FL-6) dv.№0000175800 V=5480 184 kVt', 'ATS-1,8-40/4', 'MVD 411', 'eDT', NULL, NULL, NULL, '2001, gl.8.1 s.1017'),
  ('SVPCh-1', 'ATS 40 ZIL 130 dv. № 417980 110 kVt', 'ATS-40', 'MVD 417', NULL, NULL, NULL, NULL, '1989, gl.11.12 s.16'),
  ('SVPCh-1', 'ATS 40 DONGFENG DFL1140B2 V=8300 sm.kub. 191 kVt', 'ATS-40', 'MVD 450', NULL, NULL, NULL, NULL, '2023, pr.№9a 27.05.24'),
  ('SVPCh-1', 'ATS 40 DONGFENG DFL1140B2 V=8300 sm.kub. 191 kVt', 'ATS-40', 'MVD 407', NULL, NULL, NULL, NULL, '2023, pr.№9a 27.05.24'),
  ('SVPCh-1', 'AL-30 ZIL 131 dv. № 606 639 110 kVt', 'AL-30', 'MVD 418', NULL, NULL, NULL, NULL, '1987, gl.11.12 s.79'),
  ('SVPCh-1', 'AL-30 ZIL 131 dv. № 508140 2075563 110 kVt', 'AL-30', 'MVD 419', NULL, NULL, NULL, NULL, '2000, gl.11.12 s.79'),
  ('SVPCh-1', 'GAZ 3307 dv. № 8184182 92 kVt', 'грузовой', 'T 798 EKh', 'AI-92', NULL, NULL, NULL, '1989, gl.5.1 s.69'),
  ('SVPCh-1', 'KAVZ 3270 dv. № 8184182 85 kVt', 'автобус', 'T 241 NK', 'AI-92', NULL, NULL, NULL, '1990, gl.4.1 s.493'),
  ('SVPCh-1', 'Volkswagen Transporter T3 45 kVt', 'микроавтобус', 'T 371 NM', NULL, NULL, NULL, NULL, '1986, gl.8.1 s.969'),
  ('SVPCh-1', 'GAZ 31029 dv. № 402355004 66 kVt', 'легковой', 'T 117 MN', 'AI-95', NULL, NULL, NULL, '1996, gl.3.1 s.2428'),

  -- SVPCh-2
  ('SVPCh-2', 'ATS 40 DONGFENG DFL1140B2 V=8300 sm.kub. 191 kVt', 'ATS-40', 'MVD 455', NULL, NULL, NULL, NULL, '2023, pr.№9a 27.05.24'),
  ('SVPCh-2', 'ATS 40 ZIL 130 dv. № 043812 110 kVt', 'ATS-40', 'MVD 427', NULL, NULL, NULL, NULL, '1992, gl.11.12 s.16'),
  ('SVPCh-2', 'ATS 1,8-40/4 (SCANIA-94D260) dv. № 6001291 V=8970 191 kVt', 'ATS-1,8-40/4', 'MVD 421', NULL, NULL, NULL, NULL, '2000, akt-2018'),
  ('SVPCh-2', 'ATS 40 ZIL 130 dv. № 304305 110 kVt', 'ATS-40', 'MVD 425', NULL, NULL, NULL, NULL, '1989, gl.11.12 s.16'),
  ('SVPCh-2', 'ATS 40 ZIL 131 dv. № 901076 110 kVt', 'ATS-40', 'MVD 429', NULL, NULL, NULL, NULL, '1992, gl.11.12 s.26'),
  ('SVPCh-2', 'ATS 40 ZIL 131 dv. № 738635 110 kVt', 'ATS-40', 'MVD 428', NULL, NULL, NULL, NULL, '1987, gl.11.12 s.26'),
  ('SVPCh-2', 'AL 30 ZIL 131 dv. № 134936 110 kVt', 'AL-30', 'MVD 426', NULL, NULL, NULL, NULL, '1989, gl.11.12 s.79'),
  ('SVPCh-2', 'GAZ 2705 ABR dv. № 4026025406 78 kVt', 'спецавтомобиль', 'MVD 423', NULL, NULL, NULL, NULL, '1996, gl.4.1 s.377'),
  ('SVPCh-2', 'GAZ 3307 dv. № 0207606 92 kVt', 'грузовой', 'T 714 MK', NULL, NULL, NULL, NULL, '1989, gl.5.1 s.70'),
  ('SVPCh-2', 'BMW 316 I dv.№61n 75 kVt', 'легковой', 'A 798 EO', NULL, NULL, NULL, NULL, '1993, gl.3.1 s.154'),
  ('SVPCh-2', 'ATS1,8-40/4 (VOLVO FL-6) dv.№ 0000185522 V=5480 184 kVt', 'ATS-1,8-40/4', 'MVD 422', NULL, NULL, NULL, NULL, '2002, gl.8.1 s.1017'),

  -- SVPCh-3
  ('SVPCh-3', 'FIAT-IVECO 60-11 (evakuator) V=3908 75 kVt', 'эвакуатор', 'R 172 SKh', NULL, NULL, NULL, NULL, '1989, gl.8.2 s.16'),
  ('SVPCh-3', 'ATS 40 ZIL 130 dv. № 533066 110 kVt', 'ATS-40', 'MVD 433', NULL, NULL, NULL, NULL, '1983, gl.11.12 s.16'),
  ('SVPCh-3', 'ATS 40 ZIL 130 dv. № 043605 110 kVt', 'ATS-40', 'MVD 432', NULL, NULL, NULL, NULL, '1992, gl.11.12 s.16'),
  ('SVPCh-3', 'ATS 2,5-40 ZIL 433362 dv. № 5081020 110 kVt', 'ATS-2,5-40', 'MVD 431', NULL, NULL, NULL, NULL, '2002, gl.11.12 s.23'),
  ('SVPCh-3', 'ATS 40 ZIL 131 dv. № b/n 110 kVt', 'ATS-40', 'MVD 434', NULL, NULL, NULL, NULL, '1973, gl.11.12 s.26'),
  ('SVPCh-3', 'AL 30 ZIL 131 dv. № 912502 110 kVt', 'AL-30', 'MVD 437', NULL, NULL, NULL, NULL, '1983, gl.11.12 s.79'),
  ('SVPCh-3', 'ATS 30 GAZ 53-12 dv. № b/n 85 kVt', 'ATS-30', 'R 540 AKh', NULL, NULL, NULL, NULL, '1987, gl.11.12 s.3'),
  ('SVPCh-3', 'ATS 30 GAZ 66 dv. №6606M25446 92 kVt', 'ATS-30', 'R 914 VT', NULL, NULL, NULL, NULL, '1989, gl.11.12 s.9'),
  ('SVPCh-3', 'AKP-30 KAMAZ 53213 dv.№ 318171 154 kVt', 'AKP-30', 'MVD 436', NULL, NULL, NULL, NULL, '1989, gl.11.12 s.16'),
  ('SVPCh-3', 'ATS 30 GAZ 66 dv. № 277671 92 kVt', 'ATS-30', 'MVD 438', NULL, NULL, NULL, NULL, '1987, gl.11.12 s.9'),
  ('SVPCh-3', 'GAZ 66 dv. № 62162M 92 kVt', 'грузовой', 'R 975 AE', NULL, NULL, NULL, NULL, '1976, gl.5.1 s.96'),
  ('SVPCh-3', 'KAVZ 3270 dv. № 80890 85 kVt', 'автобус', 'T 574 KS', NULL, NULL, NULL, NULL, '1990, gl.4.1 s.493'),
  ('SVPCh-3', 'GAZ 3110 dv.№40213385805 74 kVt', 'легковой', 'T 075 ME', NULL, NULL, NULL, NULL, '1998, gl.3.1 s.2436'),
  ('SVPCh-3', 'VAZ 2121 dv. № 2397684 59 kVt', 'внедорожник', 'T 092 MV', NULL, NULL, NULL, NULL, '1992, gl.3.1 s.2373'),
  ('SVPCh-3', 'VAZ 21061 DSPT 55 kVt', 'легковой', 'MVD 435', NULL, NULL, NULL, NULL, '1996, gl.3.1 s.2330'),
  ('SVPCh-3', 'ATS 40 DONGFENG DFL1140B2 V=8300 sm.kub. 191 kVt', 'ATS-40', 'MVD 456', NULL, NULL, NULL, NULL, '2023, pr.№9a 27.05.24'),

  -- SVPCh-6
  ('SVPCh-6', 'ATS 40 ZIL 130 dv. № 767533 110 kVt', 'ATS-40', 'MVD 462', NULL, NULL, NULL, NULL, '1986, gl.11.12 s.16'),
  ('SVPCh-6', 'ATS 40 ZIL 130 dv. № 041317 110 kVt', 'ATS-40', 'MVD 461', NULL, NULL, NULL, NULL, '1981, gl.11.12 s.16'),
  ('SVPCh-6', 'ATS 40 ZIL 131 dv. № 806736 110 kVt', 'ATS-40', 'MVD 463', NULL, NULL, NULL, NULL, '1975, gl.11.12 s.26'),
  ('SVPCh-6', 'GAZ 5204 dv. № 0009376 73 kVt', 'грузовой', 'K 758 AR', NULL, NULL, NULL, NULL, '1987, gl.5.1 s.80'),
  ('SVPCh-6', 'Moskvich 2140 dv. № 7207832 55 kVt', 'легковой', 'T 653 NM', NULL, NULL, NULL, NULL, '1986, gl.3.1 s.2474'),
  ('SVPCh-6', 'ATS 40 DONGFENG CLW5170GXFPM80 V=5900 sm.kub. 140 kVt', 'ATS-40', 'MVD 402', NULL, NULL, NULL, NULL, '2024, pr.№3a 15.04.25'),
  ('SVPCh-6', 'Volkswagen Golf IV dv.V=1595 sm.kub. 75 kVt', 'легковой', 'T 384 NKh', NULL, NULL, NULL, NULL, '1999, gl.3.1 s.2017'),

  -- OVPP Rybnitsa
  ('OVPP Rybnitsa', 'ATS 40 ZIL 130 dv. № 267310 110 kVt', 'ATS-40', 'R 634 AKh', NULL, NULL, NULL, NULL, '1984, gl.11.12 s.16'),
  ('OVPP Rybnitsa', 'ATS 2,5-40 ZIL 433362 dv.№5081020255779 110 kVt', 'ATS-2,5-40', 'R 607 AM', NULL, NULL, NULL, NULL, '2003, gl.11.12 s.23'),
  ('OVPP Rybnitsa', 'ATS-40 URAL 43202 dv. № 149616 132 kVt', 'ATS-40', 'R 631 AKh', NULL, NULL, NULL, NULL, '1985, gl.11.12 s.43'),
  ('OVPP Rybnitsa', 'UAZ 31514 dv. 41780040701462 68 kVt', 'внедорожник', 'R 309 AS', NULL, NULL, NULL, NULL, '1996, gl.3.1 s.2486'),

  -- SVPCh-7
  ('SVPCh-7', 'ATS-40 ZIL 130 dv. № 038091 110 kVt', 'ATS-40', 'MVD 473', NULL, NULL, NULL, NULL, '1992, gl.11.12 s.16'),
  ('SVPCh-7', 'ATS-40 ZIL 130 dv. № 538344 110 kVt', 'ATS-40', 'MVD 472', NULL, NULL, NULL, NULL, '1990, gl.11.12 s.16'),
  ('SVPCh-7', 'UAZ 31512-01 66 kVt', 'внедорожник', 'MVD 518', NULL, NULL, NULL, NULL, '1988, gl.3.1 s.2481'),
  ('SVPCh-7', 'ATS-40 ZIL 133 GYa dv. № 052438 154 kVt', 'ATS-40', 'MVD 471', NULL, NULL, NULL, NULL, '1987, gl.11.12 s.31'),
  ('SVPCh-7', 'ATS 40 ZIL 131 dv. № 122895 110 kVt', 'ATS-40', 'MVD 474', NULL, NULL, NULL, NULL, '1984, gl.11.12 s.26'),
  ('SVPCh-7', 'ATS 3,2-40 ZIL 433114 dv.№ 5091020 20254640 129 kVt', 'ATS-3,2-40', 'MVD 475', NULL, NULL, NULL, NULL, '2002, gl.11.12 s.10'),
  ('SVPCh-7', 'GAZ 3307 dv. № 200173 92 kVt', 'грузовой', 'E 706 AN', NULL, NULL, NULL, NULL, '1989, gl.5.1 s.69'),
  ('SVPCh-7', 'VAZ 21063 dv. № 2397079 47 kVt', 'легковой', 'T 031 MR', NULL, NULL, NULL, NULL, '1992, gl.3.1 s.2329'),
  ('SVPCh-7', 'ATS 40 DONGFENG CLW5170GXFPM80 V=5900 sm.kub. 140 kVt', 'ATS-40', 'MVD 445', NULL, NULL, NULL, NULL, '2024, pr.№3a 15.04.25'),

  -- SVPCh-8
  ('SVPCh-8', 'ATS 40 ZIL 130 dv. № 824213 110 kVt', 'ATS-40', 'MVD 444', NULL, NULL, NULL, NULL, '1991, gl.11.12 s.16'),
  ('SVPCh-8', 'ATS 3,2-40 ZIL 433114 dv. № 5091020 247746 129 kVt', 'ATS-3,2-40', 'MVD 441', NULL, NULL, NULL, NULL, '2001, gl.11.12 s.10'),
  ('SVPCh-8', 'VAZ 21215 48 kVt', 'внедорожник', 'MVD 505', NULL, NULL, NULL, NULL, '2000, gl.3.1 s.2373'),
  ('SVPCh-8', 'ATS 40 DONGFENG DFL1140B2 V=8300 sm.kub. 191 kVt', 'ATS-40', 'MVD 440', NULL, NULL, NULL, NULL, '2023, pr.№9a 27.05.24'),
  ('SVPCh-8', 'GAZ 31029 dv. № 402156960 66 kVt', 'легковой', 'T 015 KKh', NULL, NULL, NULL, NULL, '1993, gl.3.1 s.2429'),
  ('SVPCh-8', 'ATS 2,5-40 ZIL 433362 dv.№508004U0236253 110 kVt', 'ATS-2,5-40', 'MVD 442', NULL, NULL, NULL, NULL, '2000, gl.11.12 s.23'),

  -- OVPP Pervomaysk
  ('OVPP Pervomaysk', 'ATS 40 ZIL 130 dv. № 944777 110 kVt', 'ATS-40', 'MVD 447', NULL, NULL, NULL, NULL, '1991, gl.11.12 s.16'),
  ('OVPP Pervomaysk', 'ATS 2,5-40 ZIL 433362 dv.№50810203456947 110 kVt', 'ATS-2,5-40', 'MVD 416', NULL, NULL, NULL, NULL, '2001, gl.11.12 s.23'),
  ('OVPP Pervomaysk', 'ATS 40 ZIL 131S dv. № 886152 110 kVt', 'ATS-40', 'MVD 446', NULL, NULL, NULL, NULL, '1981, gl.11.12 s.27'),

  -- OVPP Dnestrovsk
  ('OVPP Dnestrovsk', 'UAZ 31512 dv. № 417821103782 66 kVt', 'внедорожник', 'T951 SV', NULL, NULL, NULL, NULL, '1992, gl.3.1 s.2482'),
  ('OVPP Dnestrovsk', 'ATS 40 ZIL 130 dv. № 088426 110 kVt', 'ATS-40', 'MVD 430', NULL, NULL, NULL, NULL, '1984, gl.11.12 s.16'),
  ('OVPP Dnestrovsk', 'ATS-40 ZIL 130 dv. №645029 110 kVt', 'ATS-40', 'MVD 449', NULL, NULL, NULL, NULL, '1986, gl.11.12 s.16'),

  -- SVPCh-9
  ('SVPCh-9', 'ATS-40 ZIL 130 dv. № 437726 110 kVt', 'ATS-40', 'MVD 453', NULL, NULL, NULL, NULL, '1982, gl.11.12 s.16'),
  ('SVPCh-9', 'ATS-40 ZIL 130 dv. № 965213 110 kVt', 'ATS-40', 'MVD 451', NULL, NULL, NULL, NULL, '1986, gl.11.12 s.16'),
  ('SVPCh-9', 'ATS-40 ZIL 131 dv. № 604001 110 kVt', 'ATS-40', 'MVD 452', NULL, NULL, NULL, NULL, '1991, gl.11.12 s.26'),
  ('SVPCh-9', 'AA 40 KamAZ 43106 dv. № 937255 164 kVt', 'AA-40', 'MVD 413', NULL, NULL, NULL, NULL, '1991, gl.11.12 s.63'),
  ('SVPCh-9', 'UAZ 31514 dv.№ 41780041212170 68 kVt', 'внедорожник', 'V 900 AS', NULL, NULL, NULL, NULL, '1995, gl.3.1 s.2486'),
  ('SVPCh-9', 'ATS-40 ZIL 130 dv.№304305 110 kVt', 'ATS-40', 'MVD 404', NULL, NULL, NULL, NULL, '1984, gl.11.12 s.16'),
  ('SVPCh-9', 'GAZ 52-04 dv. № 007935 54 kVt', 'грузовой', 'V 404 AS', NULL, NULL, NULL, NULL, '1987, gl.5.1 s.80'),
  ('SVPCh-9', 'ATS 40 DONGFENG CLW5170GXFPM80 V=5900 sm.kub. 140 kVt', 'ATS-40', 'MVD 443', NULL, NULL, NULL, NULL, '2024, pr.№3a 15.04.25'),
  ('SVPCh-9', 'Volkswagen Golf IV dv.V=1598 sm.kub. 75 kVt', 'легковой', 'T 281 ON', NULL, NULL, NULL, NULL, '2001, gl.3.1 s.2017')
) AS v(unit_short, brand, vehicle_type, plate, fuel_type, tank_capacity, odometer_start, initial_fuel, notes)
JOIN u ON u.short_name = v.unit_short
ON CONFLICT (plate) DO NOTHING;

-- ------------------------------------------------------------
-- 3. Prikaz o normakh na 2026 g.
-- Nomer/data v faile ne zapolneny («Prilozhenie k Prilozheniyu № __ k Prikazu ______ №__ ot ______ 20__ g.»)
-- Zapolnite posle utverzhdeniya.
-- ------------------------------------------------------------
INSERT INTO fuel_orders (order_number, order_date, season, valid_from, valid_to, description)
VALUES
('____/2026', '2026-01-01', 'winter', '2026-01-01', NULL, 'Приложение к приказу ОМТО УПО ГУпЧС МВД ПМР. Расчёт норм расхода ГСМ служебного автотранспорта УПО на 2026 год. Зимние нормы (городской цикл).'),
('____/2026', '2026-01-01', 'summer', '2026-01-01', NULL, 'Приложение к приказу ОМТО УПО ГУпЧС МВД ПМР. Расчёт норм расхода ГСМ служебного автотранспорта УПО на 2026 год. Летние нормы (городской цикл).')
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- 4. Normy: л/100 км по городскому циклу (зима / лето) для каждой машины
-- Загородные значения из файла не загружены — добавьте при необходимости через UI.
-- ------------------------------------------------------------
WITH orders AS (
    SELECT id, season FROM fuel_orders WHERE order_number = '____/2026'
),
norms AS (
    SELECT * FROM (VALUES
        -- OMTO
        ('T578MT', 'winter', 12.06), ('T578MT', 'summer', 11.43),
        ('T593OV', 'winter', 11.43), ('T593OV', 'summer', 11.25),
        ('T482OE', 'winter', 15.37), ('T482OE', 'summer', 14.48),
        ('MVD 401', 'winter', 18.09), ('MVD 401', 'summer', 17.02),
        ('MVD 408', 'winter', 11.56), ('MVD 408', 'summer', 11.37),
        ('T 308 EO', 'winter', 33.92), ('T 308 EO', 'summer', 31.86),
        ('T443 MX', 'winter', 49.45), ('T443 MX', 'summer', 46.44),
        ('T 957 MR', 'winter', 19.09), ('T 957 MR', 'summer', 18.02),
        ('T 107 MK', 'winter', 10.53), ('T 107 MK', 'summer', 9.92),
        ('S 823 SKh', 'winter', 10.16), ('S 823 SKh', 'summer', 9.60),
        -- SVPCh-1
        ('MVD 414', 'winter', 46.00), ('MVD 414', 'summer', 43.20),
        ('MVD 424', 'winter', 13.79), ('MVD 424', 'summer', 13.79),
        ('MVD 412', 'winter', 30.59), ('MVD 412', 'summer', 28.92),
        ('MVD 411', 'winter', 30.59), ('MVD 411', 'summer', 28.92),
        ('MVD 417', 'winter', 47.72), ('MVD 417', 'summer', 44.82),
        ('MVD 450', 'winter', 35.68), ('MVD 450', 'summer', 35.68),
        ('MVD 407', 'winter', 35.68), ('MVD 407', 'summer', 35.68),
        ('MVD 418', 'winter', 56.35), ('MVD 418', 'summer', 52.92),
        ('MVD 419', 'winter', 56.35), ('MVD 419', 'summer', 52.92),
        ('T 798 EKh', 'winter', 27.37), ('T 798 EKh', 'summer', 25.70),
        ('T 241 NK', 'winter', 33.46), ('T 241 NK', 'summer', 31.43),
        ('T 371 NM', 'winter', 9.80), ('T 371 NM', 'summer', 9.23),
        ('T 117 MN', 'winter', 15.73), ('T 117 MN', 'summer', 14.82),
        -- SVPCh-2
        ('MVD 455', 'winter', 35.68), ('MVD 455', 'summer', 35.68),
        ('MVD 427', 'winter', 47.72), ('MVD 427', 'summer', 44.82),
        ('MVD 421', 'winter', 40.25), ('MVD 421', 'summer', 37.80),
        ('MVD 425', 'winter', 47.72), ('MVD 425', 'summer', 44.82),
        ('MVD 429', 'winter', 58.65), ('MVD 429', 'summer', 55.08),
        ('MVD 428', 'winter', 58.65), ('MVD 428', 'summer', 55.08),
        ('MVD 426', 'winter', 56.35), ('MVD 426', 'summer', 52.92),
        ('MVD 423', 'winter', 19.40), ('MVD 423', 'summer', 18.26),
        ('T 714 MK', 'winter', 27.85), ('T 714 MK', 'summer', 26.18),
        ('A 798 EO', 'winter', 10.18), ('A 798 EO', 'summer', 10.09),
        ('MVD 422', 'winter', 30.59), ('MVD 422', 'summer', 28.92),
        -- SVPCh-3
        ('R 172 SKh', 'winter', 16.42), ('R 172 SKh', 'summer', 15.46),
        ('MVD 433', 'winter', 47.72), ('MVD 433', 'summer', 44.82),
        ('MVD 432', 'winter', 47.72), ('MVD 432', 'summer', 44.82),
        ('MVD 431', 'winter', 47.72), ('MVD 431', 'summer', 44.82),
        ('MVD 434', 'winter', 58.65), ('MVD 434', 'summer', 55.08),
        ('MVD 437', 'winter', 56.35), ('MVD 437', 'summer', 52.92),
        ('R 540 AKh', 'winter', 38.52), ('R 540 AKh', 'summer', 36.18),
        ('R 914 VT', 'winter', 38.52), ('R 914 VT', 'summer', 36.18),
        ('MVD 436', 'winter', 47.72), ('MVD 436', 'summer', 44.82),
        ('MVD 438', 'winter', 38.52), ('MVD 438', 'summer', 36.18),
        ('R 975 AE', 'winter', 31.74), ('R 975 AE', 'summer', 29.81),
        ('T 574 KS', 'winter', 33.46), ('T 574 KS', 'summer', 31.43),
        ('T 075 ME', 'winter', 14.52), ('T 075 ME', 'summer', 13.66),
        ('T 092 MV', 'winter', 13.80), ('T 092 MV', 'summer', 12.99),
        ('MVD 435', 'winter', 10.35), ('MVD 435', 'summer', 9.74),
        ('MVD 456', 'winter', 34.16), ('MVD 456', 'summer', 34.16),
        -- SVPCh-6
        ('MVD 462', 'winter', 45.65), ('MVD 462', 'summer', 42.74),
        ('MVD 461', 'winter', 45.65), ('MVD 461', 'summer', 42.74),
        ('MVD 463', 'winter', 56.10), ('MVD 463', 'summer', 52.53),
        ('K 758 AR', 'winter', 23.41), ('K 758 AR', 'summer', 21.94),
        ('T 653 NM', 'winter', 10.83), ('T 653 NM', 'summer', 10.16),
        ('MVD 402', 'winter', 28.12), ('MVD 402', 'summer', 28.12),
        ('T 384 NKh', 'winter', 9.48), ('T 384 NKh', 'summer', 8.91),
        -- OVPP Rybnitsa
        ('R 634 AKh', 'winter', 47.72), ('R 634 AKh', 'summer', 44.82),
        ('R 607 AM', 'winter', 47.72), ('R 607 AM', 'summer', 44.82),
        ('R 631 AKh', 'winter', 46.57), ('R 631 AKh', 'summer', 43.74),
        ('R 309 AS', 'winter', 18.37), ('R 309 AS', 'summer', 17.27),
        -- SVPCh-7
        ('MVD 473', 'winter', 45.65), ('MVD 473', 'summer', 42.74),
        ('MVD 472', 'winter', 45.65), ('MVD 472', 'summer', 42.74),
        ('MVD 518', 'winter', 17.02), ('MVD 518', 'summer', 15.96),
        ('MVD 471', 'winter', 38.50), ('MVD 471', 'summer', 36.05),
        ('MVD 474', 'winter', 56.10), ('MVD 474', 'summer', 52.53),
        ('MVD 475', 'winter', 46.97), ('MVD 475', 'summer', 43.98),
        ('E 706 AN', 'winter', 26.18), ('E 706 AN', 'summer', 24.51),
        ('T 031 MR', 'winter', 9.92), ('T 031 MR', 'summer', 9.31),
        ('MVD 445', 'winter', 28.12), ('MVD 445', 'summer', 28.12),
        -- SVPCh-8
        ('MVD 444', 'winter', 46.48), ('MVD 444', 'summer', 43.57),
        ('MVD 441', 'winter', 47.82), ('MVD 441', 'summer', 44.83),
        ('MVD 505', 'winter', 13.46), ('MVD 505', 'summer', 12.64),
        ('MVD 440', 'winter', 34.16), ('MVD 440', 'summer', 34.16),
        ('T 015 KKh', 'winter', 15.08), ('T 015 KKh', 'summer', 14.17),
        ('MVD 442', 'winter', 46.48), ('MVD 442', 'summer', 43.57),
        -- OVPP Pervomaysk
        ('MVD 447', 'winter', 46.06), ('MVD 447', 'summer', 43.16),
        ('MVD 416', 'winter', 46.06), ('MVD 416', 'summer', 43.16),
        ('MVD 446', 'winter', 57.72), ('MVD 446', 'summer', 54.08),
        -- OVPP Dnestrovsk
        ('T951 SV', 'winter', 17.03), ('T951 SV', 'summer', 15.96),
        ('MVD 430', 'winter', 45.65), ('MVD 430', 'summer', 42.75),
        ('MVD 449', 'winter', 45.65), ('MVD 449', 'summer', 42.75),
        -- SVPCh-9
        ('MVD 453', 'winter', 45.65), ('MVD 453', 'summer', 42.74),
        ('MVD 451', 'winter', 45.65), ('MVD 451', 'summer', 42.74),
        ('MVD 452', 'winter', 56.10), ('MVD 452', 'summer', 52.53),
        ('MVD 413', 'winter', 44.00), ('MVD 413', 'summer', 41.20),
        ('V 900 AS', 'winter', 17.58), ('V 900 AS', 'summer', 16.48),
        ('MVD 404', 'winter', 45.65), ('MVD 404', 'summer', 42.74),
        ('V 404 AS', 'winter', 22.99), ('V 404 AS', 'summer', 21.53),
        ('MVD 443', 'winter', 28.12), ('MVD 443', 'summer', 28.12),
        ('T 281 ON', 'winter', 9.96), ('T 281 ON', 'summer', 9.96)
    ) AS t(plate, season, norm)
)
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, 'mileage', n.norm, 'л/100км'
FROM norms n
JOIN vehicles v ON v.plate = n.plate
JOIN orders o ON o.season = n.season
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- 5. Normy smeny karavula: 0.11 l/min (по образцу карточки MVD 411: 5 min = 0.55 l)
-- Применяется ко всем машинам; поправьте через UI при необходимости.
-- ------------------------------------------------------------
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, 'shift', 0.11, 'л/мин'
FROM vehicles v
CROSS JOIN orders o
ON CONFLICT DO NOTHING;