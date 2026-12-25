import type { Branch } from './branchesApi';

/** The parts of a branch's free-form address the panel shows and edits. */
export interface BranchAddress {
  line1: string;
  district: string;
  city: string;
  /** e-İrsaliye needs it for the branch that receives goods. */
  postalCode: string;
  phone: string;
}

export function addressOf(branch: Pick<Branch, 'address'>): BranchAddress {
  const a = branch.address ?? {};
  const str = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : '');
  return {
    line1: str('line1'),
    district: str('district'),
    city: str('city'),
    postalCode: str('postalCode'),
    phone: str('phone'),
  };
}

export function addressLine(a: BranchAddress): string {
  return [a.line1, a.district, a.city].filter(Boolean).join(', ');
}

/** The first branch is called "Main" until somebody renames it; the restaurant's own name says more. */
export function branchTitle(branch: { name: string }, restaurant?: string | null): string {
  return branch.name === 'Main' && restaurant ? restaurant : branch.name;
}
