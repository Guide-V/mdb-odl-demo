// A self-care purchase is one Customer 360 update and one outbox row,
// committed together. Sync-back MERGEs an asset for an add-on, or touches
// the existing line for a top-up, then the order becomes active.

import { catalogItem, walkLines } from "./care.js";
import { RequestError } from "./validate.js";

export function formatPurchaseIds(seq) {
  const n = Number(seq);
  if (!Number.isInteger(n) || n < 1 || n > 99999999) {
    throw new Error(`purchase sequence ${seq} is out of range`);
  }
  const body = String(n).padStart(8, "0");
  return {
    orderId: `PO${body}`,
    rowId: `PX${body}`,
    assetNum: `ADD${body}`,
    msisdn: `069${body.slice(1)}`,
  };
}

export function composePurchase({ doc, sku, seq, now = new Date() }) {
  const item = catalogItem(sku);
  if (!item || (item.kind !== "addon" && item.kind !== "topup")) {
    throw new RequestError(400, "EX5007", "That plan or add-on cannot be bought");
  }
  const lines = walkLines(doc);
  const serviceAccountId = lines.find((line) => line.serviceAccountId)?.serviceAccountId || null;
  const touchAssetId = lines.find((line) => line.rowId)?.rowId || null;
  if (!serviceAccountId || !touchAssetId) {
    throw new RequestError(422, "EX5007", "This customer has no line to attach a purchase to");
  }
  const ids = formatPurchaseIds(seq);
  const order = {
    id: ids.orderId,
    sku: item._id,
    kind: item.kind,
    nameTh: item.nameTh,
    nameEn: item.nameEn,
    priceThb: item.priceThb,
    status: "activating",
    createdAt: now.toISOString(),
  };
  const asset = item.writesAsset
    ? {
      ROW_ID: ids.rowId,
      SERVICE_ACCOUNT_ID: serviceAccountId,
      ASSET_NUM: ids.assetNum,
      MSISDN: ids.msisdn,
      STATUS_CD: "Active",
      PRODUCT_NAME: item.productName,
      MODIFICATION_NUM: 0,
      CREATED: now,
      LAST_UPD: now,
    }
    : null;
  return {
    order,
    accountId: doc.accountId || doc._id,
    accountNo: doc.accountNo,
    payload: {
      kind: "purchase",
      orderId: ids.orderId,
      rows: asset ? { CP_ASSET_INSTANCE: [asset] } : {},
      touchAssetId: asset ? null : touchAssetId,
    },
  };
}
