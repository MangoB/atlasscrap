// Ask the browser to keep this site's data (PHASE1 §3.2): once, after the user first saves something.
let asked = false;

export function ensurePersisted() {
  if (asked || !navigator.storage?.persist) return;
  asked = true;
  void navigator.storage
    .persisted()
    .then((yes) => (yes ? true : navigator.storage.persist()))
    .catch(() => {});
}
