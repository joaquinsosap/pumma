import { cache } from "react";
import * as memory from "./memory/daily-reviews";
import * as mongo from "./mongo/daily-reviews";

const impl = process.env.DATA_SOURCE === "mongodb" ? mongo : memory;

export const getReview = cache(impl.getReview);
// Cached: the sidebar's badge and the paper both ask for the same days.
export const listReviewDays = cache(impl.listReviewDays);
export const changeReview = impl.changeReview;
export const usersOpenedSince = impl.usersOpenedSince;
