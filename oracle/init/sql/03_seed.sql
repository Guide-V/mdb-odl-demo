-- Deterministic synthetic CustomerProfileDB seed. Fully fake people.
--
-- For each customer n in 1..SEED_ACCOUNTS:
--   always: 1 Customer, 1 Billing, 1 Service, 1 line,
--           1 residential address + Primary link,
--           1 billing address + Billing link, 1 billing profile
--   MOD(n,10)=0: a second line on the primary service account
--   MOD(n,10)=5: a second service account and its line
--   MOD(n,20)=0: a second billing account, its address, link,
--           billing profile, service account, and line
--
-- At 20000 customers that is 192000 rows plus the CP_ZIPCODE lookup.
-- Account numbers are 4 || YY || 11-digit seq. The sequence values used
-- here stay in the low millions. CP_ACCOUNT_NUM_SEQ is then restarted
-- just above the highest value, and its MAXVALUE is 89999999999 so it
-- cannot reach the ODL counter (90000000000).
--
-- Row-id prefixes: CA BA BB SA SB SC / AR AB AC / LK LB LC / BP BQ / AI AJ AK AL

SET DEFINE ON SQLBLANKLINES ON VERIFY OFF FEEDBACK ON SERVEROUTPUT ON LINESIZE 220 PAGESIZE 100
WHENEVER SQLERROR EXIT SQL.SQLCODE

ALTER SESSION SET CONTAINER = FREEPDB1;
ALTER SESSION SET CURRENT_SCHEMA = CPDB;
ALTER SESSION SET NLS_LENGTH_SEMANTICS = CHAR;
ALTER SESSION SET NLS_DATE_LANGUAGE = AMERICAN;

PROMPT telco-odl: checking SEED_ACCOUNTS=&seed_n

BEGIN
  IF TO_NUMBER('&seed_n') < 1 OR TO_NUMBER('&seed_n') > 200000 THEN
    RAISE_APPLICATION_ERROR(-20001, 'SEED_ACCOUNTS must be between 1 and 200000');
  END IF;
END;
/

