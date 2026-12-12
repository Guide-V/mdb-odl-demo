// Turns CustomerProfileDB rows into one Customer 360 document.
// The projector and the write path both call buildCustomer360().

function num(value) {
  if (value == null || value === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function byId(rows, field = "ROW_ID") {
  const map = new Map();
  for (const row of rows || []) {
    if (row && row[field] != null) map.set(row[field], row);
  }
  return map;
}

function compareText(left, right) {
  return String(left ?? "").localeCompare(String(right ?? ""));
}

export function withExtensions(doc, previous) {
  if (!doc || !previous?.extensions) return doc;
  return { ...doc, extensions: previous.extensions };
}

export function esimAddon(now = new Date()) {
  const stamp = now.toISOString().replace(/\D/g, "").slice(0, 14);
  return {
    productName: "eSIM 5G add-on",
    status: "Active",
    iccid: `8966${stamp}`.slice(0, 19),
    addedAt: now.toISOString(),
  };
}

export function rowFromRaw(doc) {
  if (!doc) return null;
  const id = doc._id && typeof doc._id === "object" ? doc._id : {};
  const row = { ...doc };
  delete row._id;
  if (id.ROW_ID) row.ROW_ID = id.ROW_ID;
  if (id.ZIPCODE && row.ZIPCODE == null) row.ZIPCODE = id.ZIPCODE;
  return row;
}

function addressView(address) {
  if (!address) return null;
  return {
    rowId: address.ROW_ID,
    line1: address.ADDR_LINE1,
    subdistrict: address.SUBDISTRICT_TH,
    district: address.DISTRICT_TH,
    province: address.PROVINCE_TH,
    zipcode: address.ZIPCODE,
    country: address.COUNTRY_CD || "TH",
  };
}

function zipView(zip) {
  if (!zip) return null;
  return {
    zipcode: zip.ZIPCODE,
    subdistrictTh: zip.SUBDISTRICT_TH,
    districtTh: zip.DISTRICT_TH,
    provinceTh: zip.PROVINCE_TH,
    subdistrictEn: zip.SUBDISTRICT_EN,
    districtEn: zip.DISTRICT_EN,
    provinceEn: zip.PROVINCE_EN,
  };
}

function linkedAddress(accountId, linksByAccount, addresses, zips, type) {
  const links = (linksByAccount.get(accountId) || [])
    .filter((link) => link.ADDR_TYPE_CD === type)
    .sort((a, b) => compareText(a.ROW_ID, b.ROW_ID));
  const link = links[0];
  if (!link) return { address: null, zipcode: null };
  const address = addresses.get(link.ADDRESS_ID) || null;
  const zip = address ? zips.get(address.ZIPCODE) || null : null;
  return { address: addressView(address), zipcode: zipView(zip) };
}

function assetView(asset) {
  return {
    rowId: asset.ROW_ID,
    assetNum: asset.ASSET_NUM,
    msisdn: asset.MSISDN,
    status: asset.STATUS_CD,
    productName: asset.PRODUCT_NAME,
    modificationNum: num(asset.MODIFICATION_NUM),
  };
}

function serviceView(account, assetsByService) {
  const assets = (assetsByService.get(account.ROW_ID) || [])
    .slice()
    .sort((a, b) => compareText(a.ROW_ID, b.ROW_ID))
    .map(assetView);
  return {
    rowId: account.ROW_ID,
    accountNo: account.ACCOUNT_NUM,
    status: account.STATUS_CD,
    modificationNum: num(account.MODIFICATION_NUM),
    assets,
  };
}

function billingView(account, parts) {
  const { linksByAccount, addresses, zips, billsByAccount, servicesByParent, assetsByService } = parts;
  const { address, zipcode } = linkedAddress(account.ROW_ID, linksByAccount, addresses, zips, "Billing");
  const profile = (billsByAccount.get(account.ROW_ID) || [])
    .slice()
    .sort((a, b) => compareText(a.ROW_ID, b.ROW_ID))[0];
  const serviceAccounts = (servicesByParent.get(account.ROW_ID) || [])
    .slice()
    .sort((a, b) => compareText(a.ROW_ID, b.ROW_ID))
    .map((service) => serviceView(service, assetsByService));
  return {
    rowId: account.ROW_ID,
    accountNo: account.ACCOUNT_NUM,
    status: account.STATUS_CD,
    modificationNum: num(account.MODIFICATION_NUM),
    address,
    zipcode,
    billingProfile: profile
      ? {
          rowId: profile.ROW_ID,
          billCycle: profile.BILL_CYCLE,
          paymentMethod: profile.PAYMENT_METHOD,
          billLang: profile.BILL_LANG,
          modificationNum: num(profile.MODIFICATION_NUM),
        }
      : null,
    serviceAccounts,
  };
}

export function groupAccounts(accounts) {
  const customers = [];
  const byRoot = new Map();
  const byParent = new Map();
  for (const account of accounts || []) {
    if (!account?.ROW_ID) continue;
    if (account.ACCOUNT_TYPE === "Customer") customers.push(account);
    const root = account.ROOT_ROW_ID || account.ROW_ID;
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(account);
    if (account.PARENT_ROW_ID) {
      if (!byParent.has(account.PARENT_ROW_ID)) byParent.set(account.PARENT_ROW_ID, []);
      byParent.get(account.PARENT_ROW_ID).push(account);
    }
  }
  customers.sort((a, b) => compareText(a.ROW_ID, b.ROW_ID));
  return { customers, byRoot, byParent };
}

export function buildCustomer360({
  accounts = [],
  addresses = [],
  links = [],
  zipcodes = [],
  billProfiles = [],
  assets = [],
} = {}) {
  const { customers, byParent } = groupAccounts(accounts);
  const addressMap = byId(addresses);
  const zipMap = byId(zipcodes, "ZIPCODE");
  const linksByAccount = new Map();
  for (const link of links) {
    if (!linksByAccount.has(link.ACCOUNT_ID)) linksByAccount.set(link.ACCOUNT_ID, []);
    linksByAccount.get(link.ACCOUNT_ID).push(link);
  }
  const billsByAccount = new Map();
  for (const profile of billProfiles) {
    if (!billsByAccount.has(profile.ACCOUNT_ID)) billsByAccount.set(profile.ACCOUNT_ID, []);
    billsByAccount.get(profile.ACCOUNT_ID).push(profile);
  }
  const assetsByService = new Map();
  for (const asset of assets) {
    if (!assetsByService.has(asset.SERVICE_ACCOUNT_ID)) assetsByService.set(asset.SERVICE_ACCOUNT_ID, []);
    assetsByService.get(asset.SERVICE_ACCOUNT_ID).push(asset);
  }
  const servicesByParent = new Map();
  for (const account of accounts) {
    if (account.ACCOUNT_TYPE !== "Service" || !account.PARENT_ROW_ID) continue;
    if (!servicesByParent.has(account.PARENT_ROW_ID)) servicesByParent.set(account.PARENT_ROW_ID, []);
    servicesByParent.get(account.PARENT_ROW_ID).push(account);
  }
  const shared = { linksByAccount, addresses: addressMap, zips: zipMap, billsByAccount, servicesByParent, assetsByService };

  return customers.map((customer) => {
    const primary = linkedAddress(customer.ROW_ID, linksByAccount, addressMap, zipMap, "Primary");
    const billingAccounts = (byParent.get(customer.ROW_ID) || [])
      .filter((account) => account.ACCOUNT_TYPE === "Billing")
      .sort((a, b) => compareText(a.ROW_ID, b.ROW_ID))
      .map((account) => billingView(account, shared));
    const mobiles = [...new Set(billingAccounts.flatMap((billing) =>
      billing.serviceAccounts.flatMap((service) => service.assets.map((asset) => asset.msisdn).filter(Boolean)),
    ))].sort();
    const baNumbers = billingAccounts.map((billing) => billing.accountNo).filter(Boolean);
    return {
      _id: customer.ROW_ID,
      accountId: customer.ROW_ID,
      accountNo: customer.ACCOUNT_NUM,
      accountType: "Customer",
      name: customer.NAME,
      firstName: customer.FIRST_NAME || null,
      lastName: customer.LAST_NAME || null,
      nationalId: customer.NATIONAL_ID || null,
      status: customer.STATUS_CD,
      currency: customer.CURRENCY_CD || "THB",
      modificationNum: num(customer.MODIFICATION_NUM),
      address: primary.address,
      zipcode: primary.zipcode,
      billingAccounts,
      mobiles,
      baNumbers,
    };
  });
}
