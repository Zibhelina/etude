/** True for the id of a file or folder on this computer. */
export const isFsId = (id: string | null | undefined): id is string => !!id && id.startsWith("fs:");

// A restored file can have an older modification time. Collection revisions are ordered.
export function noteChanged(id: string, updated: string, current: string) {
  return isFsId(id) ? updated !== current : updated > current;
}
