let revision = 0;
export function dataRevision() {
  return revision;
}
export function invalidateData() {
  revision++;
}
