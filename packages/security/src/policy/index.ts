export interface Access {
  source: string
  permissions: readonly string[]
}

export type Policy = (access: Access) => boolean

// Grants belong to a trusted source, not to an individual command declaration.
export function createPolicy(grants: ReadonlyMap<string, readonly string[]>): Policy {
  return ({ source, permissions }) => {
    const allowed = grants.get(source)
    return !!allowed && permissions.every(permission => allowed.includes(permission))
  }
}
