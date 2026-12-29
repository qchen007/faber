import type { Revision } from '../revisions'

export interface RevisionStore {
  revisions(artifactId: string): Revision[]
  appendRevision(value: Revision): void
}
