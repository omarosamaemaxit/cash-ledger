// The newest notification id in a list, or 0 when there is none. The app keeps it so a check can
// tell what arrived while it was open from what was already there: the first answer after signing
// in is the baseline, not news.
export function newestId(items) {
  return (items || []).reduce((top, item) => {
    const id = Number(item?.id);
    return Number.isSafeInteger(id) && id > top ? id : top;
  }, 0);
}

// The newest row that is newer than the one already on screen, so the banner names the entry that
// just landed rather than an older one. The server sends the list newest first.
export function freshSince(top, items) {
  if (!top) return null;
  return (items || []).find(item => Number(item?.id) > top) || null;
}
