// How long a password may be. The sign-in library holds everybody to it, and the page that asks for one says so first.
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Why this can't be a password. Null when it can. */
export function passwordRefusal(password: string): string | null {
  if (password.length < PASSWORD_MIN) {
    return `Your password needs at least ${PASSWORD_MIN} characters.`;
  }
  if (password.length > PASSWORD_MAX) {
    return `Your password can have ${PASSWORD_MAX} characters at most.`;
  }
  return null;
}
