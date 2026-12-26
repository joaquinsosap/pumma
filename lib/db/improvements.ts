import { cache } from "react";
import * as memory from "./memory/improvements";
import * as mongo from "./mongo/improvements";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export const listImprovements = impl.listImprovements;
export const getImprovements = impl.getImprovements;
// Cached: the sidebar's badge and the paper's own menu both ask.
export const countWaiting = cache(impl.countWaiting);
export const changeImprovement = impl.changeImprovement;

export const addPicture = impl.addPicture;
export const readPicture = impl.readPicture;
export const listPictures = impl.listPictures;
export const deletePictures = impl.deletePictures;
