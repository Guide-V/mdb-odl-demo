-- CustomerProfileDB (schema CPDB) in FREEPDB1.
-- Six tables the demo captures. Column names are the contract for later changes.
--
-- CP_ACCOUNT
--   ROW_ID, ACCOUNT_NUM (4 || YY || 11-digit seq), ACCOUNT_TYPE
--   (Customer | Billing | Service), PARENT_ROW_ID, ROOT_ROW_ID (the Customer),
--   FIRST_NAME, LAST_NAME, NAME, NATIONAL_ID (Customer only), STATUS_CD,
--   CURRENCY_CD, MODIFICATION_NUM, CREATED, LAST_UPD, CREATED_BY, LAST_UPD_BY
-- CP_ADDRESS
--   ROW_ID, ADDR_LINE1, SUBDISTRICT_TH, DISTRICT_TH, PROVINCE_TH, ZIPCODE,
--   COUNTRY_CD, MODIFICATION_NUM, audit columns
-- CP_ACCNT_ADDR
--   ROW_ID, ACCOUNT_ID, ADDRESS_ID, ADDR_TYPE_CD (Primary | Billing), MODIFICATION_NUM
-- CP_ZIPCODE
--   ZIPCODE, SUBDISTRICT_TH/EN, DISTRICT_TH/EN, PROVINCE_TH/EN, MODIFICATION_NUM
--   99999 is intentionally absent (the demo uses it as an unknown zip).
-- CP_BILL_PROFILE
--   ROW_ID, ACCOUNT_ID (billing account), BILL_CYCLE, PAYMENT_METHOD, BILL_LANG
-- CP_ASSET_INSTANCE
--   ROW_ID, SERVICE_ACCOUNT_ID, ASSET_NUM, MSISDN, STATUS_CD
--   (Active | Suspend - Debt | Inactive), PRODUCT_NAME
--
-- CP_ACCOUNT_NUM_SEQ is the legacy 11-digit sequence. MAXVALUE 89999999999
-- stays below 90000000000, where the ODL counter starts later.
-- Hierarchy: Customer -> Billing -> Service -> asset instance.
-- ROOT_ROW_ID on every account points at its Customer account.

SET DEFINE ON SQLBLANKLINES ON VERIFY OFF FEEDBACK ON SERVEROUTPUT ON LINESIZE 200 PAGESIZE 100
WHENEVER SQLERROR EXIT SQL.SQLCODE

ALTER SESSION SET CONTAINER = FREEPDB1;
ALTER SESSION SET NLS_LENGTH_SEMANTICS = CHAR;

PROMPT telco-odl: creating CPDB

DECLARE
  dest VARCHAR2(4000);
  dir  VARCHAR2(4000);
BEGIN
  SELECT value INTO dest FROM v$parameter WHERE name = 'db_create_file_dest';
  IF dest IS NOT NULL THEN
    EXECUTE IMMEDIATE 'CREATE TABLESPACE cpdb_tbs DATAFILE SIZE 512M AUTOEXTEND ON NEXT 256M MAXSIZE UNLIMITED';
  ELSE
    SELECT REGEXP_REPLACE(file_name, '[^/]+$', '') INTO dir
      FROM dba_data_files
     WHERE tablespace_name = 'SYSTEM'
       AND ROWNUM = 1;
    EXECUTE IMMEDIATE
      'CREATE TABLESPACE cpdb_tbs DATAFILE ''' || dir || 'cpdb_tbs.dbf'' SIZE 512M AUTOEXTEND ON NEXT 256M MAXSIZE UNLIMITED';
  END IF;
END;
/

CREATE USER cpdb IDENTIFIED BY "&cpdb_password"
  DEFAULT TABLESPACE cpdb_tbs
  QUOTA UNLIMITED ON cpdb_tbs
  ACCOUNT UNLOCK;

GRANT CREATE SESSION, CREATE TABLE, CREATE SEQUENCE, CREATE VIEW, CREATE PROCEDURE, CREATE TRIGGER TO cpdb;

ALTER SESSION SET CURRENT_SCHEMA = CPDB;

CREATE TABLE cp_zipcode (
  zipcode          VARCHAR2(5)       CONSTRAINT cp_zipcode_pk PRIMARY KEY,
  subdistrict_th   VARCHAR2(120 CHAR) NOT NULL,
  district_th      VARCHAR2(120 CHAR) NOT NULL,
  province_th      VARCHAR2(120 CHAR) NOT NULL,
  subdistrict_en   VARCHAR2(120 CHAR) NOT NULL,
  district_en      VARCHAR2(120 CHAR) NOT NULL,
  province_en      VARCHAR2(120 CHAR) NOT NULL,
  modification_num NUMBER(10)        DEFAULT 0 NOT NULL
);

