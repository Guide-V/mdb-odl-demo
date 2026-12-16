-- Deterministic synthetic CustomerProfileDB seed. Fully fake people.
--
-- laptop: original 192000 rows plus postcodes at 20000 customers.
-- mixed: MOD(41*n + 70, 100) permutes each block of 100 customers.
--   00..54 individual: 1 billing / 1 service  / 1 line
--   55..84 family:     1 billing / 2 services / 3 lines
--   85..96 converged:  2 billing / 2 services / 3 lines (including fibre)
--   97..99 SME:        2 billing / 4 services / 6 lines (including fibre)
-- Both keep AJ00000010 and customer 20's original converged tree.
--
-- Account numbers are 4 || YY || 11-digit seq. Each account role owns a
-- disjoint 10-million block, below the ODL counter (90000000000).

SET DEFINE ON SQLBLANKLINES ON VERIFY OFF FEEDBACK ON SERVEROUTPUT ON LINESIZE 220 PAGESIZE 100
WHENEVER SQLERROR EXIT SQL.SQLCODE

ALTER SESSION SET CONTAINER = FREEPDB1;
ALTER SESSION SET CURRENT_SCHEMA = CPDB;
ALTER SESSION SET NLS_LENGTH_SEMANTICS = CHAR;
ALTER SESSION SET NLS_DATE_LANGUAGE = AMERICAN;

PROMPT telco-odl: checking SEED_ACCOUNTS=&seed_n SEED_PROFILE=&seed_profile

BEGIN
  IF NOT REGEXP_LIKE('&seed_n', '^[1-9][0-9]{1,6}$') OR TO_NUMBER('&seed_n') NOT BETWEEN 20 AND 1000000 THEN
    RAISE_APPLICATION_ERROR(-20001, 'SEED_ACCOUNTS must be between 20 and 1000000');
  END IF;
  IF '&seed_profile' NOT IN ('laptop', 'mixed') THEN
    RAISE_APPLICATION_ERROR(-20003, 'SEED_PROFILE must be laptop or mixed');
  END IF;
END;
/

