import { cache } from "react";
import * as memory from "./memory/users";
import * as mongo from "./mongo/users";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export const getUser = cache(impl.getUser);
export const insertUser = impl.insertUser;
export const updateUser = impl.updateUser;
export const listGivenUsers = impl.listGivenUsers;
export const setGiven = impl.setGiven;
export const openGiven = impl.openGiven;
export const endGiven = impl.endGiven;
export const closeUnopened = impl.closeUnopened;
export const giveBack = impl.giveBack;
export { DEFAULT_USER_NAME, displayName } from "@/lib/user-display";
