import "server-only";

/** DAILY_REVIEW=0 takes the review off The Daily and refuses drafts. What is stored stays, and so do the tasks. */
export function reviewIsOn(): boolean {
  return process.env.DAILY_REVIEW !== "0";
}