CREATE OR REPLACE PACKAGE cp_seed AS
  FUNCTION national_id(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION id_ok(p_id VARCHAR2) RETURN NUMBER DETERMINISTIC;
  FUNCTION given_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION family_name(n NUMBER) RETURN VARCHAR2 DETERMINISTIC;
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

CREATE GLOBAL TEMPORARY TABLE cp_seed_n (
  n          NUMBER NOT NULL,
  dt         DATE NOT NULL,
  first_name VARCHAR2(80 CHAR) NOT NULL,
  last_name  VARCHAR2(80 CHAR) NOT NULL,
  cohort     VARCHAR2(12) NOT NULL
) ON COMMIT DELETE ROWS;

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

PROMPT telco-odl: loading synthetic customer trees

-- Bound CONNECT BY memory, deferred key checks and undo on Oracle Free.
-- The startup marker gates the CDC snapshot until all batches are verified.
DECLARE
  batch_size CONSTANT PLS_INTEGER := 20000;
  n_seed     CONSTANT PLS_INTEGER := &seed_n;
  n_billing  NUMBER := 0;
  n_services NUMBER := 0;
  n_lines    NUMBER := 0;
  n_actual   NUMBER;
  n_bad      NUMBER;
  n_dist     NUMBER;
  n_max      NUMBER;
BEGIN
  FOR batch_no IN 0 .. TRUNC((n_seed - 1) / batch_size) LOOP
    INSERT INTO cp_seed_n (n, dt, first_name, last_name, cohort)
    WITH customers AS (
      SELECT batch_no * batch_size + LEVEL AS n
        FROM dual
      CONNECT BY LEVEL <= LEAST(batch_size, n_seed - batch_no * batch_size)
    )
    SELECT n, DATE '2021-01-04' + MOD(n * 17, 1800),
           cp_seed.given_name(n), cp_seed.family_name(n),
           CASE
             WHEN '&seed_profile' = 'laptop' THEN
               CASE WHEN MOD(n, 20) = 0 THEN 'converged'
                    WHEN MOD(n, 10) = 0 THEN 'shared'
                    WHEN MOD(n, 10) = 5 THEN 'split'
                    ELSE 'individual' END
             WHEN MOD(41 * n + 70, 100) < 55 THEN 'individual'
             WHEN MOD(41 * n + 70, 100) < 85 THEN 'family'
             WHEN MOD(41 * n + 70, 100) < 97 THEN 'converged'
             ELSE 'sme'
           END
      FROM customers;

    INSERT INTO cp_account (
      row_id, account_num, account_type, parent_row_id, root_row_id,
      first_name, last_name, name, national_id, status_cd, currency_cd,
      modification_num, created, last_upd, created_by, last_upd_by
    )
    WITH roles AS (
      SELECT 'CA' AS code, 'Customer' AS kind, NULL AS parent_code, 0 AS seq_block FROM dual
      UNION ALL SELECT 'BA', 'Billing', 'CA', 1 FROM dual
      UNION ALL SELECT 'BB', 'Billing', 'CA', 2 FROM dual
      UNION ALL SELECT 'SA', 'Service', 'BA', 3 FROM dual
      UNION ALL SELECT 'SB', 'Service', 'BA', 4 FROM dual
      UNION ALL SELECT 'SC', 'Service', 'BB', 5 FROM dual
      UNION ALL SELECT 'SD', 'Service', 'BB', 6 FROM dual
    )
    SELECT code || LPAD(n, 8, '0'),
           '4' || TO_CHAR(dt, 'YY') || LPAD(seq_block * 10000000 + n, 11, '0'),
           kind,
           CASE WHEN parent_code IS NOT NULL THEN parent_code || LPAD(n, 8, '0') END,
           'CA' || LPAD(n, 8, '0'),
           first_name, last_name, first_name || ' ' || last_name,
           CASE WHEN code = 'CA' THEN cp_seed.national_id(n) END,
           'Active', 'THB', 0, dt, dt, 'SEED', 'SEED'
      FROM cp_seed_n CROSS JOIN roles
     WHERE code IN ('CA', 'BA', 'SA')
        OR (code IN ('BB', 'SC') AND cohort IN ('converged', 'sme'))
        OR (code = 'SB' AND cohort IN ('split', 'family', 'sme'))
        OR (code = 'SD' AND cohort = 'sme');

    INSERT INTO cp_address (
      row_id, addr_line1, subdistrict_th, district_th, province_th, zipcode,
      country_cd, modification_num, created, last_upd, created_by, last_upd_by
    )
    WITH locations AS (
      SELECT 'AR' AS code, 13 AS street, 7 AS unit_no, 12 AS villages, -1 AS zip_delta FROM dual
      UNION ALL SELECT 'AB', 19, 11, 9, 0 FROM dual
      UNION ALL SELECT 'AC', 23, 5, 8, 3 FROM dual
    )
    SELECT code || LPAD(n, 8, '0'),
           TO_CHAR(MOD(n * street, 199) + 1) || '/' || TO_CHAR(MOD(n * unit_no, 40) + 1)
             || ' หมู่ ' || TO_CHAR(MOD(n, villages) + 1),
           z.subdistrict_th, z.district_th, z.province_th, z.zipcode,
           'TH', 0, dt, dt, 'SEED', 'SEED'
      FROM cp_seed_n CROSS JOIN locations
      JOIN cp_seed_zip z ON z.rn = MOD(n + zip_delta, z.cnt) + 1
     WHERE code <> 'AC' OR cohort IN ('converged', 'sme');

    INSERT INTO cp_accnt_addr (row_id, account_id, address_id, addr_type_cd, modification_num, created, last_upd)
    WITH links AS (
      SELECT 'LK' AS code, 'CA' AS acct, 'AR' AS addr, 'Primary' AS kind FROM dual
      UNION ALL SELECT 'LB', 'BA', 'AB', 'Billing' FROM dual
      UNION ALL SELECT 'LC', 'BB', 'AC', 'Billing' FROM dual
    )
    SELECT code || LPAD(n, 8, '0'), acct || LPAD(n, 8, '0'), addr || LPAD(n, 8, '0'),
           kind, 0, dt, dt
      FROM cp_seed_n CROSS JOIN links
     WHERE code <> 'LC' OR cohort IN ('converged', 'sme');

    INSERT INTO cp_bill_profile (row_id, account_id, bill_cycle, payment_method, bill_lang, modification_num, created, last_upd)
    SELECT 'BP' || LPAD(n, 8, '0'), 'BA' || LPAD(n, 8, '0'),
           LPAD(MOD(n, 28) + 1, 2, '0'),
           CASE MOD(n, 3) WHEN 0 THEN 'Cash' WHEN 1 THEN 'Direct Debit' ELSE 'Credit Card' END,
           'TH', 0, dt, dt
      FROM cp_seed_n
    UNION ALL
    SELECT 'BQ' || LPAD(n, 8, '0'), 'BB' || LPAD(n, 8, '0'),
           LPAD(MOD(n, 28) + 1, 2, '0'), 'Direct Debit', 'TH', 0, dt, dt
      FROM cp_seed_n
     WHERE cohort IN ('converged', 'sme');

    -- One decimal line digit after the seven-digit customer number. Even
    -- at one million this cannot enter the 069 prefix used by purchases.
    INSERT INTO cp_asset_instance (
      row_id, service_account_id, asset_num, msisdn, status_cd, product_name,
      modification_num, created, last_upd
    )
    WITH lines AS (
      SELECT 'AI' AS code, 'SA' AS svc, 1 AS line_no, NULL AS product FROM dual
      UNION ALL SELECT 'AJ', 'SA', 2, 'Family Share' FROM dual
      UNION ALL SELECT 'AK', 'SB', 3, '5G Net 499' FROM dual
      UNION ALL SELECT 'AL', 'SC', 4, 'Fibre 1 Gbps' FROM dual
      UNION ALL SELECT 'AM', 'SD', 5, '5G Max' FROM dual
      UNION ALL SELECT 'AN', 'SD', 6, '4G Unlimited' FROM dual
    )
    SELECT code || LPAD(n, 8, '0'), svc || LPAD(n, 8, '0'),
           'AST' || LPAD(n, 8, '0') || TO_CHAR(line_no),
           CASE MOD(n + line_no, 3) WHEN 0 THEN '06' WHEN 1 THEN '08' ELSE '09' END
             || LPAD(n, 7, '0') || TO_CHAR(line_no),
           CASE WHEN line_no = 1 AND MOD(n, 23) = 0 THEN 'Suspend - Debt' ELSE 'Active' END,
           CASE
             WHEN line_no = 2 AND cohort = 'sme' THEN '5G Net 499'
             WHEN line_no > 1 THEN product
             WHEN '&seed_profile' = 'mixed' THEN
               CASE MOD(n, 3) WHEN 0 THEN '4G Unlimited' WHEN 1 THEN '5G Net 499' ELSE '5G Max' END
             ELSE
               CASE MOD(n, 5) WHEN 0 THEN '5G Max' WHEN 1 THEN '5G Net 499'
                 WHEN 2 THEN '4G Unlimited' WHEN 3 THEN 'Fibre 1 Gbps' ELSE 'Family Share' END
           END,
           0, dt, dt
      FROM cp_seed_n CROSS JOIN lines
     WHERE line_no = 1
        OR (line_no = 2 AND cohort IN ('shared', 'family', 'converged', 'sme'))
        OR (line_no = 3 AND cohort IN ('split', 'family', 'sme'))
        OR (line_no = 4 AND cohort IN ('converged', 'sme'))
        OR (line_no IN (5, 6) AND cohort = 'sme');

    SELECT n_billing + SUM(CASE WHEN cohort IN ('converged', 'sme') THEN 2 ELSE 1 END),
           n_services + SUM(CASE WHEN cohort = 'sme' THEN 4 WHEN cohort IN ('individual', 'shared') THEN 1 ELSE 2 END),
           n_lines + SUM(CASE WHEN cohort = 'sme' THEN 6 WHEN cohort = 'individual' THEN 1
                              WHEN cohort IN ('shared', 'split') THEN 2 ELSE 3 END)
      INTO n_billing, n_services, n_lines
      FROM cp_seed_n;
    COMMIT;
  END LOOP;

  SELECT COUNT(*) INTO n_actual FROM cp_account WHERE account_type = 'Customer';
  IF n_actual <> n_seed THEN
    RAISE_APPLICATION_ERROR(-20010, 'customers ' || n_actual || ' <> ' || n_seed);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_account WHERE account_type = 'Billing';
  IF n_actual <> n_billing THEN
    RAISE_APPLICATION_ERROR(-20011, 'billing accounts ' || n_actual || ' <> ' || n_billing);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_account WHERE account_type = 'Service';
  IF n_actual <> n_services THEN
    RAISE_APPLICATION_ERROR(-20012, 'service accounts ' || n_actual || ' <> ' || n_services);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_asset_instance;
  IF n_actual <> n_lines THEN
    RAISE_APPLICATION_ERROR(-20013, 'assets ' || n_actual || ' <> ' || n_lines);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_address;
  IF n_actual <> n_seed + n_billing THEN
    RAISE_APPLICATION_ERROR(-20014, 'addresses ' || n_actual);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_accnt_addr;
  IF n_actual <> n_seed + n_billing THEN
    RAISE_APPLICATION_ERROR(-20015, 'links ' || n_actual);
  END IF;

  SELECT COUNT(*) INTO n_actual FROM cp_bill_profile;
  IF n_actual <> n_billing THEN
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
   WHERE NOT REGEXP_LIKE(msisdn, '^0[689][0-9]{8}$') OR msisdn LIKE '069%';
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
    FROM cp_account s
   WHERE s.account_type = 'Customer' AND NOT EXISTS (
     SELECT 1 FROM cp_accnt_addr l
      WHERE l.account_id = s.row_id
        AND l.addr_type_cd = 'Primary'
   );
  IF n_bad <> 0 THEN
    RAISE_APPLICATION_ERROR(-20029, 'customer is missing a primary address');
  END IF;
  EXECUTE IMMEDIATE 'ALTER SEQUENCE cp_account_num_seq RESTART START WITH ' || (n_max + 1);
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
DROP TABLE cp_seed_n;

PROMPT telco-odl: gathering Oracle table and index statistics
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
  SELECT COUNT(*) INTO n_tab FROM dba_tables
   WHERE owner = 'CPDB' AND (last_analyzed IS NULL OR num_rows IS NULL);
  IF n_tab > 0 THEN
    RAISE_APPLICATION_ERROR(-20042, 'missing optimizer statistics on ' || n_tab || ' CPDB tables');
  END IF;
END;
/

SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 500 VERIFY OFF
SELECT 'telco-odl: init complete'
    || ' profile=&seed_profile'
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
