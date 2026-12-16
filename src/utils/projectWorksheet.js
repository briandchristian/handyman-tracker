import { fieldToneClass } from '../../server/lib/jobFields.js';

export function entryCue(typed, savedTone) {
  const typedIn = typed === 0 || (typed !== '' && typed != null && String(typed).trim() !== '');
  if (typedIn) return fieldToneClass('done');
  if (savedTone === 'done') return '';
  return fieldToneClass(savedTone);
}

export function getLastIssuedQuoteFromNotes(notes = []) {
  if (!Array.isArray(notes)) return null;
  for (let i = notes.length - 1; i >= 0; i -= 1) {
    const note = notes[i];
    const text = typeof note === 'string' ? note : note?.text;
    if (!text) continue;
    const match = String(text).match(/Last quote number issued:\s*(\d+)/i);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return null;
}