CREATE TABLE cp_account (
  row_id           VARCHAR2(15)      CONSTRAINT cp_account_pk PRIMARY KEY,
  account_num      VARCHAR2(14)      CONSTRAINT cp_account_num_nn NOT NULL,
  account_type     VARCHAR2(30)      CONSTRAINT cp_account_type_nn NOT NULL,
  parent_row_id    VARCHAR2(15),
  root_row_id      VARCHAR2(15)      CONSTRAINT cp_account_root_nn NOT NULL,
  first_name       VARCHAR2(80 CHAR),
  last_name        VARCHAR2(80 CHAR),
  name             VARCHAR2(200 CHAR) CONSTRAINT cp_account_name_nn NOT NULL,
  national_id      VARCHAR2(13),
  status_cd        VARCHAR2(30)      CONSTRAINT cp_account_status_nn NOT NULL,
  currency_cd      VARCHAR2(3)       DEFAULT 'THB' NOT NULL,
  modification_num NUMBER(10)        DEFAULT 0 NOT NULL,
  created          DATE              DEFAULT SYSDATE NOT NULL,
  last_upd         DATE              DEFAULT SYSDATE NOT NULL,
  created_by       VARCHAR2(30)      DEFAULT 'SEED' NOT NULL,
  last_upd_by      VARCHAR2(30)      DEFAULT 'SEED' NOT NULL,
  CONSTRAINT cp_account_num_uk UNIQUE (account_num),
  CONSTRAINT cp_account_nid_uk UNIQUE (national_id),
  CONSTRAINT cp_account_num_ck CHECK (REGEXP_LIKE(account_num, '^4[0-9]{13}$')),
  CONSTRAINT cp_account_type_ck CHECK (account_type IN ('Customer', 'Billing', 'Service')),
  CONSTRAINT cp_account_status_ck CHECK (status_cd IN ('Active', 'Prospect', 'Inactive')),
  CONSTRAINT cp_account_nid_ck CHECK (national_id IS NULL OR REGEXP_LIKE(national_id, '^[0-9]{13}$')),
  CONSTRAINT cp_account_parent_fk FOREIGN KEY (parent_row_id) REFERENCES cp_account (row_id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT cp_account_root_fk FOREIGN KEY (root_row_id) REFERENCES cp_account (row_id) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX cp_account_parent_ix ON cp_account (parent_row_id);
CREATE INDEX cp_account_root_ix ON cp_account (root_row_id);
CREATE INDEX cp_account_type_ix ON cp_account (account_type);

CREATE TABLE cp_address (
  row_id           VARCHAR2(15)       CONSTRAINT cp_address_pk PRIMARY KEY,
  addr_line1       VARCHAR2(200 CHAR) CONSTRAINT cp_address_line_nn NOT NULL,
  subdistrict_th   VARCHAR2(120 CHAR) NOT NULL,
  district_th      VARCHAR2(120 CHAR) NOT NULL,
  province_th      VARCHAR2(120 CHAR) NOT NULL,
  zipcode          VARCHAR2(5)        NOT NULL,
  country_cd       VARCHAR2(2)        DEFAULT 'TH' NOT NULL,
  modification_num NUMBER(10)         DEFAULT 0 NOT NULL,
  created          DATE               DEFAULT SYSDATE NOT NULL,
  last_upd         DATE               DEFAULT SYSDATE NOT NULL,
  created_by       VARCHAR2(30)       DEFAULT 'SEED' NOT NULL,
  last_upd_by      VARCHAR2(30)       DEFAULT 'SEED' NOT NULL,
  CONSTRAINT cp_address_zip_fk FOREIGN KEY (zipcode) REFERENCES cp_zipcode (zipcode)
);

CREATE INDEX cp_address_zip_ix ON cp_address (zipcode);

CREATE TABLE cp_accnt_addr (
  row_id           VARCHAR2(15) CONSTRAINT cp_accnt_addr_pk PRIMARY KEY,
  account_id       VARCHAR2(15) NOT NULL,
  address_id       VARCHAR2(15) NOT NULL,
  addr_type_cd     VARCHAR2(30) NOT NULL,
  modification_num NUMBER(10)   DEFAULT 0 NOT NULL,
  created          DATE         DEFAULT SYSDATE NOT NULL,
  last_upd         DATE         DEFAULT SYSDATE NOT NULL,
  CONSTRAINT cp_accnt_addr_type_ck CHECK (addr_type_cd IN ('Primary', 'Billing')),
  CONSTRAINT cp_accnt_addr_acct_fk FOREIGN KEY (account_id) REFERENCES cp_account (row_id),
  CONSTRAINT cp_accnt_addr_addr_fk FOREIGN KEY (address_id) REFERENCES cp_address (row_id)
);

CREATE INDEX cp_accnt_addr_acct_ix ON cp_accnt_addr (account_id);
CREATE INDEX cp_accnt_addr_addr_ix ON cp_accnt_addr (address_id);

CREATE TABLE cp_bill_profile (
  row_id           VARCHAR2(15) CONSTRAINT cp_bill_profile_pk PRIMARY KEY,
  account_id       VARCHAR2(15) NOT NULL,
  bill_cycle       VARCHAR2(2)  NOT NULL,
  payment_method   VARCHAR2(30) NOT NULL,
  bill_lang        VARCHAR2(5)  DEFAULT 'TH' NOT NULL,
  modification_num NUMBER(10)   DEFAULT 0 NOT NULL,
  created          DATE         DEFAULT SYSDATE NOT NULL,
  last_upd         DATE         DEFAULT SYSDATE NOT NULL,
  CONSTRAINT cp_bill_profile_cycle_ck CHECK (REGEXP_LIKE(bill_cycle, '^[0-9]{2}$')),
  CONSTRAINT cp_bill_profile_pay_ck CHECK (payment_method IN ('Cash', 'Direct Debit', 'Credit Card')),
  CONSTRAINT cp_bill_profile_acct_fk FOREIGN KEY (account_id) REFERENCES cp_account (row_id)
);

CREATE INDEX cp_bill_profile_acct_ix ON cp_bill_profile (account_id);

CREATE TABLE cp_asset_instance (
  row_id             VARCHAR2(15) CONSTRAINT cp_asset_pk PRIMARY KEY,
  service_account_id VARCHAR2(15) NOT NULL,
  asset_num          VARCHAR2(20) NOT NULL,
  msisdn             VARCHAR2(10) NOT NULL,
  status_cd          VARCHAR2(30) NOT NULL,
  product_name       VARCHAR2(80) NOT NULL,
  modification_num   NUMBER(10)   DEFAULT 0 NOT NULL,
  created            DATE         DEFAULT SYSDATE NOT NULL,
  last_upd           DATE         DEFAULT SYSDATE NOT NULL,
  CONSTRAINT cp_asset_num_uk UNIQUE (asset_num),
  CONSTRAINT cp_asset_msisdn_uk UNIQUE (msisdn),
  CONSTRAINT cp_asset_msisdn_ck CHECK (REGEXP_LIKE(msisdn, '^0[689][0-9]{8}$')),
  CONSTRAINT cp_asset_status_ck CHECK (status_cd IN ('Active', 'Suspend - Debt', 'Inactive')),
  CONSTRAINT cp_asset_sa_fk FOREIGN KEY (service_account_id) REFERENCES cp_account (row_id)
);

CREATE INDEX cp_asset_sa_ix ON cp_asset_instance (service_account_id);

-- 11-digit legacy sequence. The ODL later allocates from 90000000000 upward.
CREATE SEQUENCE cp_account_num_seq
  START WITH 1
  INCREMENT BY 1
  MINVALUE 1
  MAXVALUE 89999999999
  NOCACHE
  NOCYCLE
  NOORDER;

COMMENT ON TABLE cp_account IS 'Customer, billing, and service accounts. ROOT_ROW_ID is the customer account.';
COMMENT ON TABLE cp_address IS 'Postal address. ZIPCODE references CP_ZIPCODE.';
COMMENT ON TABLE cp_accnt_addr IS 'Account to address link. ADDR_TYPE_CD is Primary or Billing.';
COMMENT ON TABLE cp_zipcode IS 'Thai postal reference. 99999 is not present.';
COMMENT ON TABLE cp_bill_profile IS 'Billing profile for a billing account.';
COMMENT ON TABLE cp_asset_instance IS 'Subscription / line on a service account. MSISDN is the Thai mobile number.';
COMMENT ON COLUMN cp_account.modification_num IS 'Siebel-style change counter. Seeded at 0.';
-- 26ai rejects COMMENT ON SEQUENCE (ORA-32594). The sequence contract is the
-- MAXVALUE on CP_ACCOUNT_NUM_SEQ: 89999999999, below the ODL counter.

-- Full before-images for Debezium. Database-level minimal supplemental logging
-- is enabled in 01_logminer.sql.
ALTER TABLE cp_zipcode ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;
ALTER TABLE cp_account ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;
ALTER TABLE cp_address ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;
ALTER TABLE cp_accnt_addr ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;
ALTER TABLE cp_bill_profile ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;
ALTER TABLE cp_asset_instance ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;

GRANT SELECT, FLASHBACK ON cp_zipcode TO c##dbzuser;
GRANT SELECT, FLASHBACK ON cp_account TO c##dbzuser;
GRANT SELECT, FLASHBACK ON cp_address TO c##dbzuser;
GRANT SELECT, FLASHBACK ON cp_accnt_addr TO c##dbzuser;
GRANT SELECT, FLASHBACK ON cp_bill_profile TO c##dbzuser;
GRANT SELECT, FLASHBACK ON cp_asset_instance TO c##dbzuser;

PROMPT telco-odl: CPDB tables created
