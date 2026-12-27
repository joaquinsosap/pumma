import * as memory from "./memory/share-keys";
import * as mongo from "./mongo/share-keys";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export const listShareKeys = impl.listShareKeys;
export const insertShareKey = impl.insertShareKey;
export const findShareKey = impl.findShareKey;
export const markShareKeyUsed = impl.markShareKeyUsed;
export const deleteShareKeys = impl.deleteShareKeys;
