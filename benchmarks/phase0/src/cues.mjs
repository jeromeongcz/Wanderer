export const dialogueStart = 1.05;
export const captions = [
  [0.18, 2.15, 'The forest remembers every name.'],
  [2.25, 3.28, 'Speak softly.'],
  [3.45, 4.62, 'The roots are listening.'],
];

function shape(phone) {
  if (/^(pau|sil|h#|m|p|b)$/.test(phone)) return [0, 1];
  if (/^(uw|uh|ow|oy|w|ao|r)$/.test(phone)) return [.48, .57];
  if (/^(iy|ih|ey|y|s|z|sh|ch|jh|t|d|th|dh)$/.test(phone)) return [.26, 1.2];
  if (/^(aa|ae|ah|aw|ay|eh|er)$/.test(phone)) return [.9, .97];
  if (/^(f|v)$/.test(phone)) return [.18, 1.05];
  return [.34, .93];
}

// Phones and wave share a clock. Anticipate short transitions without letting vowels
// leak into the full interval of closures. Random access has no prior-frame state.
export function viseme(phones, t) {
  const i = phones.findIndex(([a, b]) => t >= a && t < b);
  if (i === -1) return { open: 0, width: 1 };
  const [start, end, phone] = phones[i];
  const [open, width] = shape(phone);
  const neighbor = t - start < end - t ? phones[i - 1] : phones[i + 1];
  const boundary = Math.min(t - start, end - t);
  const blend = neighbor ? .48 * Math.max(0, 1 - boundary / Math.min(.035, (end - start) / 2)) : 0;
  const [otherOpen, otherWidth] = neighbor ? shape(neighbor[2]) : [0, 1];
  return { open: open + (otherOpen - open) * blend, width: width + (otherWidth - width) * blend };
}
