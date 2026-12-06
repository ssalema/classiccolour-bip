import { useCallback, useState } from 'react';

/** Contact Picker API: only Chrome on Android over HTTPS has it. */
const isSupported = () =>
  typeof window !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  window.isSecureContext &&
  'contacts' in navigator &&
  'ContactsManager' in window;

/** Check HTTPS first: without it `navigator.contacts` is hidden too, so "not supported" would mislead. */
const unavailableReason = () => {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Phonebook access needs a secure (https) connection. Enter the number manually.';
  }
  let embedded = false;
  try {
    embedded = window.self !== window.top;
  } catch {
    embedded = true; // Cross-origin parent.
  }
  if (embedded) return 'Phonebook access is blocked inside an embedded frame. Enter the number manually.';
  return 'Phonebook access is not supported in this browser — it works in Chrome on Android. Enter the number manually.';
};

export function useContactPicker() {
  const [picking, setPicking] = useState(false);

  /** Resolves with `[{ name, tels }]`, or null. Android Chrome may ignore `multiple: false`. */
  const pickContacts = useCallback(async () => {
    if (!isSupported()) throw new Error(unavailableReason());
    setPicking(true);
    try {
      const contacts = await navigator.contacts.select(['name', 'tel'], { multiple: false });
      if (!contacts?.length) return null;
      return contacts.map((contact) => ({
        name: contact.name?.find(Boolean)?.trim() ?? '',
        tels: (contact.tel ?? []).map((t) => t?.trim()).filter(Boolean),
      }));
    } finally {
      setPicking(false);
    }
  }, []);

  return { supported: isSupported(), picking, pickContacts };
}
