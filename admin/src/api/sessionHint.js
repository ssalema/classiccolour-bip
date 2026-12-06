// Signed-in user of this tab, so a reload shows the layout while the session is checked.
// Grants no access: requests still need a valid token.
const STORAGE_KEY = 'cc.sessionUser';

export function readSessionHint() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? null;
  } catch {
    return null;
  }
}

export function saveSessionHint(user) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Storage unavailable: reloads just show the skeleton until the session is confirmed.
  }
}

export function clearSessionHint() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
  }
}
