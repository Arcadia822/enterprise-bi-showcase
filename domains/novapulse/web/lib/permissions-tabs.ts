export type PermissionsTabId = 'allowlist' | 'roles' | 'rules' | 'preview';
export type PermissionsTabUrlParam = 'members' | 'roles' | 'rules' | 'preview';

export interface PermissionsTabDescriptor {
  readonly id: PermissionsTabId;
  readonly urlParam: PermissionsTabUrlParam;
  readonly testId: string;
  readonly labelKey: 'allowlist' | 'roles' | 'rules' | 'preview';
}

export const PERMISSIONS_TABS: readonly PermissionsTabDescriptor[] = [
  { id: 'allowlist', urlParam: 'members', testId: 'perm-tab-allowlist', labelKey: 'allowlist' },
  { id: 'roles', urlParam: 'roles', testId: 'perm-tab-roles', labelKey: 'roles' },
  { id: 'rules', urlParam: 'rules', testId: 'perm-tab-rules', labelKey: 'rules' },
  { id: 'preview', urlParam: 'preview', testId: 'perm-tab-preview', labelKey: 'preview' },
];

export function parsePermissionsTabParam(raw: string | null | undefined): PermissionsTabId {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized === 'roles') return 'roles';
  if (normalized === 'rules') return 'rules';
  if (normalized === 'preview') return 'preview';
  return 'allowlist';
}

export function parsePermissionsTabFromSearch(search: string | null | undefined): PermissionsTabId {
  if (!search) return 'allowlist';
  try {
    return parsePermissionsTabParam(new URLSearchParams(search).get('tab'));
  } catch {
    return 'allowlist';
  }
}

export function permissionsTabToUrlParam(tab: PermissionsTabId): PermissionsTabUrlParam {
  switch (tab) {
    case 'roles':
      return 'roles';
    case 'rules':
      return 'rules';
    case 'preview':
      return 'preview';
    default:
      return 'members';
  }
}

export function buildPermissionsTabPath(tab: PermissionsTabId, existingSearch?: string): string {
  const params = new URLSearchParams(existingSearch ?? '');
  params.set('tab', permissionsTabToUrlParam(tab));
  return `/permissions?${params.toString()}`;
}
