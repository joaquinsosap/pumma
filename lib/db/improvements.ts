import * as memory from "./memory/improvements";
import * as mongo from "./mongo/improvements";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export const listImprovements = impl.listImprovements;
export const getImprovements = impl.getImprovements;
export const countWaiting = impl.countWaiting;
export const changeImprovement = impl.changeImprovement;

export const addPicture = impl.addPicture;
export const readPicture = impl.readPicture;
export const listPictures = impl.listPictures;
export const usersWithPictures = impl.usersWithPictures;
export const deletePictures = impl.deletePictures;