CREATE OR REPLACE PACKAGE cp_seed AS
  FUNCTION national_id(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION id_ok(p_id VARCHAR2) RETURN NUMBER DETERMINISTIC;
  FUNCTION mobile(n NUMBER, line_no NUMBER) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION given_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION family_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION full_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
END cp_seed;
/

CREATE OR REPLACE PACKAGE BODY cp_seed AS
  FUNCTION national_id(n NUMBER) RETURN VARCHAR2 DETERMINISTIC IS
    provinces SYS.ODCINUMBERLIST := SYS.ODCINUMBERLIST(
      10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27,
      30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49,
      50, 51, 52, 53, 54, 55, 56, 57, 58, 60, 61, 62, 63, 64, 65, 66, 67,
      70, 71, 72, 73, 74, 75, 76, 77, 80, 81, 82, 83, 84, 85, 86,
      90, 91, 92, 93, 94, 95, 96);
    prov NUMBER;
    amph NUMBER;
    body VARCHAR2(12);
    s    NUMBER := 0;
    chk  NUMBER;
  BEGIN
    prov := provinces(MOD(n - 1, provinces.COUNT) + 1);
    amph := MOD(n * 3, 20) + 1;
    body := '1' || LPAD(TO_CHAR(prov), 2, '0') || LPAD(TO_CHAR(amph), 2, '0') || LPAD(TO_CHAR(n), 7, '0');
    IF LENGTH(body) <> 12 THEN
      RAISE_APPLICATION_ERROR(-20030, 'national id body is not 12 digits for n=' || n);
    END IF;
    FOR i IN 1 .. 12 LOOP
      s := s + TO_NUMBER(SUBSTR(body, i, 1)) * (14 - i);
    END LOOP;
    chk := MOD(11 - MOD(s, 11), 10);
    RETURN body || TO_CHAR(chk);
  END;

  FUNCTION id_ok(p_id VARCHAR2) RETURN NUMBER DETERMINISTIC IS
    s   NUMBER := 0;
    chk NUMBER;
  BEGIN
    IF p_id IS NULL OR LENGTH(p_id) <> 13 OR NOT REGEXP_LIKE(p_id, '^[0-9]{13}$') THEN
      RETURN 0;
    END IF;
    FOR i IN 1 .. 12 LOOP
      s := s + TO_NUMBER(SUBSTR(p_id, i, 1)) * (14 - i);
    END LOOP;
    chk := MOD(11 - MOD(s, 11), 10);
    IF chk = TO_NUMBER(SUBSTR(p_id, 13, 1)) THEN
      RETURN 1;
    END IF;
    RETURN 0;
  END;

  FUNCTION mobile(n NUMBER, line_no NUMBER) RETURN VARCHAR2 DETERMINISTIC IS
    prefix VARCHAR2(2);
  BEGIN
    prefix := CASE MOD(n + line_no, 3)
                WHEN 0 THEN '06'
                WHEN 1 THEN '08'
                ELSE '09'
              END;
    RETURN prefix || LPAD(TO_CHAR(n), 7, '0') || TO_CHAR(line_no);
  END;

  FUNCTION given_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC IS
    male SYS.ODCIVARCHAR2LIST := SYS.ODCIVARCHAR2LIST(
      'สมชาย', 'สมศักดิ์', 'วิชัย', 'สุรชัย', 'ประเสริฐ',
      'อนุชา', 'ชัยวัฒน์', 'ธนา', 'กิตติ', 'นพดล',
      'วราวุธ', 'พีระ', 'มานะ', 'เจริญ', 'สมบูรณ์',
      'อดิศร', 'ภาณุ', 'ธีรศักดิ์', 'อภิชาติ', 'สันติ');
    female SYS.ODCIVARCHAR2LIST := SYS.ODCIVARCHAR2LIST(
      'สมหญิง', 'สุภาพร', 'วิภา', 'นภา', 'จันทรา',
      'สุนิสา', 'พิมพ์', 'อรุณี', 'มาลี', 'กาญจนา',
      'ศิริพร', 'นันทนา', 'วรรณา', 'สุดา', 'ปราณี',
      'กมลชนก', 'ชนิดา', 'ปิยะดา', 'อรทัย', 'อลิสา');
  BEGIN
    -- Customer 20 is the demo persona. Her name is assigned here and nowhere
    -- else, so a search for อัง finds one person.
    IF n = 20 THEN
      RETURN 'อัง';
    END IF;
    IF MOD(n, 2) = 0 THEN
      RETURN female(MOD(n - 1, female.COUNT) + 1);
    END IF;
    RETURN male(MOD(n - 1, male.COUNT) + 1);
  END;

  FUNCTION family_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC IS
    families SYS.ODCIVARCHAR2LIST := SYS.ODCIVARCHAR2LIST(
      'ใจดี', 'สุขสันต์', 'ทองดี', 'ศรีสุข', 'เจริญสุข',
      'วงศ์สุวรรณ', 'พงษ์ไพบูลย์', 'บุญมี', 'ตั้งตรงจิตร', 'สายทอง',
      'รุ่งเรือง', 'อินทรกำแหง', 'คำแหง', 'นาคินทร์', 'แสงอรุณ',
      'มั่งมี', 'วัฒนะ', 'ประดิษฐ์', 'ชัยชนะ', 'สุวรรณ',
      'ศิริวงศ์', 'บุญช่วย', 'พานิช', 'ธรรมรงค์', 'เกตุแก้ว',
      'รัตนโกสุม', 'สิงห์โต', 'แก้วมณี', 'โชคดี', 'ปิติสุข');
  BEGIN
    RETURN families(MOD((n - 1) * 7, families.COUNT) + 1);
  END;

  FUNCTION full_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC IS
  BEGIN
    RETURN given_name(n) || ' ' || family_name(n);
  END;
END cp_seed;
/

DECLARE
  n   NUMBER;
  msg VARCHAR2(4000);
BEGIN
  SELECT COUNT(*), MIN(text) INTO n, msg
    FROM dba_errors
   WHERE owner = 'CPDB'
     AND name = 'CP_SEED';
  IF n > 0 THEN
    RAISE_APPLICATION_ERROR(-20002, 'CP_SEED compile error: ' || msg);
  END IF;
END;
/

PROMPT telco-odl: loading postal codes

INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10200', 'พระบรมมหาราชวัง', 'พระนคร', 'กรุงเทพมหานคร', 'Phra Borom Maha Ratchawang', 'Phra Nakhon', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10210', 'ดอนเมือง', 'ดอนเมือง', 'กรุงเทพมหานคร', 'Don Mueang', 'Don Mueang', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10310', 'ห้วยขวาง', 'ห้วยขวาง', 'กรุงเทพมหานคร', 'Huai Khwang', 'Huai Khwang', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10330', 'ลุมพินี', 'ปทุมวัน', 'กรุงเทพมหานคร', 'Lumphini', 'Pathum Wan', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10400', 'ถนนพญาไท', 'ราชเทวี', 'กรุงเทพมหานคร', 'Thanon Phaya Thai', 'Ratchathewi', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10500', 'สีลม', 'บางรัก', 'กรุงเทพมหานคร', 'Si Lom', 'Bang Rak', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10510', 'มีนบุรี', 'มีนบุรี', 'กรุงเทพมหานคร', 'Min Buri', 'Min Buri', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10600', 'คลองสาน', 'คลองสาน', 'กรุงเทพมหานคร', 'Khlong San', 'Khlong San', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10900', 'จตุจักร', 'จตุจักร', 'กรุงเทพมหานคร', 'Chatuchak', 'Chatuchak', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10110', 'คลองเตยเหนือ', 'วัฒนา', 'กรุงเทพมหานคร', 'Khlong Toei Nuea', 'Watthana', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10120', 'ทุ่งมหาเมฆ', 'สาทร', 'กรุงเทพมหานคร', 'Thung Maha Mek', 'Sathon', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10240', 'คลองจั่น', 'บางกะปิ', 'กรุงเทพมหานคร', 'Khlong Chan', 'Bang Kapi', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10250', 'ประเวศ', 'ประเวศ', 'กรุงเทพมหานคร', 'Prawet', 'Prawet', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10260', 'บางนาเหนือ', 'บางนา', 'กรุงเทพมหานคร', 'Bang Na Nuea', 'Bang Na', 'Bangkok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('11000', 'สวนใหญ่', 'เมืองนนทบุรี', 'นนทบุรี', 'Suan Yai', 'Mueang Nonthaburi', 'Nonthaburi', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('11120', 'ปากเกร็ด', 'ปากเกร็ด', 'นนทบุรี', 'Pak Kret', 'Pak Kret', 'Nonthaburi', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('12000', 'บางปรอก', 'เมืองปทุมธานี', 'ปทุมธานี', 'Bang Prok', 'Mueang Pathum Thani', 'Pathum Thani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('12120', 'คลองหนึ่ง', 'คลองหลวง', 'ปทุมธานี', 'Khlong Nueng', 'Khlong Luang', 'Pathum Thani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('10270', 'ปากน้ำ', 'เมืองสมุทรปราการ', 'สมุทรปราการ', 'Pak Nam', 'Mueang Samut Prakan', 'Samut Prakan', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('20000', 'บางปลาสร้อย', 'เมืองชลบุรี', 'ชลบุรี', 'Bang Pla Soi', 'Mueang Chon Buri', 'Chon Buri', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('20150', 'หนองปรือ', 'บางละมุง', 'ชลบุรี', 'Nong Prue', 'Bang Lamung', 'Chon Buri', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('20230', 'ศรีราชา', 'ศรีราชา', 'ชลบุรี', 'Si Racha', 'Si Racha', 'Chon Buri', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('21000', 'ท่าประดู่', 'เมืองระยอง', 'ระยอง', 'Tha Pradu', 'Mueang Rayong', 'Rayong', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('50000', 'ศรีภูมิ', 'เมืองเชียงใหม่', 'เชียงใหม่', 'Si Phum', 'Mueang Chiang Mai', 'Chiang Mai', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('50100', 'สุเทพ', 'เมืองเชียงใหม่', 'เชียงใหม่', 'Suthep', 'Mueang Chiang Mai', 'Chiang Mai', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('57000', 'เวียง', 'เมืองเชียงราย', 'เชียงราย', 'Wiang', 'Mueang Chiang Rai', 'Chiang Rai', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('40000', 'ในเมือง', 'เมืองขอนแก่น', 'ขอนแก่น', 'Nai Mueang', 'Mueang Khon Kaen', 'Khon Kaen', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('41000', 'หมากแข้ง', 'เมืองอุดรธานี', 'อุดรธานี', 'Mak Khaeng', 'Mueang Udon Thani', 'Udon Thani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('30000', 'ในเมือง', 'เมืองนครราชสีมา', 'นครราชสีมา', 'Nai Mueang', 'Mueang Nakhon Ratchasima', 'Nakhon Ratchasima', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('34000', 'ในเมือง', 'เมืองอุบลราชธานี', 'อุบลราชธานี', 'Nai Mueang', 'Mueang Ubon Ratchathani', 'Ubon Ratchathani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('45000', 'ในเมือง', 'เมืองร้อยเอ็ด', 'ร้อยเอ็ด', 'Nai Mueang', 'Mueang Roi Et', 'Roi Et', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('65000', 'ในเมือง', 'เมืองพิษณุโลก', 'พิษณุโลก', 'Nai Mueang', 'Mueang Phitsanulok', 'Phitsanulok', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('60000', 'ปากน้ำโพ', 'เมืองนครสวรรค์', 'นครสวรรค์', 'Pak Nam Pho', 'Mueang Nakhon Sawan', 'Nakhon Sawan', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('80000', 'ในเมือง', 'เมืองนครศรีธรรมราช', 'นครศรีธรรมราช', 'Nai Mueang', 'Mueang Nakhon Si Thammarat', 'Nakhon Si Thammarat', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('83000', 'ตลาดใหญ่', 'เมืองภูเก็ต', 'ภูเก็ต', 'Talat Yai', 'Mueang Phuket', 'Phuket', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('83110', 'ศรีสุนทร', 'ถลาง', 'ภูเก็ต', 'Si Sunthon', 'Thalang', 'Phuket', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('90110', 'หาดใหญ่', 'หาดใหญ่', 'สงขลา', 'Hat Yai', 'Hat Yai', 'Songkhla', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('90000', 'บ่อยาง', 'เมืองสงขลา', 'สงขลา', 'Bo Yang', 'Mueang Songkhla', 'Songkhla', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('84000', 'ตลาด', 'เมืองสุราษฎร์ธานี', 'สุราษฎร์ธานี', 'Talat', 'Mueang Surat Thani', 'Surat Thani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('84140', 'อ่างทอง', 'เกาะสมุย', 'สุราษฎร์ธานี', 'Ang Thong', 'Ko Samui', 'Surat Thani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('81000', 'ปากน้ำ', 'เมืองกระบี่', 'กระบี่', 'Pak Nam', 'Mueang Krabi', 'Krabi', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('92000', 'ทับเที่ยง', 'เมืองตรัง', 'ตรัง', 'Thap Thiang', 'Mueang Trang', 'Trang', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('73000', 'พระปฐมเจดีย์', 'เมืองนครปฐม', 'นครปฐม', 'Phra Pathom Chedi', 'Mueang Nakhon Pathom', 'Nakhon Pathom', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('74000', 'มหาชัย', 'เมืองสมุทรสาคร', 'สมุทรสาคร', 'Maha Chai', 'Mueang Samut Sakhon', 'Samut Sakhon', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('70000', 'หน้าเมือง', 'เมืองราชบุรี', 'ราชบุรี', 'Na Mueang', 'Mueang Ratchaburi', 'Ratchaburi', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('71000', 'บ้านใต้', 'เมืองกาญจนบุรี', 'กาญจนบุรี', 'Ban Tai', 'Mueang Kanchanaburi', 'Kanchanaburi', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('76000', 'คลองกระแชง', 'เมืองเพชรบุรี', 'เพชรบุรี', 'Khlong Krachaeng', 'Mueang Phetchaburi', 'Phetchaburi', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('77000', 'ประจวบคีรีขันธ์', 'เมืองประจวบคีรีขันธ์', 'ประจวบคีรีขันธ์', 'Prachuap Khiri Khan', 'Mueang Prachuap Khiri Khan', 'Prachuap Khiri Khan', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('51000', 'หัวเวียง', 'เมืองลำปาง', 'ลำปาง', 'Hua Wiang', 'Mueang Lampang', 'Lampang', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('52000', 'ในเมือง', 'เมืองลำพูน', 'ลำพูน', 'Nai Mueang', 'Mueang Lamphun', 'Lamphun', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('94000', 'สะบารัง', 'เมืองปัตตานี', 'ปัตตานี', 'Sabarang', 'Mueang Pattani', 'Pattani', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('95000', 'สะเตง', 'เมืองยะลา', 'ยะลา', 'Sateng', 'Mueang Yala', 'Yala', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('96000', 'บางนาค', 'เมืองนราธิวาส', 'นราธิวาส', 'Bang Nak', 'Mueang Narathiwat', 'Narathiwat', 0);
INSERT INTO cp_zipcode (zipcode, subdistrict_th, district_th, province_th, subdistrict_en, district_en, province_en, modification_num) VALUES ('86000', 'ท่าตะเภา', 'เมืองชุมพร', 'ชุมพร', 'Tha Taphao', 'Mueang Chumphon', 'Chumphon', 0);

PROMPT telco-odl: building customer keys

CREATE TABLE cp_seed_n (
  n  NUMBER PRIMARY KEY,
  dt DATE NOT NULL
);

INSERT INTO cp_seed_n (n, dt)
SELECT LEVEL, DATE '2021-01-04' + MOD(LEVEL * 17, 1800)
  FROM dual
CONNECT BY LEVEL <= &seed_n;

CREATE TABLE cp_seed_zip (
  rn             NUMBER PRIMARY KEY,
  cnt            NUMBER NOT NULL,
  zipcode        VARCHAR2(5) NOT NULL,
  subdistrict_th VARCHAR2(120 CHAR) NOT NULL,
  district_th    VARCHAR2(120 CHAR) NOT NULL,
  province_th    VARCHAR2(120 CHAR) NOT NULL
);

INSERT INTO cp_seed_zip (rn, cnt, zipcode, subdistrict_th, district_th, province_th)
SELECT ROW_NUMBER() OVER (ORDER BY zipcode),
       COUNT(*) OVER (),
       zipcode, subdistrict_th, district_th, province_th
  FROM cp_zipcode;

PROMPT telco-odl: loading accounts

INSERT INTO cp_account (
  row_id, account_num, account_type, parent_row_id, root_row_id,
  first_name, last_name, name, national_id, status_cd, currency_cd,
  modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'CA' || LPAD(n, 8, '0'),
       '4' || TO_CHAR(dt, 'YY') || LPAD(n, 11, '0'),
       'Customer',
       NULL,
       'CA' || LPAD(n, 8, '0'),
       cp_seed.given_name(n),
       cp_seed.family_name(n),
       cp_seed.full_name(n),
       cp_seed.national_id(n),
       'Active',
       'THB',
       0, dt, dt, 'SEED', 'SEED'
  FROM cp_seed_n;

INSERT INTO cp_account (
  row_id, account_num, account_type, parent_row_id, root_row_id,
  first_name, last_name, name, national_id, status_cd, currency_cd,
  modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'BA' || LPAD(n, 8, '0'),
       '4' || TO_CHAR(dt, 'YY') || LPAD(10000000 + n, 11, '0'),
       'Billing',
       'CA' || LPAD(n, 8, '0'),
       'CA' || LPAD(n, 8, '0'),
       cp_seed.given_name(n),
       cp_seed.family_name(n),
       cp_seed.full_name(n),
       NULL,
       'Active',
       'THB',
       0, dt, dt, 'SEED', 'SEED'
  FROM cp_seed_n;

INSERT INTO cp_account (
  row_id, account_num, account_type, parent_row_id, root_row_id,
  first_name, last_name, name, national_id, status_cd, currency_cd,
  modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'BB' || LPAD(n, 8, '0'),
       '4' || TO_CHAR(dt, 'YY') || LPAD(20000000 + n, 11, '0'),
       'Billing',
       'CA' || LPAD(n, 8, '0'),
       'CA' || LPAD(n, 8, '0'),
       cp_seed.given_name(n),
       cp_seed.family_name(n),
       cp_seed.full_name(n),
       NULL,
       'Active',
       'THB',
       0, dt, dt, 'SEED', 'SEED'
  FROM cp_seed_n
 WHERE MOD(n, 20) = 0;

INSERT INTO cp_account (
  row_id, account_num, account_type, parent_row_id, root_row_id,
  first_name, last_name, name, national_id, status_cd, currency_cd,
  modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'SA' || LPAD(n, 8, '0'),
       '4' || TO_CHAR(dt, 'YY') || LPAD(30000000 + n, 11, '0'),
       'Service',
       'BA' || LPAD(n, 8, '0'),
       'CA' || LPAD(n, 8, '0'),
       cp_seed.given_name(n),
       cp_seed.family_name(n),
       cp_seed.full_name(n),
       NULL,
       'Active',
       'THB',
       0, dt, dt, 'SEED', 'SEED'
  FROM cp_seed_n;

INSERT INTO cp_account (
  row_id, account_num, account_type, parent_row_id, root_row_id,
  first_name, last_name, name, national_id, status_cd, currency_cd,
  modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'SB' || LPAD(n, 8, '0'),
       '4' || TO_CHAR(dt, 'YY') || LPAD(40000000 + n, 11, '0'),
       'Service',
       'BA' || LPAD(n, 8, '0'),
       'CA' || LPAD(n, 8, '0'),
       cp_seed.given_name(n),
       cp_seed.family_name(n),
       cp_seed.full_name(n),
       NULL,
       'Active',
       'THB',
       0, dt, dt, 'SEED', 'SEED'
  FROM cp_seed_n
 WHERE MOD(n, 10) = 5;

INSERT INTO cp_account (
  row_id, account_num, account_type, parent_row_id, root_row_id,
  first_name, last_name, name, national_id, status_cd, currency_cd,
  modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'SC' || LPAD(n, 8, '0'),
       '4' || TO_CHAR(dt, 'YY') || LPAD(50000000 + n, 11, '0'),
       'Service',
       'BB' || LPAD(n, 8, '0'),
       'CA' || LPAD(n, 8, '0'),
       cp_seed.given_name(n),
       cp_seed.family_name(n),
       cp_seed.full_name(n),
       NULL,
       'Active',
       'THB',
       0, dt, dt, 'SEED', 'SEED'
  FROM cp_seed_n
 WHERE MOD(n, 20) = 0;

PROMPT telco-odl: loading addresses, links, billing profiles, lines

INSERT INTO cp_address (
  row_id, addr_line1, subdistrict_th, district_th, province_th, zipcode,
  country_cd, modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'AR' || LPAD(s.n, 8, '0'),
       TO_CHAR(MOD(s.n * 13, 199) + 1) || '/' || TO_CHAR(MOD(s.n * 7, 40) + 1) || ' หมู่ ' || TO_CHAR(MOD(s.n, 12) + 1),
       z.subdistrict_th, z.district_th, z.province_th, z.zipcode,
       'TH', 0, s.dt, s.dt, 'SEED', 'SEED'
  FROM cp_seed_n s
  JOIN cp_seed_zip z ON z.rn = MOD(s.n - 1, z.cnt) + 1;

INSERT INTO cp_address (
  row_id, addr_line1, subdistrict_th, district_th, province_th, zipcode,
  country_cd, modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'AB' || LPAD(s.n, 8, '0'),
       TO_CHAR(MOD(s.n * 19, 199) + 1) || '/' || TO_CHAR(MOD(s.n * 11, 40) + 1) || ' หมู่ ' || TO_CHAR(MOD(s.n, 9) + 1),
       z.subdistrict_th, z.district_th, z.province_th, z.zipcode,
       'TH', 0, s.dt, s.dt, 'SEED', 'SEED'
  FROM cp_seed_n s
  JOIN cp_seed_zip z ON z.rn = MOD(s.n, z.cnt) + 1;

INSERT INTO cp_address (
  row_id, addr_line1, subdistrict_th, district_th, province_th, zipcode,
  country_cd, modification_num, created, last_upd, created_by, last_upd_by
)
SELECT 'AC' || LPAD(s.n, 8, '0'),
       TO_CHAR(MOD(s.n * 23, 199) + 1) || '/' || TO_CHAR(MOD(s.n * 5, 40) + 1) || ' หมู่ ' || TO_CHAR(MOD(s.n, 8) + 1),
       z.subdistrict_th, z.district_th, z.province_th, z.zipcode,
       'TH', 0, s.dt, s.dt, 'SEED', 'SEED'
  FROM cp_seed_n s
  JOIN cp_seed_zip z ON z.rn = MOD(s.n + 3, z.cnt) + 1
 WHERE MOD(s.n, 20) = 0;

INSERT INTO cp_accnt_addr (row_id, account_id, address_id, addr_type_cd, modification_num, created, last_upd)
SELECT 'LK' || LPAD(n, 8, '0'),
       'CA' || LPAD(n, 8, '0'),
       'AR' || LPAD(n, 8, '0'),
       'Primary', 0, dt, dt
  FROM cp_seed_n;

INSERT INTO cp_accnt_addr (row_id, account_id, address_id, addr_type_cd, modification_num, created, last_upd)
SELECT 'LB' || LPAD(n, 8, '0'),
       'BA' || LPAD(n, 8, '0'),
       'AB' || LPAD(n, 8, '0'),
       'Billing', 0, dt, dt
  FROM cp_seed_n;

INSERT INTO cp_accnt_addr (row_id, account_id, address_id, addr_type_cd, modification_num, created, last_upd)
SELECT 'LC' || LPAD(n, 8, '0'),
       'BB' || LPAD(n, 8, '0'),
       'AC' || LPAD(n, 8, '0'),
       'Billing', 0, dt, dt
  FROM cp_seed_n
 WHERE MOD(n, 20) = 0;

INSERT INTO cp_bill_profile (row_id, account_id, bill_cycle, payment_method, bill_lang, modification_num, created, last_upd)
SELECT 'BP' || LPAD(n, 8, '0'),
       'BA' || LPAD(n, 8, '0'),
       LPAD(MOD(n, 28) + 1, 2, '0'),
       CASE MOD(n, 3) WHEN 0 THEN 'Cash' WHEN 1 THEN 'Direct Debit' ELSE 'Credit Card' END,
       'TH', 0, dt, dt
  FROM cp_seed_n;

INSERT INTO cp_bill_profile (row_id, account_id, bill_cycle, payment_method, bill_lang, modification_num, created, last_upd)
SELECT 'BQ' || LPAD(n, 8, '0'),
       'BB' || LPAD(n, 8, '0'),
       LPAD(MOD(n, 28) + 1, 2, '0'),
       'Direct Debit',
       'TH', 0, dt, dt
  FROM cp_seed_n
 WHERE MOD(n, 20) = 0;

INSERT INTO cp_asset_instance (
  row_id, service_account_id, asset_num, msisdn, status_cd, product_name,
  modification_num, created, last_upd
)
SELECT 'AI' || LPAD(n, 8, '0'),
       'SA' || LPAD(n, 8, '0'),
       'AST' || LPAD(n, 8, '0') || '1',
       cp_seed.mobile(n, 1),
       CASE WHEN MOD(n, 23) = 0 THEN 'Suspend - Debt' ELSE 'Active' END,
       CASE MOD(n, 5)
         WHEN 0 THEN '5G Max'
         WHEN 1 THEN '5G Net 499'
         WHEN 2 THEN '4G Unlimited'
         WHEN 3 THEN 'Fibre 1 Gbps'
         ELSE 'Family Share'
       END,
       0, dt, dt
  FROM cp_seed_n;

INSERT INTO cp_asset_instance (
  row_id, service_account_id, asset_num, msisdn, status_cd, product_name,
  modification_num, created, last_upd
)
SELECT 'AJ' || LPAD(n, 8, '0'),
       'SA' || LPAD(n, 8, '0'),
       'AST' || LPAD(n, 8, '0') || '2',
       cp_seed.mobile(n, 2),
       'Active',
       'Family Share',
       0, dt, dt
  FROM cp_seed_n
 WHERE MOD(n, 10) = 0;

INSERT INTO cp_asset_instance (
  row_id, service_account_id, asset_num, msisdn, status_cd, product_name,
  modification_num, created, last_upd
)
SELECT 'AK' || LPAD(n, 8, '0'),
       'SB' || LPAD(n, 8, '0'),
       'AST' || LPAD(n, 8, '0') || '3',
       cp_seed.mobile(n, 3),
       'Active',
       '5G Net 499',
       0, dt, dt
  FROM cp_seed_n
 WHERE MOD(n, 10) = 5;

INSERT INTO cp_asset_instance (
  row_id, service_account_id, asset_num, msisdn, status_cd, product_name,
  modification_num, created, last_upd
)
SELECT 'AL' || LPAD(n, 8, '0'),
       'SC' || LPAD(n, 8, '0'),
       'AST' || LPAD(n, 8, '0') || '4',
       cp_seed.mobile(n, 4),
       'Active',
       'Fibre 1 Gbps',
       0, dt, dt
  FROM cp_seed_n
 WHERE MOD(n, 20) = 0;

PROMPT telco-odl: checking the seed

DECLARE
  n_seed    NUMBER;
  n_mod10_0 NUMBER;
  n_mod10_5 NUMBER;
  n_mod20   NUMBER;
  n_actual  NUMBER;
  n_bad     NUMBER;
  n_dist    NUMBER;
  n_max     NUMBER;
BEGIN
  SELECT COUNT(*) INTO n_seed FROM cp_seed_n;
  SELECT COUNT(*) INTO n_mod10_0 FROM cp_seed_n WHERE MOD(n, 10) = 0;
  SELECT COUNT(*) INTO n_mod10_5 FROM cp_seed_n WHERE MOD(n, 10) = 5;
  SELECT COUNT(*) INTO n_mod20 FROM cp_seed_n WHERE MOD(n, 20) = 0;

  SELECT COUNT(*) INTO n_actual FROM cp_account WHERE account_type = 'Customer';
  IF n_actual <> n_seed THEN
    RAISE_APPLICATION_ERROR(-20010, 'customers ' || n_actual || ' <> ' || n_seed);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_account WHERE account_type = 'Billing';
  IF n_actual <> n_seed + n_mod20 THEN
    RAISE_APPLICATION_ERROR(-20011, 'billing accounts ' || n_actual || ' <> ' || (n_seed + n_mod20));
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_account WHERE account_type = 'Service';
  IF n_actual <> n_seed + n_mod10_5 + n_mod20 THEN
    RAISE_APPLICATION_ERROR(-20012, 'service accounts ' || n_actual || ' <> ' || (n_seed + n_mod10_5 + n_mod20));
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_asset_instance;
  IF n_actual <> n_seed + n_mod10_0 + n_mod10_5 + n_mod20 THEN
    RAISE_APPLICATION_ERROR(-20013, 'assets ' || n_actual || ' <> ' || (n_seed + n_mod10_0 + n_mod10_5 + n_mod20));
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_address;
  IF n_actual <> (n_seed * 2) + n_mod20 THEN
    RAISE_APPLICATION_ERROR(-20014, 'addresses ' || n_actual);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_accnt_addr;
  IF n_actual <> (n_seed * 2) + n_mod20 THEN
    RAISE_APPLICATION_ERROR(-20015, 'links ' || n_actual);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_bill_profile;
  IF n_actual <> n_seed + n_mod20 THEN
    RAISE_APPLICATION_ERROR(-20016, 'billing profiles ' || n_actual);
  END IF;

  SELECT COUNT(*) INTO n_bad FROM cp_zipcode WHERE zipcode = '99999';
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20017, '99999 must not be a zipcode');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account
   WHERE account_type = 'Customer'
     AND cp_seed.id_ok(national_id) <> 1;
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20018, 'invalid national id checksums: ' || n_bad);
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account
   WHERE account_type = 'Customer'
     AND LENGTH(name) = LENGTHB(name);
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20019, 'customer names are not multibyte Thai text');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account
   WHERE account_type = 'Customer'
     AND name = 'อัง นาคินทร์';
  IF n_bad <> 1 THEN
    RAISE_APPLICATION_ERROR(-20031, 'expected one customer named อัง นาคินทร์, found ' || n_bad);
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account
   WHERE account_type <> 'Customer'
     AND national_id IS NOT NULL;
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20021, 'national id set on a non-customer account');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account
   WHERE NOT REGEXP_LIKE(account_num, '^4[0-9]{13}$');
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20022, 'account number is not 4+YY+11 digits');
  END IF;

  SELECT MAX(TO_NUMBER(SUBSTR(account_num, 4, 11))) INTO n_max FROM cp_account;
  IF n_max IS NULL OR n_max >= 90000000000 THEN
    RAISE_APPLICATION_ERROR(-20023, 'account sequence reached the ODL range');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_asset_instance
   WHERE NOT REGEXP_LIKE(msisdn, '^0[689][0-9]{8}$');
  SELECT COUNT(*) INTO n_actual FROM cp_asset_instance;
  SELECT COUNT(DISTINCT msisdn) INTO n_dist FROM cp_asset_instance;
  IF n_bad <> 0 OR n_actual <> n_dist THEN
    RAISE_APPLICATION_ERROR(-20024, 'msisdn bad=' || n_bad || ' rows=' || n_actual || ' distinct=' || n_dist);
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account
   WHERE account_type = 'Customer'
     AND (parent_row_id IS NOT NULL OR root_row_id <> row_id);
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20025, 'customer parent or root is wrong');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account b
   WHERE b.account_type = 'Billing'
     AND NOT EXISTS (
       SELECT 1 FROM cp_account p
        WHERE p.row_id = b.parent_row_id
          AND p.account_type = 'Customer'
          AND p.row_id = b.root_row_id
     );
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20026, 'billing account is not under its customer');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_account s
   WHERE s.account_type = 'Service'
     AND NOT EXISTS (
       SELECT 1 FROM cp_account b
        WHERE b.row_id = s.parent_row_id
          AND b.account_type = 'Billing'
          AND b.root_row_id = s.root_row_id
     );
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20027, 'service account is not under its billing account');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_asset_instance a
   WHERE NOT EXISTS (
     SELECT 1 FROM cp_account s
      WHERE s.row_id = a.service_account_id
        AND s.account_type = 'Service'
   );
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20028, 'asset is not on a service account');
  END IF;

  SELECT COUNT(*) INTO n_bad
    FROM cp_seed_n s
   WHERE NOT EXISTS (
     SELECT 1 FROM cp_accnt_addr l
      WHERE l.account_id = 'CA' || LPAD(s.n, 8, '0')
        AND l.addr_type_cd = 'Primary'
   );
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20029, 'customer is missing a primary address');
  END IF;
END;
/

COMMIT;

DECLARE
  nxt NUMBER;
BEGIN
  SELECT MAX(TO_NUMBER(SUBSTR(account_num, 4, 11))) + 1 INTO nxt FROM cp_account;
  EXECUTE IMMEDIATE 'ALTER SEQUENCE cp_account_num_seq RESTART START WITH ' || nxt;
END;
/

SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 400 VERIFY OFF
SELECT 'telco-odl: sample name=' || a.name
    || ' nid=' || a.national_id
    || ' acct=' || a.account_num
    || ' msisdn=' || i.msisdn
  FROM cp_account a
  JOIN cp_asset_instance i
    ON i.row_id = 'AI' || SUBSTR(a.row_id, 3)
 WHERE a.row_id = 'CA00000001';

DROP PACKAGE cp_seed;
DROP TABLE cp_seed_zip PURGE;
DROP TABLE cp_seed_n PURGE;

BEGIN
  DBMS_STATS.GATHER_SCHEMA_STATS(ownname => 'CPDB', cascade => TRUE);
END;
/

DECLARE
  n_tab NUMBER;
  n_pkg NUMBER;
  n_seq NUMBER;
  n_log NUMBER;
  n_max NUMBER;
BEGIN
  SELECT COUNT(*) INTO n_tab FROM dba_tables WHERE owner = 'CPDB';
  SELECT COUNT(*) INTO n_pkg FROM dba_objects WHERE owner = 'CPDB' AND object_type LIKE 'PACKAGE%';
  SELECT COUNT(*) INTO n_seq FROM dba_sequences WHERE sequence_owner = 'CPDB';
  SELECT COUNT(DISTINCT table_name) INTO n_log FROM dba_log_groups WHERE owner = 'CPDB';
  SELECT max_value INTO n_max FROM dba_sequences
   WHERE sequence_owner = 'CPDB' AND sequence_name = 'CP_ACCOUNT_NUM_SEQ';
  IF n_tab <> 6 OR n_pkg <> 0 OR n_seq <> 1 OR n_log <> 6 THEN
    RAISE_APPLICATION_ERROR(-20040,
      'schema shape tables=' || n_tab || ' packages=' || n_pkg || ' sequences=' || n_seq || ' log_groups=' || n_log);
  END IF;
  IF n_max >= 90000000000 THEN
    RAISE_APPLICATION_ERROR(-20041, 'CP_ACCOUNT_NUM_SEQ maxvalue is not below 90000000000');
  END IF;
END;
/

SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 500 VERIFY OFF
SELECT 'telco-odl: init complete'
    || ' accounts=' || (SELECT COUNT(*) FROM cp_account WHERE account_type = 'Customer')
    || ' cp_account=' || (SELECT COUNT(*) FROM cp_account)
    || ' cp_address=' || (SELECT COUNT(*) FROM cp_address)
    || ' cp_accnt_addr=' || (SELECT COUNT(*) FROM cp_accnt_addr)
    || ' cp_zipcode=' || (SELECT COUNT(*) FROM cp_zipcode)
    || ' cp_bill_profile=' || (SELECT COUNT(*) FROM cp_bill_profile)
    || ' cp_asset_instance=' || (SELECT COUNT(*) FROM cp_asset_instance)
    || ' archivelog=' || (SELECT log_mode FROM v$database)
    || ' supplemental_min=' || (SELECT supplemental_log_data_min FROM v$database)
    || ' seq_next=' || (
         SELECT last_number FROM dba_sequences
          WHERE sequence_owner = 'CPDB' AND sequence_name = 'CP_ACCOUNT_NUM_SEQ')
  FROM dual;
