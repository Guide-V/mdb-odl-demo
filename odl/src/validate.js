// Create Account v3 checks. Phase 1 is the request itself. Phase 2 looks
// the zipcode and the national ID up in the ODL.

export const ACCOUNT_SEQ_START = 90000000000;

export class RequestError extends Error {
  constructor(status, id, statement) {
    super(statement);
    this.status = status;
    this.body = {
      message: statement,
      errorDetails: [{ id, statement }],
    };
  }
}

export function thaiChecksum(first12) {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (13 - i);
  return (11 - (sum % 11)) % 10;
}

export function isValidThaiId(value) {
  if (!/^[0-9]{13}$/.test(value || "")) return false;
  return thaiChecksum(value.slice(0, 12)) === Number(value[12]);
}

export function formatAccountNo(seq, year = new Date().getFullYear()) {
  const yy = String(year).slice(-2);
  const body = String(seq).padStart(11, "0");
  if (body.length !== 11) throw new Error(`account sequence ${seq} is not 11 digits`);
  return `4${yy}${body}`;
}

export function phase1(body) {
  const input = body || {};
  if (input.activity === "New") {
    throw new RequestError(400, "EX5007", "Activity New is not supported");
  }
  if (input.activity !== "Prospect") {
    throw new RequestError(400, "EX5007", "Activity must be Prospect");
  }
  if (!isValidThaiId(input.idCardNum)) {
    throw new RequestError(422, "EB0048", "National ID checksum is not valid");
  }
  for (const field of ["firstName", "lastName", "houseNo", "zipcode"]) {
    if (!String(input[field] || "").trim()) {
      throw new RequestError(422, "EB0048", `${field} is required`);
    }
  }
  if (!/^[0-9]{5}$/.test(input.zipcode)) {
    throw new RequestError(422, "EB0048", "Zipcode must be 5 digits");
  }
}

export async function phase2(body, lookups) {
  const zip = await lookups.findZip(body.zipcode);
  if (!zip) throw new RequestError(422, "EX0023", "Zipcode was not found");
  const existing = await lookups.findNationalId(body.idCardNum);
  if (existing) throw new RequestError(422, "EB0698", "Failed Qualification");
  return zip;
}

export async function validateCreateAccount(body, lookups) {
  phase1(body);
  const zip = await phase2(body, lookups);
  return zip;
}

export function composeCreateRows(body, zip, ids) {
  const now = ids.createdAt || new Date("2026-12-04T00:00:00Z");
  const name = `${body.firstName.trim()} ${body.lastName.trim()}`;
  return {
    accounts: [{
      ROW_ID: ids.accountId,
      ACCOUNT_NUM: ids.accountNo,
      ACCOUNT_TYPE: "Customer",
      PARENT_ROW_ID: null,
      ROOT_ROW_ID: ids.accountId,
      FIRST_NAME: body.firstName.trim(),
      LAST_NAME: body.lastName.trim(),
      NAME: name,
      NATIONAL_ID: body.idCardNum,
      STATUS_CD: "Prospect",
      CURRENCY_CD: "THB",
      MODIFICATION_NUM: 0,
      CREATED: now,
      LAST_UPD: now,
      CREATED_BY: "ODL",
      LAST_UPD_BY: "ODL",
    }],
    addresses: [{
      ROW_ID: ids.addressId,
      ADDR_LINE1: body.houseNo.trim(),
      SUBDISTRICT_TH: zip.SUBDISTRICT_TH,
      DISTRICT_TH: zip.DISTRICT_TH,
      PROVINCE_TH: zip.PROVINCE_TH,
      ZIPCODE: zip.ZIPCODE,
      COUNTRY_CD: "TH",
      MODIFICATION_NUM: 0,
      CREATED: now,
      LAST_UPD: now,
      CREATED_BY: "ODL",
      LAST_UPD_BY: "ODL",
    }],
    links: [{
      ROW_ID: ids.linkId,
      ACCOUNT_ID: ids.accountId,
      ADDRESS_ID: ids.addressId,
      ADDR_TYPE_CD: "Primary",
      MODIFICATION_NUM: 0,
      CREATED: now,
      LAST_UPD: now,
    }],
    zipcodes: [zip],
    billProfiles: [],
    assets: [],
  };
}
