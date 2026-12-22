import { cache } from "react";
import * as memory from "./memory/sharing";
import * as mongo from "./mongo/sharing";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export type {
  NewInvite,
  NewMember,
  Place,
  ProjectStamp,
} from "./memory/sharing";

// cache() holds for one page render only. An action or a route handler reads again on every call, which is what makes a removal count at once.
export const listMemberships = cache(impl.listMemberships);
export const listPeopleOf = cache(impl.listPeopleOf);
export const listProjectPeople = cache(impl.listProjectPeople);
export const listInvites = cache(impl.listInvites);
export const insertMember = impl.insertMember;
export const updateMember = impl.updateMember;
export const setMemberRole = impl.setMemberRole;
export const reorderMemberships = impl.reorderMemberships;
export const removeMember = impl.removeMember;
export const insertInvite = impl.insertInvite;
export const findInvite = impl.findInvite;
export const takeInvite = impl.takeInvite;
export const deleteInvite = impl.deleteInvite;
export const endSharing = impl.endSharing;
export const findTasksIn = impl.findTasksIn;
export const projectStamps = impl.projectStamps;
