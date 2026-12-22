import * as memory from "./memory/account-links";
import * as mongo from "./mongo/account-links";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export const claimAddress = impl.claimAddress;
export const putAccountLink = impl.putAccountLink;
export const findAccountLink = impl.findAccountLink;
export const takeAccountLink = impl.takeAccountLink;
export const dropAccountLinks = impl.dropAccountLinks;
